import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { buildAudioMix } from '../lib/audio.js';
import { getGeminiSceneModel } from '../lib/gemini.js';
import { loadProject } from '../lib/project.js';
import { auditSceneCode, checkSceneInBrowser } from '../lib/qa.js';
import { buildSceneSamplePoints, exportProjectVideo, renderFrameHashes } from '../lib/render.js';
import { buildTimingAndTimeline } from '../lib/timing.js';

test('auditSceneCode blocks timers, CSS animations, randomness, network, and hardcoded copy', () => {
  const sc = { headline: 'FAST', voiceover: 'It runs fast.', cue: 'fast' };
  const badCode = `
    window.BR.registerCustom(0, {
      build(ctx) {
        setTimeout(() => {}, 100);
        fetch('https://example.com');
        const r = Math.random();
        const t = Date.now();
        ctx.el.innerHTML = '<div style="transition:all 0.2s">99% faster guaranteed</div>';
      },
      render(T) {}
    });
  `;
  const errs = auditSceneCode(badCode, sc, { name: 'App' });
  assert.ok(errs.some((e) => e.includes('Timers')));
  assert.ok(errs.some((e) => e.includes('Network')));
  assert.ok(errs.some((e) => e.includes('Math.random')));
  assert.ok(errs.some((e) => e.includes('Clock/date')));
  assert.ok(errs.some((e) => e.includes('CSS transitions')));
  assert.ok(errs.some((e) => e.includes('Hardcoded viewer-facing text')));

  const goodCode = `
    window.BR.registerCustom(0, {
      build(ctx) {
        ctx.el.innerHTML = '<div class="big cs-h" style="top:320px;font-size:120px">' + window.BR.esc(ctx.sc.headline) + '</div>';
        return { flashTimes: [] };
      },
      render(T, localT, ctx) {
        const p = window.BR.out(window.BR.pr(T, ctx.sc.start, 0.4));
        window.BR.set(ctx.el.querySelector('.cs-h'), { opacity: p });
      }
    });
  `;
  assert.deepEqual(auditSceneCode(goodCode, sc, { name: 'App' }), []);
});

test('getGeminiSceneModel prefers GEMINI_SCENE_MODEL over GEMINI_MODEL', () => {
  const prevMain = process.env.GEMINI_MODEL;
  const prevScene = process.env.GEMINI_SCENE_MODEL;
  try {
    process.env.GEMINI_MODEL = 'main-model';
    delete process.env.GEMINI_SCENE_MODEL;
    assert.equal(getGeminiSceneModel(), 'main-model');
    process.env.GEMINI_SCENE_MODEL = 'scene-model';
    assert.equal(getGeminiSceneModel(), 'scene-model');
  } finally {
    if (prevMain === undefined) delete process.env.GEMINI_MODEL; else process.env.GEMINI_MODEL = prevMain;
    if (prevScene === undefined) delete process.env.GEMINI_SCENE_MODEL; else process.env.GEMINI_SCENE_MODEL = prevScene;
  }
});

test('exportProjectVideo blocks unapproved/flagged projects', async () => {
  const project = await loadProject('kinetic-demo');
  await assert.rejects(
    () => exportProjectVideo(project, { outputFilename: 'should-not-exist.mp4' }),
    (err) => err.status === 409 && /Export blocked/.test(err.message)
  );
});

test('timing & audio mix produce valid mix.wav with music ducked under voice and no clipping', async () => {
  const orig = await loadProject('focusflow-explainer');
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'br-mix-'));
  await fs.cp(orig.dir, tmp, { recursive: true });
  try {
    const p = { ...orig, slug: 'tmp-mix', dir: tmp };
    const { words, timeline } = await buildTimingAndTimeline(p, orig.storyboard, { preferGeminiTranscribe: false });
    assert.ok(words.length > 20);
    assert.ok(timeline.total_duration > 10);

    const pts = buildSceneSamplePoints(timeline, words);
    assert.ok(pts.some((pt) => pt.label === 'busiest'));
    assert.ok(pts.some((pt) => pt.isTransition === true));

    const mix = await buildAudioMix(p, timeline, words);
    assert.ok(mix.avgMusicGainUnderVoice < 0.6, `Expected ducked gain < 0.6, got ${mix.avgMusicGainUnderVoice}`);
    assert.equal(mix.clipped, false);
    assert.ok(mix.peak <= 0.8901, `Expected peak <= 0.89, got ${mix.peak}`);
    const stat = await fs.stat(mix.outputPath);
    assert.ok(stat.size > 100_000);
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
});

test('same project renders identical frames twice (determinism check)', async () => {
  const project = await loadProject('focusflow-explainer');
  const timestamps = [0.4, 5.2, 12.1];
  const run1 = await renderFrameHashes(project, timestamps, { useCustomScenes: false });
  const run2 = await renderFrameHashes(project, timestamps, { useCustomScenes: false });
  assert.equal(run1.length, run2.length);
  for (let i = 0; i < run1.length; i += 1) {
    assert.equal(run1[i].sha256, run2[i].sha256, `Frame mismatch at T=${timestamps[i]}`);
  }
});

test('automated Playwright DOM QA enforces 36px threshold, ignores animating elements, and checks TikTok safe margins', async () => {
  const project = await loadProject('focusflow-explainer');
  const brokenScene = `
    window.BR.registerCustom(0, {
      build(ctx) {
        ctx.el.innerHTML =
          '<div style="left:60px;top:1560px;font-size:40px;color:#fff;background:#000">' + window.BR.esc(ctx.sc.headline) + '</div>' +
          '<div style="left:60px;top:300px;font-size:28px;color:#fff">' + window.BR.esc(ctx.sc.tag) + '</div>' +
          '<div style="left:60px;top:360px;font-size:18px;color:#fff;opacity:0.4">Animating</div>' +
          '<div style="left:820px;top:500px;width:200px;font-size:40px;color:#fff">' + window.BR.esc(ctx.sc.headline) + '</div>' +
          '<div style="left:-200px;top:400px;font-size:40px;color:#fff">' + window.BR.esc(ctx.sc.headline) + '</div>';
        return { flashTimes: [] };
      },
      render() {}
    });
  `;
  const tmpOut = await fs.mkdtemp(path.join(os.tmpdir(), 'br-qa-'));
  try {
    const res = await checkSceneInBrowser(project, {
      sceneIdx: 0,
      sceneOverrideCode: brokenScene,
      useCustomScenes: true,
      safeMarginPreset: 'tiktok',
      outputDir: tmpOut,
    });
    assert.equal(res.ok, false);
    const msgs = res.issues.map((i) => i.problem).join(' | ');
    assert.match(msgs, /Caption-zone collision/);
    assert.match(msgs, /Small text \(28px < 36px\)/);
    assert.doesNotMatch(msgs, /Animating/);
    assert.match(msgs, /Right UI safe-margin intrusion/);
    assert.match(msgs, /Off-canvas text/);
  } finally {
    await fs.rm(tmpOut, { recursive: true, force: true });
  }
});
