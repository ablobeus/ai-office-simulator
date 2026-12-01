# AI Office Simulator

An isometric office where AI agents live and work together:

- **Manager AI** (Morgan) takes your goal, plans tasks, hires and fires agents, runs a kickoff meeting, reviews the work, asks for revisions and writes the final answer.
- **Environment AI** controls the office: it designs a unique character for every agent based on their role and the current theme, decorates the rooms, picks the lighting and names the office. When agents join, the office grows. When they leave, it shrinks.
- **Worker agents** (Researcher, Writer, Critic, plus anyone the Manager hires) do the real work, walk to their desks, work, and bring their results to the Manager's office.

There are three themes, and you can switch between them at any time, even while the team is working:

| | Medieval | Regular | Futuristic |
|---|---|---|---|
| Office | Stone keep, candles, banners | Modern open office | Neon space station |
| Researcher | Librarian-monk | Research lead | Scanner drone |
| Critic | Knight inspector | Quality reviewer | Audit bot |
| Coder | Rune wizard | Software engineer | Netrunner |

## Screenshots

### 🏰 Medieval: The Quill & Crown Keep
Stone walls, torches and banners. Morgan wears a crown, Ada is a hooded librarian-monk, and Rex is a knight inspector.

![Medieval theme](docs/theme-medieval.png)

### 🏢 Regular: Bright Ideas Co.
A modern open office. Here the team is in a kickoff meeting while Morgan explains the plan.

![Regular theme](docs/theme-regular.png)

### 🚀 Futuristic: NEXUS-7 Station
A neon space station. Ada is a scanner drone, Quill and Rex are androids, and the meeting room has a hologram table.

![Futuristic theme](docs/theme-futuristic.png)

## How to run it

Nothing needs to be installed. Pick one:

**Option A: local server (recommended).** In PowerShell, from this folder:

```powershell
powershell -ExecutionPolicy Bypass -File serve.ps1
```

Then open http://localhost:8765/ in your browser.

**Option B: double-click `index.html`.** This should also work, since the app uses no build step, but only Option A has been tested. If anything fails to load, use Option A.

## Demo mode vs. real AI

- **Demo mode** (the default) uses made-up answers so you can watch the whole flow without an API key.
- **Real AI:** open **Settings** in the side panel, paste a Claude API key from https://console.anthropic.com/ (demo mode turns off automatically), and give the Manager a goal.

The models used are:

| AI | Model |
|---|---|
| Manager | `claude-opus-5-5` |
| Environment | `claude-sonnet-5-5` |
| Workers | `claude-sonnet-5-5` |

You can change them in `js/ai.js` (`OS.MODELS`).

Every AI answers in structured JSON that a schema enforces, so the simulation can act on it directly. Requests also turn on the API's server-side fallback: if a safety classifier declines a request, it is retried on a fallback model.

> **About your API key:** this app runs entirely in your browser, so the key is sent straight from the page to the Claude API. That's fine on your own computer, but don't put this page on a public website with a key in it. "Remember the key" saves it in this browser's local storage.

## How to use it

1. Type a goal (or click an example) and press **Start working**.
2. Watch the Manager plan, hire new agents if needed, and hold a kickoff meeting.
3. Workers go to their desks and work. Tasks in the same step run in parallel, and later steps build on earlier results.
4. Each worker brings their result to the Manager. The Manager may ask for revisions.
5. The final answer shows up in the **Result** panel, with confetti.

You can also:
- switch the theme at any time with the buttons at the top,
- hire an agent yourself with **+ Hire**,
- click any character (or any row in the Team list) to see their profile, memory and task history, and **Fire** them.

## Project layout

```
index.html        page layout
css/style.css     panel styles (they follow the theme too)
js/core.js        event bus, helpers, shared state
js/themes.js      theme palettes, room names, prop catalog
js/sprites.js     procedural character drawing + default looks per role/theme
js/world.js       isometric office: layout, walking, furniture, effects, rendering
js/ai.js          Manager, Environment and Worker AIs (Claude API + JSON schemas)
js/demo.js        fake answers for demo mode
js/sim.js         the simulation: plan → hire → meeting → work → review → result
js/ui.js          side panel, profile dialog, animation loop
serve.ps1         tiny PowerShell web server
```

The pieces talk through an event bus (`OS.bus`): for example, a hire makes the Environment AI dress the new agent, then the world adds a desk, grows the floor and plays the arrival effect.

## Ideas to extend it

- Let agents chat with each other in the lounge when idle.
- Add more themes (underwater lab, pirate ship...) in `js/themes.js`.
- Give workers tools (web search, code execution) for stronger results.
- Save and load the office (team, memory, history) in local storage.
