// Procedural character sprites. Every character is drawn from an "appearance"
// object, which the Environment AI writes (or defaultLook() makes up).
(function () {
  const U = OS.util;

  OS.APPEARANCE_ENUMS = {
    bodyType: ["human", "robot", "drone"],
    outfit: ["robe", "tunic", "armor", "suit", "casual", "hoodie", "jumpsuit"],
    headwear: ["none", "hood", "wizard_hat", "crown", "helmet", "beret", "cap", "headset", "visor", "antenna"],
    hair: ["short", "long", "bun", "spiky", "bald"],
    accessory: ["none", "glasses", "staff", "scroll", "sword", "clipboard", "laptop", "coffee", "tablet", "quill", "book"],
  };

  const SKINS = ["#f1c7a5", "#e0ac84", "#c68642", "#8d5524", "#ffdbb5", "#a8724f"];
  const HAIRS = ["#2b1d14", "#5a3a1e", "#c9a15b", "#1a1a1a", "#8a3b1f", "#d9d9d9", "#3b2a4a"];
  const PAL = {
    medieval: { p: ["#7a1f2b", "#2d4a7a", "#3f6b3a", "#6b4f2a", "#5a2d6b", "#8a6a2a"], s: ["#d4a72c", "#c9a66b", "#e8e0c8", "#b0b0b0"], g: "#ffb347" },
    regular: { p: ["#3b5b8a", "#4a7a5c", "#8a4a4a", "#5d5d6e", "#2f6f8f", "#7a5a8a"], s: ["#f2f2f2", "#e0c080", "#c03030", "#304050"], g: "#5ec8ff" },
    futuristic: { p: ["#e6edf5", "#1f2a44", "#2a2a3a", "#cfd8e3", "#3a2050"], s: ["#00e5ff", "#ff3df2", "#7cff6b", "#ffb000"], g: "#00e5ff" },
  };

  // Role → default look per theme. [title, bodyType, outfit, headwear, accessory]
  const ROLE_LOOKS = {
    medieval: {
      Manager: ["Lord Steward", "human", "robe", "crown", "scroll"],
      Researcher: ["Librarian-Monk", "human", "robe", "hood", "book"],
      Writer: ["Royal Scribe", "human", "tunic", "none", "quill"],
      Coder: ["Rune Wizard", "human", "robe", "wizard_hat", "staff"],
      Designer: ["Court Painter", "human", "tunic", "beret", "quill"],
      Critic: ["Knight Inspector", "human", "armor", "helmet", "sword"],
      Analyst: ["Royal Astrologer", "human", "robe", "wizard_hat", "book"],
      Marketer: ["Town Crier", "human", "tunic", "cap", "scroll"],
      Planner: ["Castellan", "human", "armor", "none", "scroll"],
      _: ["Squire", "human", "tunic", "none", "none"],
    },
    regular: {
      Manager: ["Office Manager", "human", "suit", "none", "clipboard"],
      Researcher: ["Research Lead", "human", "casual", "none", "book"],
      Writer: ["Copywriter", "human", "casual", "none", "laptop"],
      Coder: ["Software Engineer", "human", "hoodie", "headset", "laptop"],
      Designer: ["UI Designer", "human", "casual", "beret", "tablet"],
      Critic: ["Quality Reviewer", "human", "suit", "none", "clipboard"],
      Analyst: ["Data Analyst", "human", "suit", "none", "tablet"],
      Marketer: ["Marketing Lead", "human", "suit", "none", "coffee"],
      Planner: ["Project Planner", "human", "casual", "none", "clipboard"],
      _: ["Associate", "human", "casual", "none", "coffee"],
    },
    futuristic: {
      Manager: ["Fleet Commander", "human", "jumpsuit", "visor", "tablet"],
      Researcher: ["Scanner Drone", "drone", "jumpsuit", "none", "none"],
      Writer: ["Synth Scribe", "robot", "jumpsuit", "antenna", "tablet"],
      Coder: ["Netrunner", "human", "jumpsuit", "visor", "tablet"],
      Designer: ["Holo Artist", "human", "jumpsuit", "antenna", "tablet"],
      Critic: ["Audit Bot", "robot", "armor", "none", "none"],
      Analyst: ["Data Orb", "drone", "jumpsuit", "none", "none"],
      Marketer: ["Signal Broker", "human", "jumpsuit", "headset", "tablet"],
      Planner: ["Nav Officer", "human", "jumpsuit", "headset", "tablet"],
      _: ["Service Android", "robot", "jumpsuit", "none", "none"],
    },
  };

  OS.defaultLook = function (agent, themeId) {
    const table = ROLE_LOOKS[themeId] || ROLE_LOOKS.regular;
    const row = table[agent.role] || table._;
    const rand = U.rng(U.hash(agent.id + agent.name + themeId));
    const pal = PAL[themeId] || PAL.regular;
    const isWoman = rand() < 0.5;
    return {
      title: row[0] === table._[0] && agent.role ? `${agent.role}` : row[0],
      appearance: {
        bodyType: row[1],
        outfit: row[2],
        headwear: row[3],
        accessory: row[4],
        hair: U.pick(rand, isWoman ? ["long", "bun", "short"] : ["short", "spiky", "bald", "short"]),
        primaryColor: U.pick(rand, pal.p),
        secondaryColor: U.pick(rand, pal.s),
        skinColor: U.pick(rand, SKINS),
        hairColor: U.pick(rand, HAIRS),
        glowColor: pal.g,
      },
    };
  };

  // Make sure an AI-written appearance only contains values we can draw.
  OS.sanitizeAppearance = function (a, fallback) {
    const out = { ...fallback };
    if (!a || typeof a !== "object") return out;
    for (const [k, vals] of Object.entries(OS.APPEARANCE_ENUMS)) if (vals.includes(a[k])) out[k] = a[k];
    for (const k of ["primaryColor", "secondaryColor", "skinColor", "hairColor", "glowColor"]) if (U.isHex(a[k])) out[k] = a[k];
    return out;
  };

  // ---------- drawing helpers ----------
  function rr(ctx, x, y, w, h, r, fill) {
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h);
    ctx.fillStyle = fill;
    ctx.fill();
  }
  function rect(ctx, x, y, w, h, fill) {
    ctx.fillStyle = fill;
    ctx.fillRect(x, y, w, h);
  }
  function circle(ctx, x, y, r, fill) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
  }
  function poly(ctx, pts, fill) {
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }
  function glow(ctx, color, blur) {
    ctx.shadowColor = color;
    ctx.shadowBlur = blur;
  }
  function noGlow(ctx) {
    ctx.shadowBlur = 0;
  }

  function drawAccessory(ctx, kind, a, t, working) {
    const x = 10, y = -17;
    switch (kind) {
      case "staff":
        rect(ctx, x, -40, 2, 40, "#6e4420");
        glow(ctx, a.glowColor, 10);
        circle(ctx, x + 1, -42, 3.5 + Math.sin(t * 4) * 0.6, a.glowColor);
        noGlow(ctx);
        break;
      case "sword":
        rect(ctx, x, -34, 2, 20, "#d9dde3");
        rect(ctx, x - 3, -15, 8, 2, "#8a6a2a");
        rect(ctx, x, -13, 2, 4, "#5a3a1e");
        break;
      case "scroll":
        rect(ctx, x - 2, y - 4, 7, 9, "#efe2bf");
        rect(ctx, x - 3, y - 5, 9, 2, "#c9a66b");
        rect(ctx, x - 3, y + 4, 9, 2, "#c9a66b");
        break;
      case "book":
        rect(ctx, x - 2, y - 4, 7, 9, a.secondaryColor);
        rect(ctx, x - 1, y - 3, 1, 7, U.shade(a.secondaryColor, -0.4));
        break;
      case "quill":
        poly(ctx, [[x, y + 3], [x + 6, y - 11], [x + 3, y - 12], [x - 1, y + 1]], "#f4f1e8");
        break;
      case "clipboard":
        rect(ctx, x - 2, y - 5, 8, 10, "#a0764a");
        rect(ctx, x - 1, y - 3, 6, 7, "#ffffff");
        rect(ctx, x + 1, y - 6, 2, 2, "#555");
        break;
      case "laptop":
        rect(ctx, x - 4, y - 1, 11, 2, "#3a3f47");
        rect(ctx, x - 3, y - 8, 9, 7, "#2a2f37");
        rect(ctx, x - 2, y - 7, 7, 5, working ? "#5ec8ff" : "#40607a");
        break;
      case "coffee":
        rect(ctx, x - 1, y - 4, 5, 6, "#ffffff");
        rect(ctx, x - 1, y - 4, 5, 1, "#6b3e1e");
        break;
      case "tablet":
        glow(ctx, a.glowColor, 6);
        rect(ctx, x - 2, y - 6, 7, 10, U.rgba(a.glowColor, 0.85));
        noGlow(ctx);
        break;
    }
  }

  function drawHeadwear(ctx, kind, a, hy, t) {
    const S = a.secondaryColor, P = a.primaryColor;
    switch (kind) {
      case "hood":
        poly(ctx, [[-9, hy + 6], [-8, hy - 5], [0, hy - 11], [8, hy - 5], [9, hy + 6], [5, hy + 2], [5, hy - 3], [-5, hy - 3], [-5, hy + 2]], U.shade(P, -0.15));
        break;
      case "wizard_hat":
        poly(ctx, [[-10, hy - 4], [10, hy - 4], [3, hy - 8]], U.shade(P, -0.2));
        poly(ctx, [[-6, hy - 5], [6, hy - 5], [2, hy - 24], [-1, hy - 22]], U.shade(P, -0.2));
        circle(ctx, 0, hy - 13, 1.6, S);
        break;
      case "crown":
        poly(ctx, [[-6, hy - 5], [6, hy - 5], [6, hy - 12], [3, hy - 8], [0, hy - 13], [-3, hy - 8], [-6, hy - 12]], "#e8c547");
        circle(ctx, 0, hy - 8, 1.3, "#c0182b");
        break;
      case "helmet":
        if (a.bodyType === "robot" || a.outfit === "jumpsuit") {
          ctx.globalAlpha *= 0.45;
          circle(ctx, 0, hy, 10, a.glowColor);
          ctx.globalAlpha /= 0.45;
        } else {
          ctx.beginPath();
          ctx.arc(0, hy, 8.5, Math.PI, 0);
          ctx.lineTo(8.5, hy + 5);
          ctx.lineTo(-8.5, hy + 5);
          ctx.closePath();
          ctx.fillStyle = "#a8adb5";
          ctx.fill();
          rect(ctx, -6, hy - 1, 12, 2, "#2a2a2a");
          rect(ctx, -1, hy - 9, 2, 4, "#c0182b");
        }
        break;
      case "beret":
        ctx.beginPath();
        ctx.ellipse(-1, hy - 6, 9, 4, -0.2, 0, Math.PI * 2);
        ctx.fillStyle = S === "#f2f2f2" ? "#c03030" : S;
        ctx.fill();
        break;
      case "cap":
        ctx.beginPath();
        ctx.arc(0, hy - 3, 7.5, Math.PI, 0);
        ctx.fillStyle = S;
        ctx.fill();
        rect(ctx, 0, hy - 4, 11, 2, U.shade(S, -0.3));
        break;
      case "headset":
        ctx.strokeStyle = "#222";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(0, hy, 8.5, Math.PI * 1.05, Math.PI * 1.95);
        ctx.stroke();
        rect(ctx, -10, hy - 2, 3, 6, "#222");
        rect(ctx, 7, hy - 2, 3, 6, "#222");
        ctx.beginPath();
        ctx.moveTo(-8, hy + 4);
        ctx.quadraticCurveTo(-6, hy + 8, -2, hy + 7);
        ctx.stroke();
        break;
      case "visor":
        glow(ctx, a.glowColor, 8);
        rect(ctx, -7, hy - 2, 14, 4, a.glowColor);
        noGlow(ctx);
        break;
      case "antenna":
        rect(ctx, -0.6, hy - 14, 1.2, 8, "#9aa5b1");
        glow(ctx, a.glowColor, 8);
        circle(ctx, 0, hy - 15, 2 + Math.sin(t * 5) * 0.5, a.glowColor);
        noGlow(ctx);
        break;
    }
  }

  function drawHair(ctx, a, hy) {
    const c = a.hairColor;
    switch (a.hair) {
      case "short":
        ctx.beginPath();
        ctx.arc(0, hy - 1, 7.4, Math.PI, 0);
        ctx.fillStyle = c;
        ctx.fill();
        break;
      case "long":
        ctx.beginPath();
        ctx.arc(0, hy - 1, 7.6, Math.PI, 0);
        ctx.fillStyle = c;
        ctx.fill();
        rect(ctx, -7.6, hy - 1, 3, 11, c);
        rect(ctx, 4.6, hy - 1, 3, 11, c);
        break;
      case "bun":
        ctx.beginPath();
        ctx.arc(0, hy - 1, 7.4, Math.PI, 0);
        ctx.fillStyle = c;
        ctx.fill();
        circle(ctx, 0, hy - 9, 3.5, c);
        break;
      case "spiky":
        poly(ctx, [[-7, hy - 1], [-6, hy - 9], [-3, hy - 5], [0, hy - 11], [3, hy - 5], [6, hy - 9], [7, hy - 1]], c);
        break;
    }
  }

  function drawDrone(ctx, a, o) {
    const hover = Math.sin(o.t * 3) * 3;
    const y = -28 + hover;
    ctx.globalAlpha *= 0.5;
    rect(ctx, -1, y + 10, 2, 16 - hover, a.glowColor);
    ctx.globalAlpha /= 0.5;
    const g = ctx.createRadialGradient(-3, y - 3, 1, 0, y, 11);
    g.addColorStop(0, U.shade(a.primaryColor, 0.5));
    g.addColorStop(1, U.shade(a.primaryColor, -0.25));
    circle(ctx, 0, y, 10, g);
    rect(ctx, -10, y - 1, 20, 2, a.secondaryColor);
    poly(ctx, [[-10, y], [-16, y - 4], [-15, y + 3]], U.shade(a.primaryColor, -0.3));
    poly(ctx, [[10, y], [16, y - 4], [15, y + 3]], U.shade(a.primaryColor, -0.3));
    glow(ctx, a.glowColor, 10);
    circle(ctx, 2, y + 1, 4, a.glowColor);
    circle(ctx, 2.5, y + 0.5, 1.6, "#ffffff");
    noGlow(ctx);
    rect(ctx, -0.6, y - 16, 1.2, 7, "#9aa5b1");
    circle(ctx, 0, y - 16, 1.6, a.secondaryColor);
    if (o.working) {
      // scanning beam
      ctx.globalAlpha *= 0.25 + 0.15 * Math.sin(o.t * 6);
      poly(ctx, [[2, y + 2], [18, y + 22], [-6, y + 24]], a.glowColor);
    }
  }

  // o: { x, y, t, walking, facing, alpha, working, highlight }
  OS.drawCharacter = function (ctx, look, o) {
    const a = look.appearance;
    ctx.save();
    ctx.translate(o.x, o.y);
    ctx.globalAlpha *= o.alpha ?? 1;

    // shadow + selection ring
    ctx.beginPath();
    ctx.ellipse(0, 0, 10, 4, 0, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(0,0,0,0.28)";
    ctx.fill();
    if (o.highlight) {
      ctx.strokeStyle = a.glowColor || "#ffd54a";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, 0, 14, 6, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (o.facing < 0) ctx.scale(-1, 1);

    if (a.bodyType === "drone") {
      drawDrone(ctx, a, o);
      ctx.restore();
      return;
    }

    const step = o.walking ? Math.sin(o.t * 12) : 0;
    const bob = o.walking ? Math.abs(step) * 1.5 : Math.sin(o.t * 2) * 0.4;
    ctx.translate(0, -bob);
    const robot = a.bodyType === "robot";
    const P = a.primaryColor, S = a.secondaryColor;
    const skin = robot ? "#c4ccd5" : a.skinColor;

    // legs
    const legC = robot ? "#7d8894" : a.outfit === "suit" ? U.shade(P, -0.35) : a.outfit === "armor" ? "#7c828a" : "#3a3f4b";
    if (a.outfit !== "robe") {
      rect(ctx, -5 + step * 2, -14, 4, 13, legC);
      rect(ctx, 1 - step * 2, -14, 4, 13, legC);
      rect(ctx, -6 + step * 2, -2, 5, 2, "#222");
      rect(ctx, 1 - step * 2, -2, 5, 2, "#222");
    } else {
      rect(ctx, -6 + step * 2, -3, 5, 3, "#2a1d12");
      rect(ctx, 1 - step * 2, -3, 5, 3, "#2a1d12");
    }

    // arms (behind torso edge)
    const armC = robot ? "#9aa5b1" : U.shade(P, -0.12);
    rect(ctx, -11, -30 + step * 2, 3.5, 13, armC);
    rect(ctx, 7.5, -30 - step * 2, 3.5, 13, armC);
    circle(ctx, -9.3, -16 + step * 2, 2.2, skin);
    circle(ctx, 9.3, -16 - step * 2, 2.2, skin);

    // torso by outfit
    switch (a.outfit) {
      case "robe":
        poly(ctx, [[-7, -31], [7, -31], [10, -1], [-10, -1]], P);
        rect(ctx, -8, -18, 16, 2, S);
        poly(ctx, [[-3, -31], [3, -31], [0, -26]], U.shade(P, -0.3));
        break;
      case "armor":
        rr(ctx, -8, -31, 16, 18, 4, robot ? U.shade(P, -0.1) : "#a8adb5");
        rect(ctx, -8, -31, 16, 4, robot ? U.shade(P, 0.3) : "#d0d4da");
        rect(ctx, -1, -27, 2, 13, robot ? a.glowColor : P);
        circle(ctx, -8, -29, 3.2, robot ? "#c4ccd5" : "#c5c9cf");
        circle(ctx, 8, -29, 3.2, robot ? "#c4ccd5" : "#c5c9cf");
        break;
      case "suit":
        rr(ctx, -8, -31, 16, 18, 4, P);
        poly(ctx, [[-3.5, -31], [3.5, -31], [0, -23]], "#f2f2f2");
        rect(ctx, -1, -29, 2, 8, S === "#f2f2f2" ? "#c03030" : S);
        break;
      case "hoodie":
        rr(ctx, -8, -31, 16, 18, 5, P);
        rect(ctx, -5, -21, 10, 4, U.shade(P, -0.2));
        rect(ctx, -2, -31, 1, 7, S);
        rect(ctx, 1, -31, 1, 7, S);
        break;
      case "jumpsuit":
        rr(ctx, -8, -31, 16, 18, 4, P);
        rect(ctx, -8, -18, 16, 2, "#20242c");
        glow(ctx, a.glowColor, 6);
        rect(ctx, -1, -31, 2, 12, a.glowColor);
        noGlow(ctx);
        rect(ctx, -8, -31, 3, 4, S);
        rect(ctx, 5, -31, 3, 4, S);
        break;
      default: // casual, tunic
        rr(ctx, -8, -31, 16, 18, 4, P);
        rect(ctx, -8, -24, 16, 3, S);
        if (a.outfit === "tunic") rect(ctx, -8, -16, 16, 2, "#5a3a1e");
    }

    // head
    const hy = -38;
    if (robot) {
      rr(ctx, -7, hy - 7, 14, 13, 4, "#c9d1d9");
      glow(ctx, a.glowColor, 8);
      rect(ctx, -6, hy - 3, 12, 3.5, a.glowColor);
      noGlow(ctx);
      rect(ctx, -2, hy + 6, 4, 2, "#8a96a3");
    } else {
      rect(ctx, -2, hy + 5, 4, 3, U.shade(skin, -0.1));
      circle(ctx, 0, hy, 7, skin);
      if (!["hood", "helmet"].includes(a.headwear)) drawHair(ctx, a, hy);
      if (a.headwear !== "visor") {
        circle(ctx, -2.6, hy + 0.5, 1, "#1d1d1d");
        circle(ctx, 2.6, hy + 0.5, 1, "#1d1d1d");
      }
      rect(ctx, -1.5, hy + 3.6, 3, 0.9, U.shade(skin, -0.35));
      if (a.accessory === "glasses") {
        ctx.strokeStyle = "#1d1d1d";
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.arc(-2.6, hy + 0.5, 2.2, 0, Math.PI * 2);
        ctx.moveTo(4.8, hy + 0.5);
        ctx.arc(2.6, hy + 0.5, 2.2, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    drawHeadwear(ctx, a.headwear, a, hy, o.t);
    drawAccessory(ctx, a.accessory, a, o.t, o.working);
    ctx.restore();
  };
})();
