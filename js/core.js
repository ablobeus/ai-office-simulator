// Core: global namespace, event bus, helpers and shared state.
window.OS = {};

OS.bus = {
  handlers: {},
  on(event, fn) {
    (this.handlers[event] = this.handlers[event] || []).push(fn);
  },
  emit(event, data) {
    (this.handlers[event] || []).forEach((fn) => {
      try { fn(data); } catch (err) { console.error(`[bus:${event}]`, err); }
    });
  },
};

OS.util = {
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  clamp: (v, a, b) => Math.max(a, Math.min(b, v)),
  lerp: (a, b, t) => a + (b - a) * t,
  ease: (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
  uid: () => Math.random().toString(36).slice(2, 9),
  hash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  },
  // Deterministic random generator from a seed.
  rng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  },
  pick: (rand, arr) => arr[Math.floor(rand() * arr.length) % arr.length],
  isHex: (c) => typeof c === "string" && /^#[0-9a-fA-F]{6}$/.test(c),
  hexToRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  },
  // amt in [-1, 1]: negative darkens, positive lightens.
  shade(hex, amt) {
    if (!OS.util.isHex(hex)) return hex;
    const [r, g, b] = OS.util.hexToRgb(hex);
    const f = (c) => Math.round(amt < 0 ? c * (1 + amt) : c + (255 - c) * amt);
    return "#" + [f(r), f(g), f(b)].map((c) => c.toString(16).padStart(2, "0")).join("");
  },
  rgba(hex, a) {
    if (!OS.util.isHex(hex)) return hex;
    const [r, g, b] = OS.util.hexToRgb(hex);
    return `rgba(${r},${g},${b},${a})`;
  },
  esc: (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])),
  capitalize: (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : s),
};

OS.state = {
  theme: "regular",
  manager: null,
  agents: [],          // worker agents
  busy: false,
  settings: { apiKey: "", demo: true, remember: false },
  themeData: {},       // per theme: { officeName, lighting, decorations, designed }
  log: [],
  result: "",
};

OS.allAgents = () => [OS.state.manager, ...OS.state.agents].filter(Boolean);
OS.findAgent = (id) => OS.allAgents().find((a) => a.id === id);

OS.log = (kind, who, text) => {
  const entry = { kind, who, text, time: new Date() };
  OS.state.log.push(entry);
  if (OS.state.log.length > 300) OS.state.log.shift();
  OS.bus.emit("log", entry);
};
