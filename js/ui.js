// Side panel, profile dialog, canvas loop and startup.
(function () {
  const st = OS.state, W = OS.world, U = OS.util, bus = OS.bus;
  const $ = (id) => document.getElementById(id);

  const EXAMPLES = [
    "Write a marketing plan for a small coffee shop",
    "Plan a 3-day trip to Kyoto on a budget",
    "Design a landing page for a habit-tracking app",
    "Write a Python script that renames photos by date",
  ];

  // ---------- tiny Markdown renderer (escapes everything first) ----------
  function md(src) {
    const esc = U.esc(src || "");
    const blocks = esc.split(/```/);
    return blocks.map((b, i) => {
      if (i % 2) return `<pre><code>${b.replace(/^\w*\n/, "")}</code></pre>`;
      const lines = b.split("\n");
      let html = "", list = null;
      const close = () => { if (list) { html += `</${list}>`; list = null; } };
      const inline = (s) => s
        .replace(/`([^`]+)`/g, "<code>$1</code>")
        .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
        .replace(/(^|[^*])\*([^*]+)\*/g, "$1<em>$2</em>");
      for (const line of lines) {
        let m;
        if ((m = line.match(/^(#{1,4})\s+(.*)/))) { close(); const n = Math.min(3, m[1].length); html += `<h${n}>${inline(m[2])}</h${n}>`; }
        else if ((m = line.match(/^\s*[-*]\s+(.*)/))) { if (list !== "ul") { close(); html += "<ul>"; list = "ul"; } html += `<li>${inline(m[1])}</li>`; }
        else if ((m = line.match(/^\s*\d+[.)]\s+(.*)/))) { if (list !== "ol") { close(); html += "<ol>"; list = "ol"; } html += `<li>${inline(m[1])}</li>`; }
        else if (/^\s*(---|\*\*\*)\s*$/.test(line)) { close(); html += "<hr>"; }
        else if (line.trim()) { close(); html += `<p>${inline(line)}</p>`; }
        else close();
      }
      close();
      return html;
    }).join("");
  }

  // ---------- portraits ----------
  function portrait(canvas, agent, size) {
    const dpr = window.devicePixelRatio || 1;
    canvas.width = size * dpr; canvas.height = size * dpr;
    canvas.style.width = size + "px"; canvas.style.height = size + "px";
    const c = canvas.getContext("2d");
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, size, size);
    const s = size / 60;
    c.translate(size / 2, size * 0.9);
    c.scale(s, s);
    OS.drawCharacter(c, OS.lookOf(agent, st.theme), { x: 0, y: 0, t: 0, facing: 1 });
  }

  // ---------- team list ----------
  function renderTeam() {
    const ul = $("team");
    ul.innerHTML = "";
    $("teamCount").textContent = `(${st.agents.length} + manager)`;
    for (const a of OS.allAgents()) {
      const look = OS.lookOf(a, st.theme);
      const li = document.createElement("li");
      li.innerHTML = `<canvas></canvas><div class="who"><div class="name">${U.esc(a.name)}</div>
        <div class="title">${U.esc(look.title)} · ${U.esc(a.role)}</div>
        ${a.currentTask ? `<div class="task">${U.esc(a.currentTask)}</div>` : ""}</div>
        <span class="status ${a.status}">${a.status}</span>`;
      li.onclick = () => openProfile(a.id);
      ul.appendChild(li);
      portrait(li.querySelector("canvas"), a, 40);
    }
  }
  let teamQueued = false;
  bus.on("agents:changed", () => {
    if (teamQueued) return;
    teamQueued = true;
    requestAnimationFrame(() => { teamQueued = false; renderTeam(); if (openId) fillProfile(); });
  });

  // ---------- log ----------
  bus.on("log", (e) => {
    const ol = $("log");
    const li = document.createElement("li");
    li.className = e.kind;
    const time = e.time.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    li.innerHTML = `<time>${time}</time><span class="who">${U.esc(e.who)}:</span> ${U.esc(e.text)}`;
    ol.appendChild(li);
    while (ol.children.length > 200) ol.removeChild(ol.firstChild);
    ol.scrollTop = ol.scrollHeight;
  });

  // ---------- result ----------
  bus.on("result", (text) => {
    $("resultCard").hidden = !text;
    $("result").innerHTML = md(text);
  });
  $("copyBtn").onclick = async () => {
    try { await navigator.clipboard.writeText(st.result); $("copyBtn").textContent = "Copied!"; }
    catch { $("copyBtn").textContent = "Copy failed"; }
    setTimeout(() => ($("copyBtn").textContent = "Copy"), 1500);
  };

  // ---------- busy state ----------
  bus.on("busy", (busy) => {
    $("runBtn").disabled = busy;
    $("runBtn").textContent = busy ? "The team is working..." : "Start working";
    $("hireBtn").disabled = busy;
  });

  // ---------- theme ----------
  function renderTheme() {
    document.body.dataset.theme = st.theme;
    const td = st.themeData[st.theme] || {};
    $("officeName").textContent = td.officeName || OS.THEMES[st.theme].officeName;
    $("brandIcon").textContent = OS.THEMES[st.theme].icon;
    document.querySelectorAll("[data-theme-btn]").forEach((b) => b.classList.toggle("active", b.dataset.themeBtn === st.theme));
    renderTeam();
  }
  bus.on("theme", renderTheme);
  document.querySelectorAll("[data-theme-btn]").forEach((b) => (b.onclick = () => OS.sim.setTheme(b.dataset.themeBtn)));

  // ---------- goal + hire ----------
  for (const ex of EXAMPLES) {
    const b = document.createElement("button");
    b.textContent = ex;
    b.onclick = () => ($("goal").value = ex);
    $("examples").appendChild(b);
  }
  $("runBtn").onclick = () => {
    const goal = $("goal").value.trim();
    if (!goal) { $("goal").focus(); return; }
    if (!st.settings.demo && !st.settings.apiKey.trim()) {
      OS.log("error", "Office", "Add a Claude API key in Settings, or turn on Demo mode.");
      $("settings").open = true;
      return;
    }
    OS.sim.runGoal(goal);
  };
  $("goal").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) $("runBtn").click();
  });
  const HIRE_NAMES = ["Nova", "Bram", "Iris", "Milo", "Sage", "Juno", "Theo", "Lyra", "Orin", "Pip", "Wren", "Kai", "Elio", "Vex"];
  const HIRE_PERSONALITY = {
    Researcher: "Curious and careful with facts.", Writer: "Clear, warm and concise.", Coder: "Pragmatic builder who ships clean code.",
    Designer: "Visual thinker obsessed with layout.", Critic: "Honest, sharp and constructive.", Analyst: "Calm and precise with numbers.",
    Marketer: "Energetic storyteller.", Planner: "Organized and realistic about time.",
  };
  $("hireBtn").onclick = async () => {
    const role = $("hireRole").value;
    const used = new Set(st.agents.map((a) => a.name));
    const name = HIRE_NAMES.find((n) => !used.has(n)) || `Agent ${st.agents.length + 1}`;
    $("hireBtn").disabled = true;
    await OS.sim.hire([{ name, role, personality: HIRE_PERSONALITY[role] }]);
    $("hireBtn").disabled = st.busy;
  };

  // ---------- profile dialog ----------
  let openId = null;
  function fillProfile() {
    const a = OS.findAgent(openId);
    if (!a) { $("profile").close(); return; }
    const look = OS.lookOf(a, st.theme);
    $("pName").textContent = a.name;
    $("pTitle").textContent = `${look.title} · ${a.role}`;
    $("pStatus").innerHTML = `<span class="status ${a.status}">${a.status}</span> ${U.esc(a.currentTask || "")}`;
    $("pPersonality").textContent = a.personality;
    $("pMemory").innerHTML = a.memory.length ? a.memory.map((m) => `<li>${U.esc(m)}</li>`).join("") : "<li>Nothing yet.</li>";
    $("pHistory").innerHTML = a.history.length
      ? a.history.slice().reverse().map((h) => `<details><summary>${U.esc(h.instruction)}</summary><div class="result">${md(h.result)}</div></details>`).join("")
      : "<p>No tasks yet.</p>";
    $("fireBtn").hidden = a.id === "manager";
    $("fireBtn").disabled = st.busy;
    portrait($("portrait"), a, 120);
  }
  function openProfile(id) {
    openId = id;
    W.selectedId = id;
    fillProfile();
    if (!$("profile").open) $("profile").showModal();
  }
  $("profile").addEventListener("close", () => { openId = null; W.selectedId = null; });
  $("fireBtn").onclick = () => {
    const a = OS.findAgent(openId);
    $("profile").close();
    if (a) OS.sim.fire(a);
  };

  // ---------- settings ----------
  function loadSettings() {
    try {
      const saved = JSON.parse(localStorage.getItem("ai-office-settings") || "{}");
      if (saved.apiKey) { st.settings.apiKey = saved.apiKey; st.settings.remember = true; st.settings.demo = false; }
    } catch { /* storage unavailable */ }
    $("apiKey").value = st.settings.apiKey;
    $("rememberKey").checked = st.settings.remember;
    $("demoToggle").checked = st.settings.demo;
  }
  function saveSettings() {
    st.settings.apiKey = $("apiKey").value.trim();
    st.settings.remember = $("rememberKey").checked;
    st.settings.demo = $("demoToggle").checked;
    try {
      if (st.settings.remember && st.settings.apiKey) localStorage.setItem("ai-office-settings", JSON.stringify({ apiKey: st.settings.apiKey }));
      else localStorage.removeItem("ai-office-settings");
    } catch { /* storage unavailable */ }
    $("modeBadge").textContent = st.settings.demo ? "Demo mode" : "Live: Claude API";
    $("modeBadge").classList.toggle("live", !st.settings.demo);
  }
  ["apiKey", "rememberKey", "demoToggle"].forEach((id) => $(id).addEventListener("change", saveSettings));
  $("apiKey").addEventListener("input", () => {
    if ($("apiKey").value.trim() && $("demoToggle").checked) $("demoToggle").checked = false;
    saveSettings();
  });
  $("modelsNote").textContent = `Models: Manager ${OS.MODELS.manager}, Environment and Workers ${OS.MODELS.worker}.`;

  // ---------- canvas ----------
  const canvas = $("office");
  const ctx = canvas.getContext("2d");
  function resize() {
    const r = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.round(r.width * dpr));
    canvas.height = Math.max(1, Math.round(r.height * dpr));
  }
  new ResizeObserver(resize).observe(canvas);
  const pos = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  canvas.addEventListener("mousemove", (e) => {
    W.hoverId = W.pick(...pos(e));
    canvas.style.cursor = W.hoverId ? "pointer" : "default";
  });
  canvas.addEventListener("mouseleave", () => (W.hoverId = null));
  canvas.addEventListener("click", (e) => { const id = W.pick(...pos(e)); if (id) openProfile(id); });

  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    W.update(dt);
    const dpr = window.devicePixelRatio || 1;
    W.render(ctx, canvas.width / dpr, canvas.height / dpr, dpr);
    requestAnimationFrame(frame);
  }

  // ---------- start ----------
  loadSettings();
  saveSettings();
  OS.sim.init();
  renderTheme();
  resize();
  requestAnimationFrame(frame);
})();
