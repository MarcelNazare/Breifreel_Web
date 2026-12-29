# BriefReel

Turn a short brief and screenshots into a finished **9:16 vertical demo video** with voiceover, animated captions, and original music.

Gemini Flash decides what each scene says (constrained strictly to `facts.md`). Your own code and templates decide how it looks and moves.

## Project layout

```
briefreel/
├── make.py            # CLI orchestrator (steps 1–10, resumable)
├── project.py         # Step 1: Load & validate project folder
├── storyboard.py      # Steps 2–3: Gemini Flash writer, validator, fact-checker, approval gate
├── voice.py           # Step 4: Pluggable TTS -> audio/vo_01.wav..vo_NN.wav
├── timing.py          # Steps 5–6: faster-whisper (+ energy fallback) word timing & timeline.json
├── audio.py           # Step 7: Original music bed, SFX, voice ducking -> mix.wav
├── render.py          # Steps 8–10: Template bundler, preview stills/QA, Playwright render, FFmpeg export
├── templates/
│   ├── _registry.json # Template schema, limits, and fields
│   ├── _stage.html    # Shared canvas, brand CSS vars, captions, wipes, flash
│   ├── hook.js
│   ├── product_drop.js
│   ├── ranked_list.js
│   ├── reframe.js
│   └── end_card.js
└── projects/
    ├── winnow/        # Reference recreation of ad2.html (with copied WAVs)
    └── notepulse/     # Second product with custom theme + screenshot asset
```

## Setup

```powershell
pip install -r requirements.txt
playwright install chromium
```

Copy `.env.example` to `.env` and add `GEMINI_API_KEY` when you want Gemini to write `storyboard.json`, fact-check claims against `facts.md`, or inspect preview stills.

Optional: install `faster-whisper` for true word-level alignment (otherwise BriefReel automatically falls back to a pause-aware energy aligner), and `edge-tts` for free neural TTS (otherwise Speko if configured, or built-in Windows SAPI).

## Usage

```powershell
# Scaffold a new project folder (with optional theme & video type)
python make.py --init projects/my-app --theme editorial_light --type explainer

# List available visual themes, video types, and scene templates
python make.py --list-themes
python make.py --list-templates

# Run the full pipeline (or override theme / video type)
python make.py projects/winnow
python make.py projects/winnow --only preview --theme brutalist

# Auto-approve script and force offline Windows voiceover
python make.py projects/notepulse --yes --tts sapi

# Preview only (renders labeled contact sheet at previews/sheet.png)
python make.py projects/winnow --only preview

# Preview + Gemini Vision check for clipped/overlapping text
python make.py projects/winnow --only preview --check-previews

# Fix one step and resume from there
python make.py projects/winnow --from timing
python make.py projects/winnow --from audio
python make.py projects/winnow --from render --force
```

## Build order status

1. Split `ad2.html` into reusable templates (`hook`, `product_drop`, `ranked_list`, `reframe`, `end_card`) — done.
2. Second product (`projects/notepulse`) with hand-written `storyboard.json`, custom colors, music mood, and screenshot asset — done.
3. Pluggable voiceover, word timing (`faster-whisper` + fallback), and automatic scene lengths (`timeline.json`) — done.
4. Gemini Flash storyboard writer with JSON validation & retry — wired in `storyboard.py` (add `GEMINI_API_KEY` to `.env`).
5. Automatic checks: template/asset/length validator + Gemini fact-check vs `facts.md` + optional Gemini Vision preview QA + human approval gate — wired in `storyboard.py` & `render.py`.
6. Optional desktop/web UI wrapper — ready to add on top of `make.py` once you want one.
