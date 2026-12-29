# BriefReel

Turn a short brief, verified facts, and tool screenshots into a finished **1080x1920, 30 fps** vertical demo video with natural AI voiceover, synced word-level captions, original music, custom per-scene animation, and automated visual QA.

---

## How the pipeline works

1. **Storyboard (`lib/storyboard.js`)** — Gemini generates `storyboard.json` from `brief.md`, `facts.md`, `brand.json`, and `assets/` (retried against strict template/field limits, ensuring Scene 1 hooks within 2 seconds).
2. **Fact-Check (`lib/storyboard.js`)** — Verifies all viewer-facing copy (on-screen text, voiceover, and social caption) strictly against `facts.md` and surfaces flagged claims so you can fix them.
3. **Voice & Timing (`lib/voice.js`, `lib/timing.js`)** — Synthesizes 48 kHz mono WAV narration per scene via Gemini 3.8 TTS (with persona/model/delivery direction and studio FFmpeg vocal mastering) or OS fallback, aligns words (`gemini-3.5-transcribe` or pause-aware energy alignment), and enforces whole-word cue timestamps.
4. **Audio Mix (`lib/audio.js`)** — Builds a deterministic music bed + transition/cue SFX, RMS-matches voice clips across scenes, and smoothly ducks music under speech (`mix.wav`), followed by FFmpeg `-14 LUFS` loudness normalization without clipping.
5. **Design & Custom Scenes (`lib/design.js`, `lib/scene_gen.js`, `templates/`)** — Lets you pick or randomize palettes, fonts, backgrounds, caption styles, transitions, and platform safe margins (`default`, `tiktok`, `reels`, `shorts`), and generates/regenerates sandboxed per-scene modules (`scenes/scene_NN.js`) driven purely by `render(T)`.
6. **Stills & Automated QA (`lib/qa.js`)** — Captures full-resolution stills at start, cues, busiest moment, end, and transitions; checks text overflow, off-canvas bounds, caption/safe-margin collisions, `< 36px` body text, contrast, missing assets, and console errors; and runs Gemini vision review with automatic retries or fallback to built-in editorial templates.
7. **Approval & Export (`lib/hash.js`, `lib/render.js`)** — A single SHA-256 project hash covers `storyboard.json`, `facts.md`, `brand.json`, `assets/`, `scenes/`, voice audio, and timings. Any change invalidates approval. Approved projects render changed scenes incrementally to MP4 via Playwright + FFmpeg (`-c copy` concat + `-c:v copy` audio mux) with atomic rename.

---

## Project structure

```text
briefreel/
├── server.js               # Express API + BriefReel Studio web UI (port 3000)
├── scripts/build.js        # Single-command CLI pipeline runner
├── Dockerfile              # Node 22 + Playwright Chromium + FFmpeg + espeak-ng
├── lib/
│   ├── gemini.js           # Server-side @google/genai client (v1 + v1beta audio) & cost logger
│   ├── project.js          # Project scaffolding, snapshots, brand/brief persistence
│   ├── storyboard.js       # Gemini writer, deterministic validator & fact-checker
│   ├── voice.js            # Gemini 3.8 TTS, voice options, speech prep & vocal mastering
│   ├── timing.js           # Word alignment & strict whole-word cue matching
│   ├── cues.js             # Whole-word cue parser & validator
│   ├── audio.js            # Music bed, SFX, RMS voice leveling & sidechain ducking
│   ├── design.js           # Palettes, font pairs, backgrounds, captions & card tokens
│   ├── stage.js            # Sandboxed _stage.html builder & safe-margin presets
│   ├── scene_gen.js        # Per-scene Gemini code generation & single-scene feedback loop
│   ├── qa.js               # Static code audit + Playwright DOM checks + Gemini vision QA
│   ├── render.js           # Stills capture & incremental MP4 concat export
│   └── hash.js             # Unified content hash & approval/export gate checks
├── templates/              # _stage.html, _registry.json & 10 editorial scene templates
├── public/                 # BriefReel Studio frontend (preview player, editors, Design & Voice tabs)
├── projects/               # Sample & user projects (e.g. clipnote-demo, focusflow-explainer, winnow)
└── tests/                  # Automated tests (pipeline, approval/cues, voice & audio)
```

---

## Local setup

### Prerequisites
- **Node.js `>= 20`** (Node 22 recommended)
- **FFmpeg** on `PATH`
- **Playwright Chromium** (installed below)

### Install & run

```bash
npm install
npx playwright install chromium
cp .env.example .env
```

Open `.env` and set your **`GEMINI_API_KEY`** from [Google AI Studio](https://aistudio.google.com/apikey) (leave all other variables at their defaults unless you need custom overrides):

```env
GEMINI_API_KEY=AIza...
```

Start BriefReel Studio on `http://localhost:3000`:

```bash
npm run dev
```

Run tests and syntax checks:

```bash
npm test
npm run lint
```

---

## Docker

Build and run with Playwright Chromium, FFmpeg, system fonts, and `espeak-ng` pre-installed:

```bash
docker build -t briefreel .
docker run --rm -p 3000:3000 -e GEMINI_API_KEY=AIza... -v $(pwd)/projects:/app/projects briefreel
```

---

## CLI usage

Run the full pipeline for an existing project from the terminal:

```bash
npm run build-video -- projects/clipnote-demo
```

Common flags:
- `--from <step>` — Resume from `storyboard`, `factcheck`, `voice`, `timing`, `audio`, `scenes`, `qa`, `approve`, or `export`
- `--yes` — Auto-approve after validation, fact-check, and QA pass
- `--no-custom` — Use the built-in templates instead of generating custom scene files
- `--compare` — Render both template and custom-scene outputs for side-by-side comparison
- `--tts <provider>` — Override TTS provider (`gemini`, `speko`, `say`, `sapi`, `espeak`)
- `--theme <name>` / `--seed <value>` — Override look theme or procedural design seed
- `--force` — Re-run generation/rendering steps instead of reusing cached outputs

---

## Environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `GEMINI_API_KEY` | — | **Required** for AI storyboards, fact-checking, custom scenes, Gemini voice & vision QA |
| `GEMINI_MODEL` | `gemini-helium` | Model for storyboard generation, fact-checking & QA |
| `GEMINI_SCENE_MODEL` | `GEMINI_MODEL` | Optional separate model for custom scene code generation |
| `GEMINI_TTS_MODEL` | `gemini-3.8-flash-lite-tts` | Default TTS model (`gemini-3.8-flash-tts` for Expressive mode) |
| `GEMINI_TTS_VOICE` | `Kore` | Default voice persona (`Kore`, `Puck`, `Zephyr`, `Charon`, `Fenrir`) |
| `GEMINI_TTS_STYLE` | — | Optional default delivery instruction override |
| `GEMINI_TTS_LANGUAGE` | `en-US` | Spoken language tag |
| `GEMINI_TRANSCRIBE_MODEL` | `gemini-3.5-transcribe` | Model for optional audio transcription alignment |
| `SAFE_MARGIN_PRESET` | `default` | Platform safe margin preset (`default`, `tiktok`, `reels`, `shorts`) |
| `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` | — | Optional custom Chromium binary path |
| `TTS_PROVIDER` | `auto` | Force a specific TTS provider (`gemini`, `speko`, `say`, `sapi`, `espeak`) |
| `SPEKO_API_URL`, `SPEKO_API_KEY`, `SPEKO_MODEL`, `SPEKO_VOICE`, `SPEKO_STYLE` | — | Optional Speko TTS configuration |
