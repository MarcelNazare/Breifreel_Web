#!/usr/bin/env node
/**
 * Single-command BriefReel CLI runner (works locally and inside Docker).
 *
 * Usage:
 *   npm run build-video -- projects/focusflow-explainer
 *   npm run build-video -- focusflow-explainer --yes --no-custom
 *   npm run build-video -- focusflow-explainer --compare --yes
 *   npm run build-video -- focusflow-explainer --from audio --yes
 */
import 'dotenv/config';
import path from 'node:path';
import { buildAudioMix } from '../lib/audio.js';
import { isGeminiConfigured } from '../lib/gemini.js';
import { computeProjectHashes, evaluateProjectGates } from '../lib/hash.js';
import { loadProject, saveApprovalFile } from '../lib/project.js';
import { checkSceneInBrowser } from '../lib/qa.js';
import { exportProjectVideo, renderPreviewStills } from '../lib/render.js';
import { generateCustomScenes } from '../lib/scene_gen.js';
import { factCheckStoryboard, generateStoryboard, validateStoryboard } from '../lib/storyboard.js';
import { buildTimingAndTimeline } from '../lib/timing.js';
import { generateVoices } from '../lib/voice.js';

const STEPS = ['storyboard', 'factcheck', 'voice', 'timing', 'audio', 'scenes', 'qa', 'approve', 'export'];

function parseArgs(argv) {
  const opts = {
    slug: null,
    from: 'storyboard',
    yes: false,
    force: false,
    custom: true,
    compare: false,
    tts: null,
    theme: null,
    seed: null,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--yes') opts.yes = true;
    else if (a === '--force') opts.force = true;
    else if (a === '--no-custom') opts.custom = false;
    else if (a === '--compare') opts.compare = true;
    else if (a === '--from') opts.from = argv[++i];
    else if (a === '--tts') opts.tts = argv[++i];
    else if (a === '--theme') opts.theme = argv[++i];
    else if (a === '--seed') opts.seed = argv[++i];
    else if (!a.startsWith('--') && !opts.slug) {
      opts.slug = path.basename(a.replace(/\/+$/, ''));
    }
  }
  return opts;
}

function shouldRun(step, from) {
  return STEPS.indexOf(step) >= STEPS.indexOf(from);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.slug) {
    console.error('Usage: npm run build-video -- <project-slug> [--from step] [--yes] [--no-custom] [--compare] [--force]');
    process.exit(1);
  }
  if (!STEPS.includes(opts.from)) {
    console.error(`Unknown step "${opts.from}". Choose from: ${STEPS.join(', ')}`);
    process.exit(1);
  }

  let project = await loadProject(opts.slug);
  console.log(`[briefreel] Project: ${project.name} (${project.slug})`);

  // 1. Storyboard
  if (shouldRun('storyboard', opts.from)) {
    if (!project.storyboard || opts.force) {
      console.log('[1/8] Generating storyboard with Gemini...');
      await generateStoryboard(project);
      project = await loadProject(opts.slug);
    } else {
      console.log('[1/8] Reusing existing storyboard.json');
    }
    const errs = await validateStoryboard(project.storyboard, project);
    if (errs.length > 0) {
      console.error('Storyboard validation failed:\n - ' + errs.join('\n - '));
      process.exit(1);
    }
  }

  // 2. Fact-check
  if (shouldRun('factcheck', opts.from)) {
    const hashes = await computeProjectHashes(project);
    const alreadyFresh = project.factCheck
      && project.factCheck.storyboard_hash === hashes.storyboard_hash
      && project.factCheck.facts_hash === hashes.facts_hash
      && project.factCheck.ok === true
      && (project.factCheck.issues || []).length === 0;

    if (alreadyFresh && !opts.force) {
      console.log('[2/8] Fact-check already fresh and passed.');
    } else if (isGeminiConfigured()) {
      console.log('[2/8] Running fact-check against facts.md...');
      const fc = await factCheckStoryboard(project, project.storyboard);
      if (!fc.ok) {
        console.error('Fact-check FAILED:\n' + JSON.stringify(fc.issues, null, 2));
        process.exit(1);
      }
      project = await loadProject(opts.slug);
    } else {
      console.log('[2/8] GEMINI_API_KEY not set — skipping live fact-check (approval/export gate will remain enforced).');
    }
  }

  // 3. Voice
  if (shouldRun('voice', opts.from)) {
    console.log('[3/8] Generating/checking voiceover WAVs...');
    const voices = await generateVoices(project, project.storyboard, { provider: opts.tts, force: opts.force });
    console.log(`      ${voices.length} voice track(s) ready (${voices.filter((v) => v.cached).length} cached).`);
  }

  // 4. Timing
  if (shouldRun('timing', opts.from)) {
    console.log('[4/8] Aligning script words to audio timestamps...');
    const { words, timeline } = await buildTimingAndTimeline(project, project.storyboard);
    console.log(`      ${words.length} words, ${timeline.total_duration}s (${timeline.total_frames} frames).`);
    project = await loadProject(opts.slug);
  }

  // 5. Audio mix
  if (shouldRun('audio', opts.from)) {
    console.log('[5/8] Mixing music, SFX, and voice with ducking...');
    const mix = await buildAudioMix(project, project.timeline, project.words);
    console.log(`      mix.wav ready (${mix.duration}s, ${mix.bpm} BPM, ${mix.mood}, duck=${mix.avgMusicGainUnderVoice}).`);
    project = await loadProject(opts.slug);
  }

  // 6. Custom generated scenes
  if (shouldRun('scenes', opts.from) && opts.custom) {
    if (isGeminiConfigured()) {
      console.log('[6/8] Generating custom scene modules with QA retry loop...');
      const report = await generateCustomScenes(project, { maxRetries: 3 });
      for (const s of report.scenes) {
        console.log(`      S${s.scene} (${s.template}): ${s.source} in ${s.attempts} attempt(s)${s.reason ? ` — ${s.reason}` : ''}`);
      }
      project = await loadProject(opts.slug);
    } else {
      console.log('[6/8] GEMINI_API_KEY not set — keeping existing templates.');
    }
  }

  // 7. Automated QA & stills
  if (shouldRun('qa', opts.from)) {
    console.log('[7/8] Rendering preview stills & running automated DOM/contrast QA...');
    const qa = await checkSceneInBrowser(project, { useCustomScenes: opts.custom });
    console.log(`      Rendered ${qa.stills.length} stills. QA issues: ${qa.issues.length}.`);
    if (qa.issues.length > 0) {
      for (const i of qa.issues.slice(0, 10)) {
        console.log(`      - S${i.sceneIdx + 1} (${i.label}): ${i.problem}`);
      }
    }
  }

  // 8. Approval
  if (shouldRun('approve', opts.from)) {
    const hashes = await computeProjectHashes(project);
    const valErrs = await validateStoryboard(project.storyboard, project);
    const gates = evaluateProjectGates(project, hashes, valErrs);
    if (!gates.canApprove) {
      console.error('Approval blocked:\n - ' + gates.approveBlockers.join('\n - '));
      process.exit(1);
    }
    if (opts.yes) {
      await saveApprovalFile(project.slug, {
        approved: true,
        bundle_hash: hashes.bundle_hash,
        storyboard_hash: hashes.storyboard_hash,
        facts_hash: hashes.facts_hash,
        brand_hash: hashes.brand_hash,
        assets_hash: hashes.assets_hash,
        scenes_hash: hashes.scenes_hash,
        scenes: project.storyboard.scenes.length,
        approved_at: new Date().toISOString(),
      });
      console.log(`[8/8] Approved bundle ${hashes.bundle_hash.slice(0, 12)}.`);
      project = await loadProject(opts.slug);
    }
  }

  // 9. Export
  if (shouldRun('export', opts.from)) {
    if (opts.compare) {
      console.log('[export] Rendering template (old) MP4...');
      const oldRes = await exportProjectVideo(project, {
        useCustomScenes: false,
        outputFilename: `${project.slug}.template.mp4`,
        themeOverride: opts.theme,
        seed: opts.seed,
        bypassApproval: opts.yes,
      });
      console.log(`         -> ${oldRes.outputPath} (${oldRes.bytes} bytes)`);

      console.log('[export] Rendering custom (new) MP4...');
      const newRes = await exportProjectVideo(project, {
        useCustomScenes: true,
        outputFilename: `${project.slug}.custom.mp4`,
        themeOverride: opts.theme,
        seed: opts.seed,
        bypassApproval: opts.yes,
      });
      console.log(`         -> ${newRes.outputPath} (${newRes.bytes} bytes)`);
    } else {
      console.log('[export] Exporting 1080x1920 @ 30fps MP4...');
      const res = await exportProjectVideo(project, {
        useCustomScenes: opts.custom,
        themeOverride: opts.theme,
        seed: opts.seed,
        onProgress: ({ frame, totalFrames, pct }) => {
          if (frame === totalFrames || frame % 60 === 1) {
            console.log(`         frame ${frame}/${totalFrames} (${pct}%)`);
          }
        },
      });
      console.log(`[done] MP4 ready: ${res.outputPath} (${res.bytes} bytes, ${res.duration}s)`);
    }
  }
}

main().catch((err) => {
  console.error('[briefreel] ERROR:', err.message);
  process.exit(1);
});
