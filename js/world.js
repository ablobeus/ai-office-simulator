// The office world: isometric layout, movement, effects and rendering.
(function () {
  const U = OS.util;
  const TW = 64, TH = 32, WALL = 86;
  const L = Math.hypot(TW / 2, TH / 2); // on-screen length of one tile edge
  const DESK_XS = [1.2, 4.2, 7.2, 10.2];
  const AISLE_X = 12.4;

  const W = (OS.world = {
    cols: 14,
    rows: 11,
    rowsAnim: 11,
    desks: [],
    aisleYs: [5.5],
    door: { x: AISLE_X, y: 10.6 },
    actors: new Map(),
    effects: [],
    particles: [],
    decorByTheme: {},
    theme: "regular",
    fromTheme: null,
    transStart: 0,
    transDur: 1.5,
    meeting: 0,
    meetingTarget: 0,
    t: 0,
    hoverId: null,
    selectedId: null,
    cam: { s: 1, x: 0, y: 0, ready: false },
  });

  const P = (gx, gy, h = 0) => [((gx - gy) * TW) / 2, ((gx + gy) * TH) / 2 - h];
  W.P = P;

  // ---------------- layout ----------------
  W.deskY = (r) => 7 + r * 3;
  W.MANAGER_SEAT = { x: 2.4, y: 1.6 };
  W.MEETING_SEATS = [
    [7.5, 1.2], [6.6, 1.2], [8.4, 1.2], [5.8, 2.2], [9.2, 2.2],
    [6.6, 3.3], [7.5, 3.3], [8.4, 3.3], [5.8, 3.4], [9.2, 3.4], [10.6, 2.0],
  ];
  W.DELIVER_SPOTS = [[2.0, 3.6], [3.0, 3.6], [1.2, 3.9], [3.8, 3.9], [2.5, 4.3], [1.6, 4.4], [3.4, 4.4]];
  W.LOUNGE_SPOTS = [[11.2, 1.6], [12.2, 2.4], [11.0, 2.9], [12.8, 1.6]];

  W.layout = function (workers, instant) {
    const R = Math.max(1, Math.ceil(workers.length / 4));
    W.rows = Math.max(11, W.deskY(R - 1) + 3);
    if (instant) W.rowsAnim = W.rows;
    const old = new Map(W.desks.map((d) => [d.agentId, d]));
    W.desks = workers.map((a, i) => {
      const x = DESK_XS[i % 4], y = W.deskY(Math.floor(i / 4));
      const prev = old.get(a.id);
      const born = prev && prev.x === x && prev.y === y ? prev.born : instant ? -99 : W.t;
      return { agentId: a.id, x, y, seat: { x: x + 0.55, y: y - 0.35 }, born };
    });
    W.aisleYs = [5.5];
    for (let r = 1; r < R; r++) W.aisleYs.push(W.deskY(r) - 1.5);
    W.door = { x: AISLE_X, y: W.rows - 0.4 };
    for (const id of Object.keys(W.decorByTheme)) W.placeDecor(id, W.decorByTheme[id].source, true);
  };

  W.seatOf = (id) => (id === "manager" ? W.MANAGER_SEAT : (W.desks.find((d) => d.agentId === id) || {}).seat || W.door);

  function zoneAt(x, y) {
    if (y < 5) return x < 5 ? "manager" : x < 10 ? "meeting" : "lounge";
    return "floor";
  }
  W.zoneAt = zoneAt;

  function aisleOf(p) {
    let best = W.aisleYs[0];
    for (const a of W.aisleYs) if (a <= p.y + 0.01) best = a;
    return best;
  }
  function exitPath(p) {
    if (p.y >= 5) return [[p.x, aisleOf(p)]];
    const z = zoneAt(p.x, p.y);
    let ex = p.x;
    if (z === "manager") ex = 4.5;
    else if (z === "meeting") ex = p.x < 7.5 ? 5.5 : 9.6;
    return [[ex, p.y], [ex, 5.5]];
  }
  function route(from, to) {
    const a = exitPath(from);
    const b = exitPath(to).reverse();
    const ay = a[a.length - 1][1], by = b[0][1];
    const pts = [...a];
    if (Math.abs(ay - by) > 0.01) pts.push([AISLE_X, ay], [AISLE_X, by]);
    pts.push(...b, [to.x, to.y]);
    const out = [];
    for (const p of pts) {
      const last = out[out.length - 1] || [from.x, from.y];
      if (Math.abs(last[0] - p[0]) > 0.01 || Math.abs(last[1] - p[1]) > 0.01) out.push(p);
    }
    return out;
  }

  // ---------------- decorations ----------------
  function slots() {
    const s = {
      manager: [[0.25, 0.25], [4.15, 0.25], [0.25, 4.0]],
      meeting: [[5.25, 0.25], [9.45, 0.25], [7.2, 4.15]],
      lounge: [[10.3, 0.25], [13.35, 2.3], [13.35, 4.1]],
      floor: [],
    };
    const R = Math.max(1, Math.ceil(W.desks.length / 4));
    for (let r = 0; r < R; r++) s.floor.push([0.15, W.deskY(r) - 0.2], [13.35, W.deskY(r) + 0.1], [0.15, W.deskY(r) + 1.0]);
    return s;
  }
  // list: [{prop, zone}] from the Environment AI
  W.placeDecor = function (themeId, list, keepBirth) {
    const s = slots();
    const used = { manager: 0, meeting: 0, lounge: 0, floor: 0 };
    const prev = (W.decorByTheme[themeId] || { items: [] }).items;
    const items = [];
    (list || []).forEach((d, i) => {
      const zone = s[d.zone] ? d.zone : "floor";
      const spot = s[zone][used[zone]++];
      if (!spot || !OS.PROPS.includes(d.prop)) return;
      const old = prev.find((p) => p.key === `${d.prop}:${zone}:${i}`);
      items.push({ key: `${d.prop}:${zone}:${i}`, prop: d.prop, x: spot[0], y: spot[1], born: old && keepBirth ? old.born : old ? old.born : W.t });
    });
    W.decorByTheme[themeId] = { source: list, items };
  };

  // ---------------- actors ----------------
  W.addActor = function (id, x, y, fadeIn) {
    const a = { id, x, y, path: [], resolve: null, facing: 1, bubble: null, bubbleUntil: 0, alpha: fadeIn ? 0 : 1, fade: fadeIn ? 1 : 0, speed: 3.2 };
    W.actors.set(id, a);
    return a;
  };
  W.removeActor = function (id) {
    const a = W.actors.get(id);
    if (a) a.fade = -1;
  };
  W.teleport = function (id, x, y) {
    const a = W.actors.get(id);
    if (a) Object.assign(a, { x, y, path: [] });
  };
  W.walkTo = function (id, x, y) {
    const a = W.actors.get(id);
    if (!a) return Promise.resolve();
    if (a.resolve) a.resolve();
    return new Promise((res) => {
      a.path = route({ x: a.x, y: a.y }, { x, y });
      a.resolve = res;
      if (!a.path.length) { a.resolve = null; res(); }
    });
  };
  W.say = function (id, text, ms = 3800) {
    const a = W.actors.get(id);
    if (!a || !text) return;
    a.bubble = String(text);
    a.bubbleUntil = W.t + ms / 1000;
  };

  // ---------------- effects ----------------
  W.effect = function (type, x, y, extra) {
    W.effects.push({ type, x, y, t0: W.t, dur: type === "poof" ? 0.8 : 1.6, ...(extra || {}) });
  };
  W.celebrate = function () {
    const T = OS.THEMES[W.theme];
    const colors = [T.accent, T.glow, T.glow2, "#ffffff", "#7cff6b"];
    for (let i = 0; i < 160; i++) {
      W.particles.push({
        x: Math.random(), y: -0.05 - Math.random() * 0.3,
        vx: (Math.random() - 0.5) * 0.15, vy: 0.15 + Math.random() * 0.25,
        r: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 8,
        c: colors[i % colors.length], life: 4 + Math.random() * 2,
      });
    }
  };
  W.setTheme = function (id) {
    if (id === W.theme) return;
    W.fromTheme = W.theme;
    W.theme = id;
    W.transStart = W.t;
  };

  // ---------------- update ----------------
  W.update = function (dt) {
    W.t += dt;
    W.rowsAnim += (W.rows - W.rowsAnim) * Math.min(1, dt * 2.5);
    if (Math.abs(W.rows - W.rowsAnim) < 0.01) W.rowsAnim = W.rows;
    W.meeting += (W.meetingTarget - W.meeting) * Math.min(1, dt * 3);
    if (W.fromTheme && W.t - W.transStart > W.transDur) W.fromTheme = null;

    for (const a of [...W.actors.values()]) {
      if (a.path.length) {
        const [tx, ty] = a.path[0];
        const dx = tx - a.x, dy = ty - a.y;
        const dist = Math.hypot(dx, dy);
        const step = a.speed * dt;
        const sdx = dx - dy;
        if (Math.abs(sdx) > 0.01) a.facing = sdx > 0 ? 1 : -1;
        if (dist <= step) {
          a.x = tx; a.y = ty;
          a.path.shift();
          if (!a.path.length && a.resolve) { const r = a.resolve; a.resolve = null; r(); }
        } else {
          a.x += (dx / dist) * step;
          a.y += (dy / dist) * step;
        }
      }
      if (a.fade > 0) { a.alpha = Math.min(1, a.alpha + dt * 1.8); if (a.alpha >= 1) a.fade = 0; }
      if (a.fade < 0) { a.alpha -= dt * 1.5; if (a.alpha <= 0) W.actors.delete(a.id); }
    }
    W.effects = W.effects.filter((e) => W.t - e.t0 < e.dur);
    for (const p of W.particles) {
      p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 0.05 * dt; p.r += p.vr * dt; p.life -= dt;
    }
    W.particles = W.particles.filter((p) => p.life > 0 && p.y < 1.2);
  };

  // ---------------- drawing primitives ----------------
  let ctx = null;
  function quad(pts, fill, stroke) {
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.stroke(); }
  }
  function box(x, y, w, d, h, c, z = 0) {
    quad([P(x, y + d, z), P(x + w, y + d, z), P(x + w, y + d, z + h), P(x, y + d, z + h)], c);
    quad([P(x + w, y, z), P(x + w, y + d, z), P(x + w, y + d, z + h), P(x + w, y, z + h)], U.shade(c, -0.2));
    quad([P(x, y, z + h), P(x + w, y, z + h), P(x + w, y + d, z + h), P(x, y + d, z + h)], U.shade(c, 0.14));
  }
  // vertical panel facing the viewer, in plane y = const
  function panel(x0, x1, y, z0, z1, fill) {
    quad([P(x0, y, z0), P(x1, y, z0), P(x1, y, z1), P(x0, y, z1)], fill);
  }
  function dot(x, y, z, r, c, blur) {
    const [sx, sy] = P(x, y, z);
    if (blur) { ctx.shadowColor = c; ctx.shadowBlur = blur; }
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.fillStyle = c;
    ctx.fill();
    ctx.shadowBlur = 0;
  }
  function flame(x, y, z, T, size = 2.4) {
    const f = size + Math.sin(W.t * 13 + x * 7 + y * 3) * 0.5;
    dot(x, y, z, f * 3, U.rgba(T.glow, 0.12));
    dot(x, y, z, f, "#ffd27a", 8);
  }

  // ---------------- background, floor and walls ----------------
  function drawBackground(T, cw, ch) {
    if (T.id === "futuristic") {
      const g = ctx.createLinearGradient(0, 0, 0, ch);
      g.addColorStop(0, "#020310");
      g.addColorStop(1, "#0b0620");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, cw, ch);
      const rand = U.rng(7);
      for (let i = 0; i < 140; i++) {
        const tw = 0.5 + 0.5 * Math.sin(W.t * (1 + rand() * 2) + i);
        ctx.fillStyle = `rgba(255,255,255,${0.2 + 0.6 * tw * rand()})`;
        ctx.fillRect(rand() * cw, rand() * ch, 1.5, 1.5);
      }
    } else if (T.id === "medieval") {
      const g = ctx.createRadialGradient(cw / 2, ch / 2, 50, cw / 2, ch / 2, Math.max(cw, ch));
      g.addColorStop(0, "#2a1d12");
      g.addColorStop(1, "#0d0906");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, cw, ch);
    } else {
      const g = ctx.createLinearGradient(0, 0, 0, ch);
      g.addColorStop(0, "#dfe7f0");
      g.addColorStop(1, "#b9c4d2");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, cw, ch);
    }
  }

  function drawFloor(T) {
    const rowsVis = Math.ceil(W.rowsAnim);
    const rand = U.rng(99);
    for (let gy = 0; gy < rowsVis; gy++) {
      const alpha = U.clamp(W.rowsAnim - gy, 0, 1);
      ctx.globalAlpha = alpha;
      for (let gx = 0; gx < W.cols; gx++) {
        const z = zoneAt(gx + 0.5, gy + 0.5);
        const col = T.floor[z][(gx + gy) % 2];
        quad([P(gx, gy), P(gx + 1, gy), P(gx + 1, gy + 1), P(gx, gy + 1)], col, T.grid);
        const r = rand();
        if (T.id === "medieval" && z !== "manager" && r < 0.35) {
          const [sx, sy] = P(gx + 0.3 + r, gy + 0.5);
          ctx.fillStyle = "rgba(0,0,0,0.12)";
          ctx.fillRect(sx, sy, 6, 2);
        }
        if (z === "meeting" && W.meeting > 0.02) {
          const pulse = 0.6 + 0.4 * Math.sin(W.t * 4);
          quad([P(gx, gy), P(gx + 1, gy), P(gx + 1, gy + 1), P(gx, gy + 1)], U.rgba(T.glow, 0.28 * W.meeting * pulse));
        }
      }
    }
    ctx.globalAlpha = 1;
    // planks in the manager room
    if (T.id !== "futuristic") {
      ctx.strokeStyle = "rgba(0,0,0,0.12)";
      ctx.lineWidth = 1;
      for (let i = 0.5; i < 5; i += 0.5) {
        const a = P(0, i), b = P(5, i);
        ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
      }
    }
    // front slab edges
    const R = W.rowsAnim;
    quad([P(0, R), P(W.cols, R), P(W.cols, R, -10), P(0, R, -10)], T.edge);
    quad([P(W.cols, 0), P(W.cols, R), P(W.cols, R, -10), P(W.cols, 0, -10)], U.shade(T.edge, -0.25));
    // zone separators
    ctx.strokeStyle = U.rgba(T.trim, T.id === "futuristic" ? 0.9 : 0.6);
    ctx.lineWidth = T.id === "medieval" ? 3 : 2;
    if (T.id === "futuristic") { ctx.shadowColor = T.trim; ctx.shadowBlur = 8; }
    for (const [a, b] of [[P(5, 0), P(5, 5)], [P(10, 0), P(10, 5)], [P(0, 5), P(14, 5)]]) {
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    }
    ctx.shadowBlur = 0;
    // entrance pad
    const d = W.door;
    const pad = [P(d.x - 0.6, d.y - 0.5), P(d.x + 0.6, d.y - 0.5), P(d.x + 0.6, d.y + 0.4), P(d.x - 0.6, d.y + 0.4)];
    if (T.id === "futuristic") {
      ctx.shadowColor = T.glow; ctx.shadowBlur = 14;
      quad(pad, U.rgba(T.glow, 0.25 + 0.1 * Math.sin(W.t * 3)), T.glow);
      ctx.shadowBlur = 0;
    } else quad(pad, T.id === "medieval" ? "#7a1f2b" : "#5f6978", U.rgba(T.trim, 0.8));
    const [lx, ly] = P(d.x, d.y + 0.6);
    ctx.font = "bold 9px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillStyle = U.rgba(T.label, 0.85);
    ctx.fillText(T.door, lx, ly + 6);
  }

  function inWall(origin, dirX, dirY, fn) {
    ctx.save();
    ctx.transform(dirX / L, dirY / L, 0, 1, origin[0], origin[1]);
    fn();
    ctx.restore();
  }

  function wallDecorBack(T) {
    const len = W.cols * L;
    if (T.id === "medieval") {
      ctx.strokeStyle = "rgba(0,0,0,0.18)";
      ctx.lineWidth = 1;
      for (let row = 0; row < WALL / 12; row++) {
        const y = -row * 12;
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(len, y); ctx.stroke();
        for (let x = (row % 2) * 14; x < len; x += 28) { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - 12); ctx.stroke(); }
      }
      for (const cx of [2.5, 12]) archWindow(cx * L, T);
      for (const cx of [5, 10]) banner(cx * L, T.id === "medieval" && cx === 5 ? "#7a1f2b" : "#2d4a7a", T);
      for (const cx of [1, 4, 6.5, 9, 13.3]) torch(cx * L, T);
    } else if (T.id === "regular") {
      for (const cx of [1.2, 11]) officeWindow(cx * L, 2.6 * L);
      // whiteboard in meeting room
      ctx.fillStyle = "#fafafa"; ctx.fillRect(5.8 * L, -66, 3.4 * L, 40);
      ctx.strokeStyle = "#9aa3ad"; ctx.lineWidth = 2; ctx.strokeRect(5.8 * L, -66, 3.4 * L, 40);
      ctx.strokeStyle = "#3b82f6"; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(6.2 * L, -40); ctx.lineTo(6.8 * L, -55); ctx.lineTo(7.4 * L, -46); ctx.lineTo(8 * L, -58); ctx.stroke();
      ctx.fillStyle = "#e05252"; ctx.fillRect(8.3 * L, -60, 20, 3); ctx.fillRect(8.3 * L, -52, 26, 3);
      // clock
      ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(4.2 * L, -62, 9, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#333"; ctx.lineWidth = 1.5; ctx.stroke();
      const ang = W.t * 0.5;
      ctx.beginPath(); ctx.moveTo(4.2 * L, -62); ctx.lineTo(4.2 * L + Math.cos(ang) * 6, -62 + Math.sin(ang) * 6); ctx.stroke();
      ctx.fillStyle = "#8c97a6"; ctx.fillRect(0, -6, len, 6);
    } else {
      // panoramic window with planet
      ctx.fillStyle = "#050818"; ctx.fillRect(0.4 * L, -76, 4.2 * L, 52);
      ctx.fillStyle = "#3a2a7a"; ctx.beginPath(); ctx.arc(3.2 * L, -36, 22, Math.PI, 0); ctx.fill();
      ctx.fillStyle = "#fff";
      const rand = U.rng(3);
      for (let i = 0; i < 30; i++) ctx.fillRect(0.4 * L + rand() * 4.2 * L, -76 + rand() * 40, 1.2, 1.2);
      ctx.fillStyle = "#050818"; ctx.fillRect(10.4 * L, -76, 3.2 * L, 52);
      ctx.fillStyle = "#ff7a3d"; ctx.beginPath(); ctx.arc(12 * L, -60, 8, 0, Math.PI * 2); ctx.fill();
      // holo screen with bars in the meeting room
      ctx.shadowColor = T.glow; ctx.shadowBlur = 10;
      ctx.strokeStyle = T.glow; ctx.lineWidth = 1.5; ctx.strokeRect(5.7 * L, -72, 3.6 * L, 44);
      for (let i = 0; i < 9; i++) {
        const h = 8 + 26 * (0.5 + 0.5 * Math.sin(W.t * 1.5 + i * 1.3));
        ctx.fillStyle = i % 3 === 0 ? T.glow2 : T.glow;
        ctx.fillRect(5.9 * L + i * 13, -30 - h, 8, h);
      }
      // neon strips
      ctx.fillStyle = T.glow; ctx.fillRect(0, -3, len, 3);
      ctx.fillStyle = T.glow2; ctx.fillRect(0, -WALL + 2, len, 2);
      ctx.shadowBlur = 0;
    }
    // zone labels
    ctx.font = "bold 10px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillStyle = T.label;
    const labels = [[2.5, T.labels.manager], [7.5, T.labels.meeting], [12, T.labels.lounge]];
    for (const [cx, text] of labels) ctx.fillText(text, cx * L, -WALL + 14);
  }

  function wallDecorLeft(T) {
    const len = W.rowsAnim * L;
    if (T.id === "medieval") {
      ctx.strokeStyle = "rgba(0,0,0,0.18)";
      ctx.lineWidth = 1;
      for (let row = 0; row < WALL / 12; row++) {
        const y = -row * 12;
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(len, y); ctx.stroke();
        for (let x = (row % 2) * 14; x < len; x += 28) { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - 12); ctx.stroke(); }
      }
    }
    for (let k = 1.5; k < W.rowsAnim - 0.5; k += 3) {
      const u = (W.rowsAnim - k) * L;
      if (T.id === "medieval") { banner(u, k % 2 ? "#3f6b3a" : "#7a1f2b", T); torch(u + 1.4 * L, T); }
      else if (T.id === "regular") officeWindow(u - 0.9 * L, 1.8 * L);
      else {
        ctx.shadowColor = T.glow2; ctx.shadowBlur = 10;
        ctx.strokeStyle = T.glow2; ctx.lineWidth = 1.5;
        ctx.strokeRect(u - 0.8 * L, -66, 1.6 * L, 34);
        ctx.fillStyle = U.rgba(T.glow2, 0.15); ctx.fillRect(u - 0.8 * L, -66, 1.6 * L, 34);
        ctx.shadowBlur = 0;
      }
    }
    if (T.id === "futuristic") {
      ctx.shadowColor = T.glow; ctx.shadowBlur = 10;
      ctx.fillStyle = T.glow; ctx.fillRect(0, -3, len, 3);
      ctx.shadowBlur = 0;
    } else if (T.id === "regular") { ctx.fillStyle = "#8c97a6"; ctx.fillRect(0, -6, len, 6); }
    ctx.font = "bold 10px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillStyle = T.label;
    ctx.fillText(T.labels.floor, (W.rowsAnim - 7.5) * L, -WALL + 14);
  }

  function archWindow(x, T) {
    ctx.fillStyle = "#2b2140";
    ctx.beginPath();
    ctx.moveTo(x - 12, -22); ctx.lineTo(x - 12, -56); ctx.arc(x, -56, 12, Math.PI, 0); ctx.lineTo(x + 12, -22); ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "rgba(176,108,255,0.35)";
    ctx.fillRect(x - 10, -54, 20, 30);
    ctx.strokeStyle = T.trim; ctx.lineWidth = 2; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x, -68); ctx.lineTo(x, -22); ctx.moveTo(x - 12, -42); ctx.lineTo(x + 12, -42); ctx.stroke();
  }
  function banner(x, color, T) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x - 9, -74); ctx.lineTo(x + 9, -74); ctx.lineTo(x + 9, -34); ctx.lineTo(x, -40); ctx.lineTo(x - 9, -34); ctx.closePath();
    ctx.fill();
    ctx.fillStyle = T.accent;
    ctx.beginPath(); ctx.arc(x, -58, 4.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillRect(x - 10, -76, 20, 2.5);
  }
  function torch(x, T) {
    ctx.fillStyle = "#4a3320"; ctx.fillRect(x - 2, -50, 4, 12);
    const f = 3.2 + Math.sin(W.t * 12 + x) * 0.7;
    ctx.fillStyle = U.rgba(T.glow, 0.15); ctx.beginPath(); ctx.arc(x, -54, f * 5, 0, Math.PI * 2); ctx.fill();
    ctx.shadowColor = T.glow; ctx.shadowBlur = 10;
    ctx.fillStyle = "#ffcf6a"; ctx.beginPath(); ctx.arc(x, -54, f, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
  }
  function officeWindow(x, w) {
    const g = ctx.createLinearGradient(0, -74, 0, -26);
    g.addColorStop(0, "#9fd4ff"); g.addColorStop(1, "#e3f3ff");
    ctx.fillStyle = g; ctx.fillRect(x, -74, w, 48);
    ctx.fillStyle = "rgba(255,255,255,0.8)";
    ctx.beginPath(); ctx.ellipse(x + w * 0.3, -60, 10, 4, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#fff"; ctx.lineWidth = 3; ctx.strokeRect(x, -74, w, 48);
    ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x + w / 2, -74); ctx.lineTo(x + w / 2, -26); ctx.stroke();
  }

  function drawWalls(T) {
    const R = W.rowsAnim;
    // left wall (plane x = 0)
    quad([P(0, 0), P(0, R), P(0, R, WALL), P(0, 0, WALL)], T.wallL);
    inWall(P(0, R), TW / 2, -TH / 2, () => wallDecorLeft(T));
    // back wall (plane y = 0)
    quad([P(0, 0), P(W.cols, 0), P(W.cols, 0, WALL), P(0, 0, WALL)], T.wallR);
    inWall(P(0, 0), TW / 2, TH / 2, () => wallDecorBack(T));
    // top trims
    ctx.strokeStyle = T.trim;
    ctx.lineWidth = 3;
    const a = P(0, R, WALL), b = P(0, 0, WALL), c = P(W.cols, 0, WALL);
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.lineTo(c[0], c[1]); ctx.stroke();
  }

  // ---------------- furniture ----------------
  function drawDesk(T, d, working) {
    const { x, y } = d;
    if (T.id === "medieval") {
      box(x, y, 1.4, 0.7, 14, T.desk);
      box(x + 0.2, y + 0.15, 0.5, 0.38, 1.5, "#efe2bf", 14);
      quad([P(x + 0.45, y + 0.15, 15.6), P(x + 0.45, y + 0.53, 15.6)], null, "#b49a6a");
      box(x + 1.0, y + 0.18, 0.1, 0.1, 7, "#f4ecd8", 14);
      flame(x + 1.05, y + 0.23, 23, T, working ? 3 : 2.2);
      box(x + 0.85, y + 0.45, 0.12, 0.12, 3, "#1d1d2a", 14);
      if (working) dot(x + 0.45 + Math.sin(W.t * 6) * 0.12, y + 0.34, 17, 1.5, T.glow2, 6);
    } else if (T.id === "regular") {
      box(x, y, 1.4, 0.7, 13, T.desk);
      box(x + 0.62, y + 0.22, 0.1, 0.08, 5, "#333", 13);
      box(x + 0.3, y + 0.17, 0.75, 0.06, 13, "#2a2f37", 17);
      const scr = working ? U.shade("#5ec8ff", Math.sin(W.t * 3) * 0.15) : "#2c4a63";
      panel(x + 0.33, x + 1.02, y + 0.235, 19, 28, scr);
      if (working) for (let i = 0; i < 3; i++) panel(x + 0.4, x + 0.6 + ((W.t * 0.7 + i * 0.3) % 0.4), y + 0.236, 21 + i * 2.2, 21.8 + i * 2.2, "#ffffff");
      box(x + 0.35, y + 0.42, 0.55, 0.16, 1, "#d6d9de", 13);
      box(x + 1.12, y + 0.4, 0.12, 0.12, 4, "#ffffff", 13);
    } else {
      box(x, y, 1.4, 0.7, 11, T.desk);
      ctx.shadowColor = T.glow; ctx.shadowBlur = 8;
      ctx.strokeStyle = T.glow; ctx.lineWidth = 1.5;
      const a = P(x, y + 0.7, 11), b = P(x + 1.4, y + 0.7, 11), c = P(x + 1.4, y, 11);
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.lineTo(c[0], c[1]); ctx.stroke();
      ctx.shadowBlur = 0;
      const al = working ? 0.38 + 0.1 * Math.sin(W.t * 4) : 0.14;
      panel(x + 0.25, x + 1.15, y + 0.3, 20, 38, U.rgba(T.glow, al));
      if (working) for (let i = 0; i < 4; i++) {
        const z = 22 + ((W.t * 10 + i * 4) % 15);
        panel(x + 0.32, x + 0.6 + 0.4 * ((i * 37) % 10) / 10, y + 0.301, z, z + 1, U.rgba(i % 2 ? T.glow2 : "#ffffff", 0.8));
      }
    }
  }
  function drawChair(T, d) {
    const x = d.x, y = d.y;
    if (T.id === "medieval") box(x + 0.35, y - 0.75, 0.4, 0.35, 7, "#5a3a1e");
    else if (T.id === "regular") {
      box(x + 0.3, y - 0.8, 0.5, 0.45, 8, "#30343c");
      box(x + 0.3, y - 0.86, 0.5, 0.08, 12, "#30343c", 8);
    } else {
      box(x + 0.3, y - 0.8, 0.5, 0.45, 6, "#2a3346");
      dot(x + 0.55, y - 0.57, 0, 6, U.rgba(T.glow2, 0.25));
    }
  }

  function drawManagerArea(T, part) {
    if (part === "chair") {
      if (T.id === "medieval") {
        box(2.05, 1.05, 0.7, 0.45, 9, "#7a1f2b");
        box(2.05, 1.0, 0.7, 0.1, 34, "#8a6a2a", 0);
        dot(2.4, 1.0, 36, 3, T.accent);
      } else if (T.id === "regular") {
        box(2.05, 1.05, 0.7, 0.45, 9, "#222831");
        box(2.05, 1.0, 0.7, 0.1, 26, "#222831", 0);
      } else {
        box(2.05, 1.05, 0.7, 0.45, 8, "#1f2a44");
        box(2.05, 1.0, 0.7, 0.1, 28, "#1f2a44", 0);
        dot(2.4, 1.0, 28, 2.5, T.glow, 8);
      }
      return;
    }
    if (T.id === "medieval") {
      box(1.3, 2.0, 2.2, 0.9, 16, "#6e4420");
      box(1.5, 2.15, 0.9, 0.55, 1, "#d9c79a", 16);
      flame(3.2, 2.2, 26, T);
      box(3.15, 2.15, 0.1, 0.1, 9, "#f4ecd8", 16);
      dot(2.9, 2.6, 18, 3, "#c0182b");
    } else if (T.id === "regular") {
      box(1.3, 2.0, 2.2, 0.9, 15, "#7a5233");
      box(1.6, 2.2, 0.7, 0.45, 1.5, "#2a2f37", 15);
      panel(1.6, 2.3, 2.2, 16, 23, "#5ec8ff");
      box(2.7, 2.6, 0.6, 0.15, 3, "#d4a72c", 15);
    } else {
      box(1.3, 2.0, 2.2, 0.9, 12, "#cfd8e3");
      panel(1.5, 3.3, 2.3, 22, 42, U.rgba(T.glow, 0.2 + 0.08 * Math.sin(W.t * 2)));
      dot(2.4, 2.3, 32, 5, U.rgba(T.glow2, 0.8), 10);
    }
  }

  function drawMeetingTable(T) {
    const busy = W.meeting;
    if (T.id === "medieval") {
      box(6.2, 1.6, 2.6, 1.2, 14, "#6e4420");
      box(7.3, 2.0, 0.4, 0.4, 3, "#8a6a2a", 14);
      for (const [dx, dy] of [[7.4, 2.1], [7.6, 2.1], [7.5, 2.3]]) flame(dx, dy, 22, T, 1.8 + busy);
      box(6.5, 1.8, 0.7, 0.5, 0.8, "#d9c79a", 14);
    } else if (T.id === "regular") {
      box(6.2, 1.6, 2.6, 1.2, 13, "#d9dee5");
      box(6.6, 1.9, 0.45, 0.3, 1, "#ffffff", 13);
      box(7.9, 2.2, 0.5, 0.35, 1.5, "#2a2f37", 13);
      if (busy > 0.1) dot(7.5, 2.2, 24, 4 + busy * 2, U.rgba("#ffcc4d", 0.5 * busy), 10);
    } else {
      box(6.2, 1.6, 2.6, 1.2, 10, "#1f2a44");
      ctx.strokeStyle = T.glow; ctx.shadowColor = T.glow; ctx.shadowBlur = 8; ctx.lineWidth = 1.5;
      quad([P(6.2, 1.6, 10), P(8.8, 1.6, 10), P(8.8, 2.8, 10), P(6.2, 2.8, 10)], null, T.glow);
      ctx.shadowBlur = 0;
      // hologram globe
      const [gx, gy] = P(7.5, 2.2, 34);
      const r = 10 + busy * 6;
      ctx.strokeStyle = U.rgba(T.glow, 0.4 + busy * 0.5);
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(gx, gy, r, 0, Math.PI * 2); ctx.stroke();
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.ellipse(gx, gy, Math.abs(Math.cos(W.t + i)) * r, r, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }

  function drawLounge(T, part) {
    if (part === "coffee") {
      if (T.id === "medieval") {
        box(12.6, 0.3, 0.8, 0.6, 18, "#7a4a22");
        quad([P(12.6, 0.9, 5), P(13.4, 0.9, 5), P(13.4, 0.9, 7), P(12.6, 0.9, 7)], "#3d3d3d");
        quad([P(12.6, 0.9, 13), P(13.4, 0.9, 13), P(13.4, 0.9, 15), P(12.6, 0.9, 15)], "#3d3d3d");
        box(12.95, 0.9, 0.1, 0.1, 3, "#8a8a8a", 8);
      } else if (T.id === "regular") {
        box(12.6, 0.3, 0.8, 0.6, 24, "#3a3f47");
        panel(12.75, 13.25, 0.9, 14, 20, "#20242a");
        dot(13.2, 0.9, 21, 1.6, "#ff4d4d", 6);
        box(12.9, 0.75, 0.15, 0.15, 3, "#ffffff", 8);
      } else {
        box(12.6, 0.3, 0.8, 0.6, 32, "#1f2a44");
        panel(12.72, 13.28, 0.9, 16, 28, U.rgba(T.glow2, 0.6 + 0.2 * Math.sin(W.t * 3)));
      }
      return;
    }
    // sofa / bench + small table
    if (T.id === "medieval") {
      box(10.6, 3.5, 2.0, 0.6, 8, "#5a3a1e");
      box(11.2, 2.1, 0.8, 0.6, 10, "#6e4420");
      box(11.4, 2.25, 0.15, 0.15, 4, "#c0c0c0", 10);
    } else if (T.id === "regular") {
      box(10.6, 3.4, 2.0, 0.2, 18, "#4a6fa5");
      box(10.6, 3.6, 2.0, 0.6, 8, "#5b7db1");
      box(11.2, 2.1, 0.8, 0.6, 9, "#c9a77c");
    } else {
      box(10.6, 3.4, 2.0, 0.2, 16, "#2a2050");
      box(10.6, 3.6, 2.0, 0.6, 7, "#33286a");
      ctx.strokeStyle = T.glow2; ctx.shadowColor = T.glow2; ctx.shadowBlur = 8;
      const a = P(10.6, 4.2, 7), b = P(12.6, 4.2, 7);
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
      ctx.shadowBlur = 0;
      box(11.2, 2.1, 0.8, 0.6, 8, "#cfd8e3");
    }
  }

  const STATUE_LOOKS = {
    medieval: { bodyType: "human", outfit: "armor", headwear: "helmet", accessory: "sword", hair: "bald", primaryColor: "#8a8f98", secondaryColor: "#b0b0b0", skinColor: "#9aa0a8", hairColor: "#555555", glowColor: "#ffb347" },
    futuristic: { bodyType: "human", outfit: "jumpsuit", headwear: "visor", accessory: "none", hair: "short", primaryColor: "#00e5ff", secondaryColor: "#ff3df2", skinColor: "#7ff6ff", hairColor: "#00e5ff", glowColor: "#00e5ff" },
  };

  function drawDecor(T, item) {
    const { prop, x, y } = item;
    const k = U.clamp((W.t - item.born) / 0.6, 0, 1);
    ctx.save();
    ctx.globalAlpha *= k;
    ctx.translate(0, (1 - k) * -18);
    const m = T.id;
    switch (prop) {
      case "plant": {
        box(x + 0.1, y + 0.1, 0.4, 0.4, 9, m === "medieval" ? "#a0522d" : m === "regular" ? "#f0f0f0" : "#1f2a44");
        const leaf = m === "futuristic" ? T.glow2 : m === "medieval" ? "#5f7f3a" : "#3f9a4a";
        for (const [dx, dz, r] of [[0.3, 18, 7], [0.18, 14, 5.5], [0.45, 14, 5.5], [0.3, 24, 5]]) dot(x + dx, y + 0.3, dz, r, leaf, m === "futuristic" ? 8 : 0);
        break;
      }
      case "lamp":
        if (m === "medieval") {
          box(x + 0.25, y + 0.25, 0.1, 0.1, 30, "#8a6a2a");
          box(x + 0.1, y + 0.25, 0.4, 0.08, 2, "#8a6a2a", 28);
          for (const dx of [0.12, 0.3, 0.48]) flame(x + dx, y + 0.3, 34, T, 2);
        } else if (m === "regular") {
          box(x + 0.27, y + 0.27, 0.06, 0.06, 34, "#59616d");
          dot(x + 0.3, y + 0.3, 38, 8, "#fff6d6", 12);
        } else {
          ctx.shadowColor = T.glow; ctx.shadowBlur = 16;
          box(x + 0.2, y + 0.2, 0.2, 0.2, 44, U.rgba(T.glow, 0.7));
          ctx.shadowBlur = 0;
        }
        break;
      case "bookshelf": {
        const c = m === "futuristic" ? "#1a2236" : m === "medieval" ? "#5a3a1e" : "#b98a55";
        box(x, y, 0.6, 0.35, 44, c);
        const books = m === "futuristic" ? [T.glow, T.glow2, "#7cff6b"] : ["#7a1f2b", "#2d4a7a", "#3f6b3a", "#d4a72c"];
        for (let s = 0; s < 3; s++) for (let b = 0; b < 5; b++) {
          const on = m !== "futuristic" || Math.sin(W.t * 3 + b + s * 2) > 0;
          if (on) panel(x + 0.05 + b * 0.1, x + 0.12 + b * 0.1, y + 0.351, 6 + s * 13, 15 + s * 13, books[(b + s) % books.length]);
        }
        break;
      }
      case "statue":
        box(x + 0.05, y + 0.05, 0.5, 0.5, 8, m === "futuristic" ? "#1f2a44" : "#8a8f98");
        if (m === "regular") {
          dot(x + 0.3, y + 0.3, 20, 6, "#d4a72c");
          dot(x + 0.3, y + 0.3, 30, 4.5, "#e8c547");
        } else {
          const [sx, sy] = P(x + 0.3, y + 0.3, 8);
          ctx.globalAlpha *= m === "futuristic" ? 0.55 + 0.15 * Math.sin(W.t * 5) : 1;
          OS.drawCharacter(ctx, { appearance: STATUE_LOOKS[m] }, { x: sx, y: sy, t: 0, facing: 1 });
        }
        break;
      case "cabinet": {
        const c = m === "medieval" ? "#6e4420" : m === "regular" ? "#9aa3ad" : "#2a3346";
        box(x, y, 0.6, 0.45, m === "medieval" ? 12 : 24, c);
        if (m === "medieval") box(x, y, 0.6, 0.45, 2, "#8a6a2a", 12);
        else for (let i = 0; i < 3; i++) panel(x + 0.2, x + 0.4, y + 0.451, 5 + i * 7, 6 + i * 7, m === "futuristic" ? T.glow : "#333");
        break;
      }
      case "fountain":
        if (m === "medieval") {
          box(x, y, 0.6, 0.6, 10, "#7a7570");
          quad([P(x + 0.08, y + 0.08, 10), P(x + 0.52, y + 0.08, 10), P(x + 0.52, y + 0.52, 10), P(x + 0.08, y + 0.52, 10)], "#3e6e9e");
        } else if (m === "regular") {
          box(x + 0.1, y + 0.1, 0.4, 0.4, 20, "#e8ebef");
          dot(x + 0.3, y + 0.3, 27, 6, "rgba(120,190,255,0.85)");
        } else {
          box(x, y, 0.6, 0.6, 6, "#1f2a44");
          for (let i = 0; i < 6; i++) {
            const h = ((W.t * 25 + i * 7) % 36);
            dot(x + 0.3 + Math.sin(i) * 0.08, y + 0.3, 6 + h, 2, U.rgba(T.glow, 1 - h / 36), 6);
          }
        }
        break;
      case "server":
        if (m === "medieval") {
          box(x + 0.15, y + 0.15, 0.3, 0.3, 14, "#5a3a1e");
          dot(x + 0.3, y + 0.3, 21, 6, U.rgba("#b06cff", 0.75 + 0.2 * Math.sin(W.t * 2)), 14);
        } else if (m === "regular") {
          box(x, y, 0.6, 0.45, 14, "#d6d9de");
          box(x + 0.1, y + 0.05, 0.4, 0.2, 2, "#ffffff", 14);
        } else {
          box(x, y, 0.6, 0.45, 42, "#121a2b");
          for (let i = 0; i < 8; i++) if (Math.sin(W.t * 7 + i * 1.7) > 0) dot(x + 0.15 + (i % 3) * 0.15, y + 0.45, 8 + i * 4, 1.2, i % 2 ? T.glow : "#7cff6b", 4);
        }
        break;
      case "trophy":
        box(x + 0.1, y + 0.1, 0.4, 0.4, 12, m === "futuristic" ? "#1f2a44" : "#5a3a1e");
        if (m === "futuristic") {
          const z = 24 + Math.sin(W.t * 2) * 3;
          const [sx, sy] = P(x + 0.3, y + 0.3, z);
          ctx.shadowColor = T.glow2; ctx.shadowBlur = 12; ctx.fillStyle = U.rgba(T.glow2, 0.85);
          ctx.beginPath(); ctx.moveTo(sx, sy - 9); ctx.lineTo(sx + 5, sy); ctx.lineTo(sx, sy + 9); ctx.lineTo(sx - 5, sy); ctx.closePath(); ctx.fill();
          ctx.shadowBlur = 0;
        } else {
          dot(x + 0.3, y + 0.3, 20, 5, "#e8c547", 6);
          box(x + 0.27, y + 0.27, 0.06, 0.06, 4, "#e8c547", 12);
        }
        break;
    }
    ctx.restore();
  }

  // ---------------- bubbles, names, effects ----------------
  function wrap(text, maxW) {
    const words = text.split(/\s+/);
    const lines = [];
    let line = "";
    for (const w of words) {
      const test = line ? line + " " + w : w;
      if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = w; } else line = test;
    }
    if (line) lines.push(line);
    if (lines.length > 3) { lines.length = 3; lines[2] = lines[2].replace(/\s*\S*$/, "") + "…"; }
    return lines;
  }
  function drawBubble(T, sx, sy, text, alpha) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = "10px system-ui, sans-serif";
    const lines = wrap(text, 130);
    const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 14;
    const h = lines.length * 12 + 9;
    const x = sx - w / 2, y = sy - h - 8;
    const bg = T.id === "medieval" ? "#f3e6c8" : T.id === "futuristic" ? "rgba(6,14,30,0.92)" : "#ffffff";
    const border = T.id === "medieval" ? "#8a6a2a" : T.id === "futuristic" ? T.glow : "#c3cad3";
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(x, y, w, h, 6) : ctx.rect(x, y, w, h);
    ctx.moveTo(sx - 5, y + h); ctx.lineTo(sx, y + h + 7); ctx.lineTo(sx + 5, y + h);
    ctx.fillStyle = bg; ctx.fill();
    ctx.strokeStyle = border; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = T.id === "futuristic" ? "#d7f9ff" : "#222";
    ctx.textAlign = "left";
    lines.forEach((l, i) => ctx.fillText(l, x + 7, y + 14 + i * 12));
    ctx.restore();
  }
  function drawName(T, sx, sy, name, alpha) {
    ctx.save();
    ctx.globalAlpha = alpha * 0.9;
    ctx.font = "bold 9px system-ui, sans-serif";
    const w = ctx.measureText(name).width + 8;
    ctx.fillStyle = T.id === "regular" ? "rgba(255,255,255,0.85)" : "rgba(0,0,0,0.55)";
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(sx - w / 2, sy + 4, w, 12, 6) : ctx.rect(sx - w / 2, sy + 4, w, 12);
    ctx.fill();
    ctx.fillStyle = T.id === "regular" ? "#1f2833" : T.text;
    ctx.textAlign = "center";
    ctx.fillText(name, sx, sy + 13);
    ctx.restore();
  }

  function drawEffect(T, e) {
    const k = (W.t - e.t0) / e.dur;
    const [sx, sy] = P(e.x, e.y);
    ctx.save();
    if (e.type === "arrive" || e.type === "leave") {
      const fade = e.type === "arrive" ? 1 - k : k < 0.5 ? k * 2 : (1 - k) * 2;
      ctx.globalAlpha = U.clamp(fade + 0.2, 0, 1);
      if (T.id === "medieval") {
        ctx.strokeStyle = T.accent; ctx.lineWidth = 2; ctx.setLineDash([4, 5]); ctx.lineDashOffset = -W.t * 30;
        ctx.shadowColor = T.glow2; ctx.shadowBlur = 12;
        ctx.beginPath(); ctx.ellipse(sx, sy, 26, 13, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.ellipse(sx, sy, 18, 9, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
        for (let i = 0; i < 10; i++) {
          const a = i * 0.63 + W.t * 2, rise = ((k * 60 + i * 9) % 60);
          ctx.fillStyle = i % 2 ? T.glow2 : T.accent;
          ctx.beginPath(); ctx.arc(sx + Math.cos(a) * 18, sy - rise, 2, 0, Math.PI * 2); ctx.fill();
        }
      } else if (T.id === "futuristic") {
        const g = ctx.createLinearGradient(0, sy - 140, 0, sy);
        g.addColorStop(0, U.rgba(T.glow, 0)); g.addColorStop(1, U.rgba(T.glow, 0.7));
        ctx.fillStyle = g;
        const w = 30 * (1 - k * 0.6);
        ctx.fillRect(sx - w / 2, sy - 140, w, 140);
        ctx.strokeStyle = T.glow; ctx.shadowColor = T.glow; ctx.shadowBlur = 14; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(sx, sy, 16 + k * 20, 8 + k * 10, 0, 0, Math.PI * 2); ctx.stroke();
      } else {
        ctx.strokeStyle = T.accent; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(sx, sy, 10 + k * 34, 5 + k * 17, 0, 0, Math.PI * 2); ctx.stroke();
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          ctx.fillStyle = ["#3b82f6", "#ffcc4d", "#e05252", "#3f9a4a"][i % 4];
          ctx.fillRect(sx + Math.cos(a) * k * 34, sy - 30 + Math.sin(a) * k * 20 - k * 10, 3, 3);
        }
      }
    } else if (e.type === "poof") {
      ctx.globalAlpha = 1 - k;
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        ctx.fillStyle = i % 2 ? T.glow : T.accent;
        ctx.beginPath(); ctx.arc(sx + Math.cos(a) * k * 26, sy - 22 + Math.sin(a) * k * 18, 2.4 * (1 - k) + 0.6, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();
  }

  // ---------------- main render ----------------
  function scene(themeId, cw, ch, dpr) {
    const T = OS.THEMES[themeId];
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawBackground(T, cw, ch);
    const c = W.cam;
    ctx.setTransform(dpr * c.s, 0, 0, dpr * c.s, dpr * c.x, dpr * c.y);
    drawFloor(T);
    drawWalls(T);

    const items = [];
    const add = (d, fn) => items.push({ d, fn });
    for (const d of W.desks) {
      const k = U.clamp((W.t - d.born) / 0.6, 0, 1);
      const agent = OS.findAgent(d.agentId);
      const working = agent && agent.status === "working";
      const wrapFn = (fn) => () => {
        ctx.save(); ctx.globalAlpha *= k; ctx.translate(0, (1 - k) * -24); fn(); ctx.restore();
      };
      add(d.x + 0.55 + d.y - 0.58, wrapFn(() => drawChair(T, d)));
      add(d.x + 0.7 + d.y + 0.35, wrapFn(() => drawDesk(T, d, working)));
    }
    add(2.4 + 1.27, () => drawManagerArea(T, "chair"));
    add(2.4 + 2.45, () => drawManagerArea(T, "desk"));
    add(7.5 + 2.2, () => drawMeetingTable(T));
    add(13.0 + 0.6, () => drawLounge(T, "coffee"));
    add(11.6 + 3.6, () => drawLounge(T, "sofa"));
    const decor = (W.decorByTheme[themeId] || { items: [] }).items;
    for (const it of decor) add(it.x + it.y + 0.6, () => drawDecor(T, it));

    const labels = [];
    for (const a of W.actors.values()) {
      const agent = OS.findAgent(a.id);
      if (!agent) continue;
      const look = OS.lookOf(agent, themeId);
      const [sx, sy] = P(a.x, a.y);
      add(a.x + a.y, () => {
        OS.drawCharacter(ctx, look, {
          x: sx, y: sy, t: W.t + (U.hash(a.id) % 100) / 10,
          walking: a.path.length > 0, facing: a.facing, alpha: a.alpha,
          working: agent.status === "working",
          highlight: W.hoverId === a.id || W.selectedId === a.id,
        });
      });
      labels.push({ a, agent, sx, sy });
    }
    items.sort((p, q) => p.d - q.d);
    for (const it of items) it.fn();

    for (const { a, agent, sx, sy } of labels) {
      drawName(T, sx, sy, agent.name, a.alpha);
      if (a.bubble && W.t < a.bubbleUntil) {
        const left = a.bubbleUntil - W.t;
        const top = OS.lookOf(agent, themeId).appearance.bodyType === "drone" ? 46 : 52;
        drawBubble(T, sx, sy - top, a.bubble, Math.min(1, left * 2) * a.alpha);
      }
    }
    for (const e of W.effects) drawEffect(T, e);

    // lighting overlay (screen space)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const lighting = (OS.state.themeData[themeId] || {}).lighting || T.lighting;
    const tint = { warm: "rgba(255,140,40,0.09)", dim: "rgba(10,10,40,0.26)", neon: "rgba(90,0,170,0.10)", bright: null }[lighting];
    if (tint) { ctx.fillStyle = tint; ctx.fillRect(0, 0, cw, ch); }
    const vg = ctx.createRadialGradient(cw / 2, ch / 2, Math.min(cw, ch) * 0.35, cw / 2, ch / 2, Math.max(cw, ch) * 0.75);
    vg.addColorStop(0, "rgba(0,0,0,0)");
    vg.addColorStop(1, `rgba(0,0,0,${lighting === "bright" ? 0.12 : 0.45})`);
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, cw, ch);
  }

  W.render = function (canvasCtx, cw, ch, dpr) {
    ctx = canvasCtx;
    // camera fits the whole office
    const minX = -W.rowsAnim * (TW / 2) - 20, maxX = W.cols * (TW / 2) + 20;
    const minY = -WALL - 40, maxY = ((W.cols + W.rowsAnim) * TH) / 2 + 24;
    const s = Math.min(1.7, Math.min(cw / (maxX - minX), ch / (maxY - minY)));
    const tx = cw / 2 - ((minX + maxX) / 2) * s, ty = ch / 2 - ((minY + maxY) / 2) * s;
    const c = W.cam;
    if (!c.ready) Object.assign(c, { s, x: tx, y: ty, ready: true });
    else { c.s += (s - c.s) * 0.08; c.x += (tx - c.x) * 0.08; c.y += (ty - c.y) * 0.08; }

    if (W.fromTheme) {
      const k = U.ease(U.clamp((W.t - W.transStart) / W.transDur, 0, 1));
      scene(W.fromTheme, cw, ch, dpr);
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.beginPath();
      const R = Math.hypot(cw, ch) * 0.6 * k;
      ctx.arc(cw / 2, ch / 2, R, 0, Math.PI * 2);
      ctx.clip();
      scene(W.theme, cw, ch, dpr);
      ctx.restore();
      // glowing ring at the wipe edge
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.strokeStyle = U.rgba(OS.THEMES[W.theme].glow, 0.8 * (1 - k));
      ctx.lineWidth = 6;
      ctx.beginPath(); ctx.arc(cw / 2, ch / 2, Math.hypot(cw, ch) * 0.6 * k, 0, Math.PI * 2); ctx.stroke();
    } else scene(W.theme, cw, ch, dpr);

    // confetti
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const p of W.particles) {
      ctx.save();
      ctx.translate(p.x * cw, p.y * ch);
      ctx.rotate(p.r);
      ctx.globalAlpha = Math.min(1, p.life);
      ctx.fillStyle = p.c;
      ctx.fillRect(-4, -2, 8, 4);
      ctx.restore();
    }
  };

  // canvas pixel (css px) → actor id under the cursor
  W.pick = function (mx, my) {
    const c = W.cam;
    const wx = (mx - c.x) / c.s, wy = (my - c.y) / c.s;
    let best = null, bestD = -Infinity;
    for (const a of W.actors.values()) {
      const [sx, sy] = P(a.x, a.y);
      if (Math.abs(wx - sx) < 13 && wy > sy - 52 && wy < sy + 16 && a.x + a.y > bestD) {
        best = a.id; bestD = a.x + a.y;
      }
    }
    return best;
  };
})();
