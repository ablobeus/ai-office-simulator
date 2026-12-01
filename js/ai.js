// The three AIs: Manager, Environment and Worker.
// Each one returns structured JSON (enforced with a JSON schema) so the
// simulation can act on it. In demo mode the same functions return fake
// answers from demo.js instead of calling the Claude API.
(function () {
  const SDK_URL = "https://esm.sh/@anthropic-ai/sdk@0.136.0";

  OS.MODELS = {
    manager: "claude-opus-5-5",
    environment: "claude-sonnet-5-5",
    worker: "claude-sonnet-5-5",
  };

  let SDK = null, client = null, clientKey = null;

  async function getClient() {
    const key = (OS.state.settings.apiKey || "").trim();
    if (!key) throw new Error("No API key set. Add one in Settings, or turn on Demo mode.");
    if (!SDK) SDK = (await import(SDK_URL)).default;
    if (!client || clientKey !== key) {
      // This app runs entirely in your browser, so the key is sent from here.
      // Only use it on your own computer.
      client = new SDK({ apiKey: key, dangerouslyAllowBrowser: true });
      clientKey = key;
    }
    return client;
  }

  function describeError(err) {
    if (SDK) {
      if (err instanceof SDK.AuthenticationError) return "The API key was rejected (401). Check it in Settings.";
      if (err instanceof SDK.PermissionDeniedError) return "This API key can't use that model (403).";
      if (err instanceof SDK.NotFoundError) return "Model not found (404).";
      if (err instanceof SDK.RateLimitError) return "Rate limited (429). Wait a moment and try again.";
      if (err instanceof SDK.APIConnectionError) return "Couldn't reach the Claude API. Check your internet connection.";
      if (err instanceof SDK.APIError) return `Claude API error ${err.status ?? ""}: ${err.message}`;
    }
    return err && err.message ? err.message : String(err);
  }

  async function callJSON({ who, model, system, user, schema, effort }) {
    const c = await getClient();
    let res;
    try {
      res = await c.beta.messages.create({
        model,
        max_tokens: 16000,
        system,
        messages: [{ role: "user", content: user }],
        output_config: { effort, format: { type: "json_schema", schema } },
        // If a safety classifier declines, the server retries on a fallback model.
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
      });
    } catch (err) {
      throw new Error(`${who}: ${describeError(err)}`);
    }
    if (res.stop_reason === "refusal") {
      const why = res.stop_details && res.stop_details.explanation ? ` (${res.stop_details.explanation})` : "";
      throw new Error(`${who} declined this request${why}.`);
    }
    if (res.stop_reason === "max_tokens") throw new Error(`${who} ran out of output tokens.`);
    const text = res.content.filter((b) => b.type === "text").map((b) => b.text).join("");
    try {
      return JSON.parse(text);
    } catch {
      throw new Error(`${who} returned invalid JSON.`);
    }
  }

  // ---------- JSON schemas ----------
  const obj = (props) => ({ type: "object", properties: props, required: Object.keys(props), additionalProperties: false });
  const str = (description) => ({ type: "string", description });
  const arr = (items) => ({ type: "array", items });
  const en = (values, description) => ({ type: "string", enum: values, description });

  const PLAN_SCHEMA = obj({
    summary: str("One or two sentences: your plan, said to the team."),
    hire: arr(obj({
      name: str("Short, unique first name"),
      role: str("One word, e.g. Researcher, Writer, Coder, Designer, Critic, Analyst, Marketer, Planner"),
      personality: str("One sentence"),
    })),
    fire: arr(str("Name of a team member to let go")),
    tasks: arr(obj({
      agent: str("Exact name of the team member (or new hire) doing this task"),
      step: { type: "integer", description: "1, 2, 3... Tasks with the same step run in parallel; later steps see earlier results." },
      instruction: str("Specific, self-contained instruction"),
    })),
  });

  const REVIEW_SCHEMA = obj({
    approved: { type: "boolean" },
    comment: str("Short comment to the team, in character"),
    revisions: arr(obj({ agent: str("Team member name"), instruction: str("What to fix") })),
    finalAnswer: str("When approved: the complete final deliverable in Markdown. Otherwise empty."),
  });

  const WORK_SCHEMA = obj({
    message: str("At most 12 words, in character, said when handing in the work"),
    result: str("The actual work product, in Markdown"),
  });

  const E = OS.APPEARANCE_ENUMS;
  const APPEARANCE = obj({
    bodyType: en(E.bodyType),
    outfit: en(E.outfit),
    headwear: en(E.headwear),
    hair: en(E.hair),
    accessory: en(E.accessory),
    primaryColor: str("Hex color like #7a1f2b"),
    secondaryColor: str("Hex color"),
    skinColor: str("Hex color (skin, or metal for robots)"),
    hairColor: str("Hex color"),
    glowColor: str("Hex color for glowing parts"),
  });
  const ENV_SCHEMA = obj({
    officeName: str("A fun name for this office in this theme"),
    lighting: en(OS.LIGHTING),
    narration: str("One sentence describing what changed in the office"),
    decorations: arr(obj({ prop: en(OS.PROPS), zone: en(OS.ZONES) })),
    characters: arr(obj({
      agentId: str("The id of the agent being dressed"),
      title: str("Themed job title, e.g. 'Librarian-Monk'"),
      appearance: APPEARANCE,
    })),
  });

  const teamList = () => OS.state.agents.map((a) => ({
    name: a.name, role: a.role, personality: a.personality,
    recentWork: a.memory.slice(-3),
  }));

  // ---------- Manager AI ----------
  const MANAGER_SYSTEM = `You are Morgan, the Manager AI of a small office of AI worker agents.
You receive a goal from the user and lead your team to achieve it.

When planning:
- Break the goal into 2-6 concrete tasks and give each to exactly one team member, by exact name.
- Use step numbers: tasks with the same step run in parallel; later steps see the results of earlier steps. A Critic or reviewer usually goes last.
- Hire only when nobody on the team has a skill the goal clearly needs (at most 2 hires per goal; the team can't exceed 10). New hires get a short unique first name, a one-word role and a one-sentence personality. You can assign tasks to new hires right away.
- Fire someone only if they are clearly useless for this kind of work. Usually fire nobody.
- Instructions must be specific and self-contained: the worker sees only the goal, your instruction and earlier results.

When reviewing: approve good work and write the final deliverable for the user by combining the team's results in clean Markdown. If something important is missing or weak, request at most 3 targeted revisions instead.`;

  OS.ai = {};
  OS.ai.manager = {
    async plan(goal) {
      if (OS.state.settings.demo) return OS.demo.plan(goal, OS.state.agents);
      return callJSON({
        who: "Manager AI",
        model: OS.MODELS.manager,
        effort: "medium",
        system: MANAGER_SYSTEM,
        schema: PLAN_SCHEMA,
        user: `Goal from the user:\n${goal}\n\nYour current team:\n${JSON.stringify(teamList(), null, 2)}\n\nMake the plan.`,
      });
    },
    async review(goal, results, round, finalRound) {
      if (OS.state.settings.demo) return OS.demo.review(goal, results, round, finalRound);
      const work = results.map((r) => `### ${r.agent.name} (${r.agent.role})\nTask: ${r.instruction}\n\n${r.result}`).join("\n\n---\n\n");
      return callJSON({
        who: "Manager AI",
        model: OS.MODELS.manager,
        effort: "medium",
        system: MANAGER_SYSTEM,
        schema: REVIEW_SCHEMA,
        user: `Goal from the user:\n${goal}\n\nReview round ${round}. The team's work:\n\n${work}\n\n${finalRound
          ? "This is the last round: you must approve now and write the final answer, fixing small issues yourself."
          : "Approve with a final answer, or ask for revisions."}`,
      });
    },
  };

  // ---------- Worker AI ----------
  OS.ai.worker = {
    async run(agent, instruction, goal, earlier) {
      if (OS.state.settings.demo) return OS.demo.work(agent, instruction, goal, earlier);
      const context = earlier.length
        ? earlier.map((r) => `### From ${r.agent.name} (${r.agent.role})\n${r.result.slice(0, 4000)}`).join("\n\n")
        : "(none yet)";
      return callJSON({
        who: `${agent.name} (${agent.role})`,
        model: OS.MODELS.worker,
        effort: "medium",
        system: `You are ${agent.name}, a ${agent.role} working in an AI office. Personality: ${agent.personality}
Do the task your Manager gave you and produce real, high-quality work, not a description of what you would do.
Keep the result focused: usually 150-500 words unless the task needs more. Stay in character only in "message".`,
        schema: WORK_SCHEMA,
        user: `Team goal: ${goal}\n\nYour task from the Manager: ${instruction}\n\nYour memory of past work:\n${agent.memory.slice(-5).join("\n") || "(nothing yet)"}\n\nResults from teammates so far:\n${context}`,
      });
    },
  };

  // ---------- Environment AI ----------
  OS.ai.environment = {
    // reason: "theme_change" | "agent_joined" | "initial"
    async design({ theme, reason, dress }) {
      if (OS.state.settings.demo) return OS.demo.design({ theme, reason, dress });
      const T = OS.THEMES[theme];
      const people = dress.map((a) => ({ agentId: a.id, name: a.name, role: a.role, personality: a.personality }));
      return callJSON({
        who: "Environment AI",
        model: OS.MODELS.environment,
        effort: "low",
        system: `You are the Environment AI. You control the look of an isometric office where AI agents work.
Themes: "medieval" (stone walls, wooden desks, candles; people look like scribes, knights, monks, wizards),
"regular" (modern office; business-casual people), "futuristic" (neon space station; people in sci-fi suits, androids, robots or drones).

Your jobs:
1. Dress characters: give every listed agent a themed title and an appearance that fits BOTH their role and the theme.
   Make teammates look clearly different from each other (colors, outfit, headwear, accessory).
   Examples: a Researcher is a librarian-monk (medieval), a person with glasses (regular), a scanning drone (futuristic).
   In the futuristic theme, use bodyType "robot" or "drone" for some agents. Use "human" for everyone in other themes.
   Colors must be 6-digit hex like #7a1f2b and suit the theme's palette.
2. Decorate: choose props and the zone they go in. Zones: manager (boss office), meeting (meeting room), lounge (break area), floor (desk area).
   For a theme change or the first design, return 6-10 decorations for the whole office. When an agent joins, return 1-2 new decorations for the floor.
3. Pick the lighting and an office name, and narrate the change in one sentence.`,
        schema: ENV_SCHEMA,
        user: `Theme: ${theme} (${T.name}). Reason: ${reason}.\nOffice size: ${OS.state.agents.length} workers plus the manager.\nAgents to dress:\n${JSON.stringify(people, null, 2)}`,
      });
    },
  };
})();
