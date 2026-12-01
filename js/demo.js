// Demo mode: fake AI answers so the simulation runs without an API key.
(function () {
  const U = OS.util;
  const wait = (a, b) => U.sleep(a + Math.random() * (b - a));
  const NAMES = ["Nova", "Bram", "Iris", "Milo", "Sage", "Juno", "Theo", "Lyra", "Orin", "Pip", "Vex", "Wren", "Kai", "Elio"];

  const NEEDS = [
    [/code|app|website|script|program|software|bug|api|game/i, "Coder", "Pragmatic builder who ships clean, tested code."],
    [/design|logo|ui|ux|brand|visual|poster/i, "Designer", "Visual thinker obsessed with layout and color."],
    [/market|campaign|sell|sales|launch|social|ads?\b|customers?/i, "Marketer", "Energetic storyteller who knows what makes people click."],
    [/data|analy|numbers|budget|cost|price|forecast|metrics/i, "Analyst", "Calm and precise; turns numbers into decisions."],
    [/plan|schedule|roadmap|timeline|event|trip/i, "Planner", "Organized and realistic about time."],
  ];

  function freshName(team) {
    const used = new Set(team.map((a) => a.name));
    return NAMES.find((n) => !used.has(n)) || `Agent${team.length + 1}`;
  }

  OS.demo = {
    async plan(goal, team) {
      await wait(900, 1600);
      const hire = [];
      const has = (role) => team.some((a) => a.role === role) || hire.some((h) => h.role === role);
      for (const [re, role, personality] of NEEDS) {
        if (hire.length < 2 && re.test(goal) && !has(role)) hire.push({ name: freshName([...team, ...hire]), role, personality });
      }
      const all = [...team, ...hire];
      const byRole = (r) => all.find((a) => a.role === r);
      const tasks = [];
      const researcher = byRole("Researcher");
      if (researcher) tasks.push({ agent: researcher.name, step: 1, instruction: `Research the key facts, audience and examples needed for: "${goal}".` });
      for (const h of all.filter((a) => !["Researcher", "Writer", "Critic"].includes(a.role))) {
        tasks.push({ agent: h.name, step: 1, instruction: `As the ${h.role}, produce your part of: "${goal}".` });
      }
      const writer = byRole("Writer");
      if (writer) tasks.push({ agent: writer.name, step: 2, instruction: `Using the research, draft the main deliverable for: "${goal}".` });
      const critic = byRole("Critic");
      if (critic) tasks.push({ agent: critic.name, step: 3, instruction: "Review the draft. List its 3 biggest weaknesses and how to fix them." });
      if (!tasks.length && all[0]) tasks.push({ agent: all[0].name, step: 1, instruction: `Work on: "${goal}".` });
      return {
        summary: `Alright team! ${hire.length ? `I'm bringing in ${hire.map((h) => `${h.name} the ${h.role}`).join(" and ")}. ` : ""}Research first, then we build, then we review.`,
        hire,
        fire: [],
        tasks,
      };
    },

    async work(agent, instruction, goal) {
      await wait(1800, 3600);
      const lines = {
        Researcher: ["Found three solid sources!", "The data tells a clear story.", "Research is done, boss."],
        Writer: ["Draft is ready, fresh off the press.", "Words written, coffee consumed.", "Here's a clean first draft."],
        Critic: ["A few weak spots. Fixable.", "Decent, but it needs tightening.", "I've marked the issues."],
        Coder: ["It compiles. Mostly kidding, it works.", "Code is done and tested.", "Shipped a clean version."],
        Designer: ["Mockups ready, colors on point.", "Here's a layout that pops.", "Design is done!"],
        Marketer: ["This will get clicks.", "Campaign plan locked in!", "Hooks and headlines ready."],
        Analyst: ["Numbers crunched.", "The spreadsheet has spoken.", "Here are the key metrics."],
        Planner: ["Timeline is set.", "Every step has a date now.", "Plan is ready."],
      };
      const pool = lines[agent.role] || ["Task complete!", "Done and dusted.", "Here you go."];
      const result = {
        Researcher: `**Research notes for:** ${goal}\n\n- **Audience:** people who need this solved quickly and clearly.\n- **What works elsewhere:** short, concrete examples beat long theory.\n- **Key facts:** (demo data) 3 main options exist; the simplest one usually wins.\n- **Risk:** trying to do too much at once.`,
        Writer: `## Draft: ${goal}\n\nHere is a clear, friendly first version. It opens with the main idea, gives three practical points, and ends with a call to action.\n\n1. **Start simple.** Focus on the one thing that matters most.\n2. **Show, don't tell.** Use a concrete example.\n3. **Finish strong.** Tell the reader exactly what to do next.`,
        Critic: `**Review**\n\n1. The intro is a bit long. Cut it to one sentence.\n2. Point 2 needs a real example.\n3. The ending should name one specific next step.`,
      }[agent.role] || `## ${agent.role} output\n\n(Demo) My contribution to "${goal}":\n\n- A focused first version of my part\n- Two alternatives worth considering\n- One recommendation`;
      return { message: U.pick(Math.random, pool), result };
    },

    async review(goal, results, round, finalRound) {
      await wait(1000, 1800);
      const writer = results.find((r) => r.agent.role === "Writer");
      if (round === 1 && writer && !finalRound) {
        return {
          approved: false,
          comment: "Good start! One fix before we ship.",
          revisions: [{ agent: writer.agent.name, instruction: "Apply the Critic's feedback: shorten the intro and add one concrete example." }],
          finalAnswer: "",
        };
      }
      const body = results.map((r) => `### ${r.agent.name}, ${r.agent.role}\n\n${r.result}`).join("\n\n");
      return {
        approved: true,
        comment: "Excellent work, everyone. Shipping it!",
        revisions: [],
        finalAnswer: `# ${goal}\n\n*This is a demo result. Add a Claude API key in Settings for real work.*\n\n${body}`,
      };
    },

    async design({ theme, reason, dress }) {
      await wait(500, 1000);
      const rand = U.rng(U.hash(theme + reason + dress.map((a) => a.id).join()));
      const picks = {
        medieval: ["bookshelf", "statue", "lamp", "plant", "trophy", "server", "cabinet", "fountain"],
        regular: ["plant", "bookshelf", "plant", "fountain", "server", "lamp", "cabinet", "trophy"],
        futuristic: ["server", "statue", "lamp", "plant", "trophy", "fountain", "bookshelf", "server"],
      }[theme];
      const zones = ["manager", "meeting", "lounge", "floor", "floor", "manager", "meeting", "floor", "lounge"];
      const decorations = reason === "agent_joined"
        ? [{ prop: U.pick(rand, picks), zone: "floor" }]
        : picks.map((prop, i) => ({ prop, zone: zones[i] }));
      return {
        officeName: OS.THEMES[theme].officeName,
        lighting: OS.THEMES[theme].lighting,
        narration: reason === "agent_joined"
          ? `A new desk appears for ${dress.map((a) => a.name).join(" and ")}.`
          : `The office transforms into the ${OS.THEMES[theme].name.toLowerCase()} style.`,
        decorations,
        characters: dress.map((a) => {
          const look = OS.defaultLook(a, theme);
          return { agentId: a.id, title: look.title, appearance: look.appearance };
        }),
      };
    },
  };
})();
