// Simulation: connects the AIs to the world through the event bus.
(function () {
  const st = OS.state, W = OS.world, U = OS.util, bus = OS.bus;
  const MAX_TEAM = 10;

  OS.lookOf = function (agent, themeId) {
    return agent.looks[themeId] || OS.defaultLook(agent, themeId);
  };

  function makeAgent({ name, role, personality }) {
    return {
      id: U.uid(),
      name: String(name || "Agent").slice(0, 16),
      role: U.capitalize(String(role || "Assistant").split(/\s+/)[0]),
      personality: personality || "Helpful and focused.",
      status: "idle",
      currentTask: "",
      memory: [],
      history: [],
      looks: {},
    };
  }

  function setStatus(agent, status, task) {
    agent.status = status;
    if (task !== undefined) agent.currentTask = task;
    bus.emit("agents:changed");
  }

  function findByName(name) {
    const n = String(name || "").trim().toLowerCase();
    return st.agents.find((a) => a.name.toLowerCase() === n)
      || st.agents.find((a) => n.includes(a.name.toLowerCase()))
      || st.agents.find((a) => a.role.toLowerCase() === n);
  }

  // Apply an Environment AI answer to a theme.
  function applyEnv(theme, env, reason) {
    const td = (st.themeData[theme] = st.themeData[theme] || { decorations: [] });
    if (env.officeName) td.officeName = env.officeName;
    if (OS.LIGHTING.includes(env.lighting)) td.lighting = env.lighting;
    const decos = (env.decorations || []).filter((d) => OS.PROPS.includes(d.prop) && OS.ZONES.includes(d.zone));
    td.decorations = reason === "agent_joined" ? [...td.decorations, ...decos] : decos;
    td.designed = true;
    W.placeDecor(theme, td.decorations);
    for (const c of env.characters || []) {
      const agent = OS.findAgent(c.agentId);
      if (!agent) continue;
      const base = OS.defaultLook(agent, theme);
      const changed = !!agent.looks[theme];
      agent.looks[theme] = {
        title: String(c.title || base.title).slice(0, 32),
        appearance: OS.sanitizeAppearance(c.appearance, base.appearance),
      };
      const actor = W.actors.get(agent.id);
      if (actor && theme === st.theme && (changed || reason === "theme_change")) W.effect("poof", actor.x, actor.y);
    }
    if (env.narration) OS.log("env", "Environment AI", env.narration);
    bus.emit("agents:changed");
    bus.emit("theme");
  }

  async function design(theme, reason, dress) {
    try {
      const env = await OS.ai.environment.design({ theme, reason, dress });
      applyEnv(theme, env, reason);
    } catch (err) {
      OS.log("error", "Environment AI", `${err.message} Using default looks.`);
    }
  }

  async function returnToSeats(ids) {
    await Promise.all(ids.map((id) => {
      const s = W.seatOf(id);
      return W.walkTo(id, s.x, s.y);
    }));
  }

  OS.sim = {
    init() {
      st.manager = { ...makeAgent({ name: "Morgan", role: "Manager", personality: "Calm, decisive and encouraging." }), id: "manager" };
      st.agents = [
        makeAgent({ name: "Ada", role: "Researcher", personality: "Curious and thorough; loves good sources." }),
        makeAgent({ name: "Quill", role: "Writer", personality: "Witty wordsmith who values clarity." }),
        makeAgent({ name: "Rex", role: "Critic", personality: "Blunt but fair; spots weak arguments fast." }),
      ];
      W.theme = st.theme;
      W.layout(st.agents, true);
      W.addActor("manager", W.MANAGER_SEAT.x, W.MANAGER_SEAT.y);
      for (const a of st.agents) { const s = W.seatOf(a.id); W.addActor(a.id, s.x, s.y); }
      for (const id of OS.THEME_IDS) {
        st.themeData[id] = { officeName: OS.THEMES[id].officeName, lighting: OS.THEMES[id].lighting, decorations: [] };
      }
      OS.log("system", "Office", "Welcome! Give the Manager a goal, or switch themes at the top.");
      design(st.theme, "initial", OS.allAgents());
    },

    async setTheme(id) {
      if (!OS.THEMES[id] || id === st.theme) return;
      st.theme = id;
      W.setTheme(id);
      bus.emit("theme");
      OS.log("env", "Environment AI", `Transforming the office into the ${OS.THEMES[id].name} theme...`);
      const missing = OS.allAgents().filter((a) => !a.looks[id]);
      if (!st.themeData[id].designed || missing.length) {
        await design(id, "theme_change", st.themeData[id].designed ? missing : OS.allAgents());
      }
    },

    async hire(list) {
      const room = MAX_TEAM - st.agents.length;
      if (room <= 0) { OS.log("system", "Office", "The office is full (10 workers)."); return []; }
      const created = list.slice(0, room).map((h) => {
        let name = String(h.name || "Agent").trim();
        if (st.agents.some((a) => a.name.toLowerCase() === name.toLowerCase())) name += ` ${st.agents.length + 1}`;
        return makeAgent({ ...h, name });
      });
      if (!created.length) return [];
      st.agents.push(...created);
      OS.log("env", "Environment AI", `Preparing desks and character models for ${created.map((a) => `${a.name} (${a.role})`).join(", ")}...`);
      await design(st.theme, "agent_joined", created);
      W.layout(st.agents);
      bus.emit("agents:changed");
      for (const a of created) {
        W.addActor(a.id, W.door.x, W.door.y, true);
        W.effect("arrive", W.door.x, W.door.y);
        const look = OS.lookOf(a, st.theme);
        W.say(a.id, `Hi! I'm ${a.name}, your new ${look.title}.`, 3500);
        OS.log("system", a.name, `joined the team as ${look.title} (${a.role}).`);
        const s = W.seatOf(a.id);
        W.walkTo(a.id, s.x, s.y);
        await U.sleep(700);
      }
      // existing agents whose desk moved walk to the new one
      for (const a of st.agents) {
        if (created.includes(a) || a.status !== "idle") continue;
        const s = W.seatOf(a.id); W.walkTo(a.id, s.x, s.y);
      }
      return created;
    },

    async fire(agent) {
      if (!agent || agent.id === "manager") return;
      setStatus(agent, "leaving", "Leaving the office");
      W.say(agent.id, "Goodbye, everyone!", 2500);
      await W.walkTo(agent.id, W.door.x, W.door.y);
      W.effect("leave", W.door.x, W.door.y);
      W.removeActor(agent.id);
      st.agents = st.agents.filter((a) => a !== agent);
      OS.log("system", agent.name, "left the office. The Environment AI clears the desk and rearranges the floor.");
      W.layout(st.agents);
      for (const a of st.agents) if (a.status === "idle") { const s = W.seatOf(a.id); W.walkTo(a.id, s.x, s.y); }
      if (W.selectedId === agent.id) W.selectedId = null;
      bus.emit("agents:changed");
    },

    async runTask(agent, instruction, goal, earlier, slot) {
      const seat = W.seatOf(agent.id);
      setStatus(agent, "walking", instruction);
      await W.walkTo(agent.id, seat.x, seat.y);
      setStatus(agent, "working", instruction);
      W.say(agent.id, U.pick(Math.random, ["On it!", "Let's do this.", "Working on it...", "Give me a moment."]), 2200);
      OS.log("worker", agent.name, `started: ${instruction}`);
      let out;
      try {
        out = await OS.ai.worker.run(agent, instruction, goal, earlier);
      } catch (err) {
        OS.log("error", agent.name, err.message);
        out = { message: "I hit a problem with that one.", result: `*(${agent.name} couldn't finish: ${err.message})*` };
      }
      agent.memory.push(`Did: ${instruction.slice(0, 120)}`);
      if (agent.memory.length > 12) agent.memory.shift();
      agent.history.push({ instruction, result: out.result, time: new Date() });
      // deliver the work to the manager
      setStatus(agent, "delivering", instruction);
      const spot = W.DELIVER_SPOTS[slot % W.DELIVER_SPOTS.length];
      await W.walkTo(agent.id, spot[0], spot[1]);
      W.say(agent.id, out.message, 3500);
      OS.log("worker", agent.name, `"${out.message}"`);
      await U.sleep(1200);
      W.say("manager", U.pick(Math.random, ["Thanks!", "Nice work.", "Got it.", "Great, thank you!"]), 1800);
      setStatus(agent, "idle", "");
      W.walkTo(agent.id, seat.x, seat.y);
      return { agent, instruction, result: out.result || "" };
    },

    async meeting(agents, text) {
      const ids = ["manager", ...agents.map((a) => a.id)];
      agents.forEach((a) => setStatus(a, "meeting", "Kickoff meeting"));
      await Promise.all(ids.map((id, i) => {
        const s = W.MEETING_SEATS[i % W.MEETING_SEATS.length];
        return W.walkTo(id, s[0], s[1]);
      }));
      W.meetingTarget = 1;
      W.say("manager", text, 4200);
      await U.sleep(2200);
      agents.forEach((a, i) => setTimeout(() => W.say(a.id, U.pick(Math.random, ["Got it!", "Sounds good.", "Let's go!", "On it, boss."]), 1800), i * 250));
      await U.sleep(2200);
      W.meetingTarget = 0;
      agents.forEach((a) => setStatus(a, "idle", ""));
      await returnToSeats(ids);
    },

    async runGoal(goal) {
      if (st.busy || !goal.trim()) return;
      st.busy = true;
      st.result = "";
      bus.emit("busy", true);
      bus.emit("result", "");
      const mgr = st.manager;
      try {
        OS.log("manager", "You", goal);
        setStatus(mgr, "thinking", "Planning");
        W.say("manager", "Hmm, let me plan this...", 60000);
        const plan = await OS.ai.manager.plan(goal);
        W.say("manager", "Plan ready!", 1500);
        OS.log("manager", "Manager AI", plan.summary);

        for (const name of plan.fire || []) {
          const a = findByName(name);
          if (a) { OS.log("manager", "Manager AI", `Letting ${a.name} go.`); await OS.sim.fire(a); }
        }
        if ((plan.hire || []).length) {
          OS.log("manager", "Manager AI", `Hiring: ${plan.hire.map((h) => `${h.name} (${h.role})`).join(", ")}`);
          await OS.sim.hire(plan.hire);
        }

        // resolve tasks to agents
        const tasks = [];
        for (const t of plan.tasks || []) {
          const agent = findByName(t.agent) || st.agents[tasks.length % Math.max(1, st.agents.length)];
          if (agent) tasks.push({ agent, step: Math.max(1, t.step | 0), instruction: t.instruction });
        }
        if (!tasks.length) throw new Error("The Manager didn't assign any tasks.");
        const involved = [...new Set(tasks.map((t) => t.agent))];

        setStatus(mgr, "meeting", "Kickoff meeting");
        await OS.sim.meeting(involved, plan.summary);

        setStatus(mgr, "idle", "Waiting for results");
        let results = [];
        const steps = [...new Set(tasks.map((t) => t.step))].sort((a, b) => a - b);
        for (const step of steps) {
          const batch = tasks.filter((t) => t.step === step);
          OS.log("manager", "Manager AI", `Step ${step}: ${batch.map((t) => t.agent.name).join(", ")} ${batch.length > 1 ? "work in parallel" : "is working"}.`);
          const earlier = results.slice();
          const done = await Promise.all(batch.map((t, i) => OS.sim.runTask(t.agent, t.instruction, goal, earlier, i)));
          results.push(...done);
        }

        // review loop
        let final = "";
        for (let round = 1; round <= 3; round++) {
          const last = round === 3;
          setStatus(mgr, "thinking", "Reviewing work");
          W.say("manager", "Reviewing the team's work...", 60000);
          const rev = await OS.ai.manager.review(goal, results, round, last);
          W.say("manager", rev.comment || (rev.approved ? "Approved!" : "Some fixes needed."), 3500);
          OS.log("manager", "Manager AI", rev.comment || "");
          if (rev.approved || last || !(rev.revisions || []).length) {
            final = rev.finalAnswer || results.map((r) => `### ${r.agent.name}\n\n${r.result}`).join("\n\n");
            break;
          }
          setStatus(mgr, "idle", "Waiting for revisions");
          const fixes = rev.revisions.map((r) => ({ agent: findByName(r.agent), instruction: r.instruction })).filter((r) => r.agent);
          OS.log("manager", "Manager AI", `Revisions requested from ${fixes.map((f) => f.agent.name).join(", ")}.`);
          const redone = await Promise.all(fixes.map((f, i) => OS.sim.runTask(f.agent, f.instruction, goal, results, i)));
          for (const r of redone) {
            const idx = results.findIndex((x) => x.agent === r.agent);
            if (idx >= 0) results[idx] = r; else results.push(r);
          }
        }

        st.result = final;
        bus.emit("result", final);
        setStatus(mgr, "idle", "");
        W.say("manager", "We did it! Great job, team!", 4000);
        OS.log("manager", "Manager AI", "Goal complete! The final result is in the Result panel.");
        W.celebrate();
      } catch (err) {
        OS.log("error", "Office", err.message);
        W.say("manager", "Something went wrong. Check the log.", 4000);
        for (const a of OS.allAgents()) if (a.status !== "leaving") a.status = "idle";
        W.meetingTarget = 0;
        returnToSeats(OS.allAgents().map((a) => a.id));
      } finally {
        st.busy = false;
        bus.emit("busy", false);
        bus.emit("agents:changed");
      }
    },
  };
})();
