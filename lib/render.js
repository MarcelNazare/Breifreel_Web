/**
 * Deterministic 1080x1920 30fps Playwright renderer + FFmpeg muxer.
 * Serves only the project's assets/ over a loopback server with strict CSP and route blocking
 * so custom scene code has zero network or external filesystem access.
 */
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';

import { collectSceneCues, findCueTimestamp } from './cues.js';
import { logStepUsage } from './gemini.js';
import { canonicalStringify, computeProjectHashes, evaluateProjectGates, sha256 } from './hash.js';
import { resolveSafeSubpath } from './project.js';
import { buildStageHtml, resolveSafeMargins } from './stage.js';
import { validateStoryboard } from './storyboard.js';

const MIME_MAP = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
};

async function fileExists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

export async function launchBrowser() {
  const args = [
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-dev-shm-usage',
    '--font-render-hinting=none',
    '--disable-gpu-vsync',
  ];
  const envExe = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?.trim();
  const candidates = [
    envExe,
    '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
  ].filter(Boolean);

  for (const exe of candidates) {
    if (await fileExists(exe)) {
      return chromium.launch({ executablePath: exe, args });
    }
  }
  try {
    return await chromium.launch({ args });
  } catch {
    return chromium.launch({ channel: 'msedge', args });
  }
}

/**
 * Ephemeral loopback server serving ONLY /__stage__.html (in memory)
 * and /assets/<filename> strictly inside projects/<slug>/assets/.
 */
async function startScopedStageServer(project, html) {
  const assetsDir = path.join(project.dir, 'assets');
  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    if (reqUrl.pathname === '/__stage__.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(html);
      return;
    }
    if (reqUrl.pathname.startsWith('/assets/')) {
      const name = decodeURIComponent(reqUrl.pathname.slice('/assets/'.length));
      const target = resolveSafeSubpath(assetsDir, name);
      if (!target || target === assetsDir) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      try {
        const buf = await fs.readFile(target);
        const ext = path.extname(target).toLowerCase();
        res.writeHead(200, { 'Content-Type': MIME_MAP[ext] || 'application/octet-stream' });
        res.end(buf);
      } catch {
        res.writeHead(404);
        res.end('Not found');
      }
      return;
    }
    res.writeHead(404);
    res.end('Not found');
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const origin = `http://127.0.0.1:${addr.port}`;
  return {
    origin,
    stageUrl: `${origin}/__stage__.html`,
    assetBaseUrl: `${origin}/assets`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

function findBusiestMoment(sceneStart, sceneEnd, sceneWords, cueTimes) {
  const step = 0.25;
  let bestT = sceneStart + (sceneEnd - sceneStart) * 0.55;
  let bestScore = -1;
  for (let t = sceneStart + 0.35; t <= sceneEnd - 0.3; t += step) {
    let score = 0;
    for (const w of sceneWords) {
      if (w.s >= t - 0.45 && w.s <= t + 0.45) score += 1;
    }
    for (const ct of cueTimes) {
      if (ct >= t - 0.5 && ct <= t + 0.25) score += 2.5;
    }
    if (score > bestScore) {
      bestScore = score;
      bestT = t;
    }
  }
  return bestT;
}

export function buildSceneSamplePoints(timeline, words = []) {
  const points = [];
  const scenes = timeline.scenes || [];
  for (let sIdx = 0; sIdx < scenes.length; sIdx += 1) {
    const sc = scenes[sIdx];
    const idx = sc.index;
    const start = Number(sc.start);
    const dur = Number(sc.duration);
    const end = start + dur;
    const sceneWords = words.filter((w) => w.n === idx);
    const cueTimes = [];

    const raw = [
      { label: 'start', t: start + Math.min(0.28, dur * 0.1), isTransition: false },
      { label: 'end', t: Math.max(start, end - Math.min(0.28, dur * 0.1)), isTransition: false },
    ];

    // Transition frames across scene boundaries (marked isTransition so DOM QA skips animating elements)
    if (sIdx > 0 && dur > 0.4) {
      raw.push({ label: 'trans_in_1', t: start + 0.04, isTransition: true });
      raw.push({ label: 'trans_in_2', t: start + 0.12, isTransition: true });
    }
    if (sIdx < scenes.length - 1 && dur > 0.4) {
      raw.push({ label: 'trans_out_1', t: end - 0.12, isTransition: true });
      raw.push({ label: 'trans_out_2', t: end - 0.04, isTransition: true });
    }

    for (const cue of collectSceneCues(sc)) {
      const ct = findCueTimestamp(words, idx, cue.word);
      if (ct !== null) {
        cueTimes.push(ct);
        // Capture right after the cue animation settles in slightly
        raw.push({ label: `cue_${cue.word.replace(/[^a-z0-9]/gi, '_')}`, t: Math.min(end - 0.08, ct + 0.35), isTransition: false });
      }
    }

    // Busiest moment (peak word + cue density)
    const busiestT = findBusiestMoment(start, end, sceneWords, cueTimes);
    raw.push({ label: 'busiest', t: busiestT, isTransition: false });

    raw.sort((a, b) => a.t - b.t);
    const deduped = [];
    for (const pt of raw) {
      const rounded = Number(Math.max(start, Math.min(end - 0.02, pt.t)).toFixed(3));
      const minGap = pt.isTransition ? 0.03 : 0.08;
      if (!deduped.some((d) => Math.abs(d.t - rounded) < minGap && d.isTransition === pt.isTransition)) {
        deduped.push({ sceneIdx: idx, label: pt.label, t: rounded, isTransition: Boolean(pt.isTransition) });
      }
    }
    points.push(...deduped);
  }
  return points;
}

async function openSandboxedStagePage(browser, server) {
  const context = await browser.newContext({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const pageErrors = [];
  const consoleErrors = [];

  // Hard block every request outside our scoped loopback origin and data: URIs
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith(server.origin) || url.startsWith('data:')) {
      return route.continue();
    }
    return route.abort('blockedbyclient');
  });

  page.on('pageerror', (err) => pageErrors.push(String(err.message || err)));
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });

  await page.goto(server.stageUrl, { waitUntil: 'load' });
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      [...document.images].map((img) =>
        img.complete ? Promise.resolve() : new Promise((resolve) => {
          img.addEventListener('load', resolve, { once: true });
          img.addEventListener('error', resolve, { once: true });
        })
      )
    );
  });

  return { context, page, pageErrors, consoleErrors };
}

/**
 * Render preview stills at start, each cue, middle, and end of every scene.
 */
export async function renderPreviewStills(project, options = {}) {
  const {
    useCustomScenes = true,
    outputDir = path.join(project.dir, 'previews'),
    themeOverride = null,
    seed = null,
  } = options;

  await fs.mkdir(outputDir, { recursive: true });
  const existing = await fs.readdir(outputDir).catch(() => []);
  for (const name of existing) {
    if (name.startsWith('still_') && name.endsWith('.png')) {
      await fs.unlink(path.join(outputDir, name)).catch(() => {});
    }
  }

  const built = await buildStageHtml(project, {
    themeOverride,
    seed,
    useCustomScenes,
    sandbox: true,
    strictCues: true,
    assetBaseUrl: '/assets',
    includeBridge: false,
  });
  const finalServer = await startScopedStageServer(project, built.html);

  const browser = await launchBrowser();
  const stills = [];
  let pageErrors = [];
  let consoleErrors = [];
  try {
    const opened = await openSandboxedStagePage(browser, finalServer);
    pageErrors = opened.pageErrors;
    consoleErrors = opened.consoleErrors;

    const samples = buildSceneSamplePoints(built.timeline, project.words || []);
    for (let i = 0; i < samples.length; i += 1) {
      const s = samples[i];
      await opened.page.evaluate((t) => window.render(t), s.t);
      const filename = `still_${String(i).padStart(2, '0')}_s${s.sceneIdx + 1}_${s.label}_${s.t.toFixed(2)}s.png`;
      const outPath = path.join(outputDir, filename);
      const buf = await opened.page.screenshot({ type: 'png', animations: 'disabled' });
      await fs.writeFile(outPath, buf);
      stills.push({
        index: i,
        sceneIdx: s.sceneIdx,
        label: s.label,
        t: s.t,
        filename,
        path: outPath,
        sha256: crypto.createHash('sha256').update(buf).digest('hex'),
      });
    }
    await opened.context.close();
  } finally {
    await browser.close();
    await finalServer.close();
  }

  return { stills, pageErrors, consoleErrors, design: built.design, timeline: built.timeline };
}

/**
 * Render selected timestamps and return SHA-256 hashes (used for determinism checks).
 */
export async function renderFrameHashes(project, timestamps, options = {}) {
  const { useCustomScenes = true, themeOverride = null, seed = null } = options;
  const built = await buildStageHtml(project, {
    themeOverride,
    seed,
    useCustomScenes,
    sandbox: true,
    strictCues: true,
    assetBaseUrl: '/assets',
    includeBridge: false,
  });
  const server = await startScopedStageServer(project, built.html);
  const browser = await launchBrowser();
  const hashes = [];
  try {
    const { context, page, pageErrors } = await openSandboxedStagePage(browser, server);
    if (pageErrors.length) {
      throw new Error(`Stage JS error during frame hash check: ${pageErrors.join(' | ')}`);
    }
    for (const t of timestamps) {
      await page.evaluate((time) => window.render(time), t);
      const buf = await page.screenshot({ type: 'png', animations: 'disabled' });
      hashes.push({
        t,
        sha256: crypto.createHash('sha256').update(buf).digest('hex'),
        bytes: buf.length,
      });
    }
    await context.close();
  } finally {
    await browser.close();
    await server.close();
  }
  return hashes;
}

function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    proc.stderr.on('data', (d) => { stderr += d.toString(); });
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code === 0) resolve({ stderr });
      else reject(new Error(`ffmpeg exited with code ${code}: ${stderr.slice(-800)}`));
    });
  });
}

function startFfmpegPipe(args) {
  const proc = spawn('ffmpeg', args, { stdio: ['pipe', 'ignore', 'pipe'] });
  let stderr = '';
  proc.stderr.on('data', (d) => { stderr += d.toString(); });
  const wait = () => new Promise((resolve, reject) => {
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exited with code ${code}: ${stderr.slice(-800)}`));
    });
  });
  return { proc, wait };
}

/**
 * Per-scene MP4 export (1080x1920 @ 30fps, identical encoder settings, JPEG q=92 pipe).
 * Skips unchanged scenes via render_cache.json, joins parts with concat demuxer + -c copy,
 * muxes audio with -c:v copy (loudnorm -14 LUFS, no clipping), and atomically renames temp MP4.
 */
export async function exportProjectVideo(project, options = {}) {
  const {
    useCustomScenes = true,
    outputFilename = `${project.slug}.mp4`,
    themeOverride = null,
    seed = null,
    safeMarginPreset = null,
    bypassApproval = false,
    forceRerender = false,
    onProgress = null,
  } = options;

  const startedAt = Date.now();
  const hashes = await computeProjectHashes(project);
  if (!bypassApproval) {
    const validationErrors = project.storyboard ? await validateStoryboard(project.storyboard, project) : ['Missing storyboard.json'];
    const gates = evaluateProjectGates(project, hashes, validationErrors);
    if (!gates.canExport) {
      const err = new Error(`Export blocked: ${gates.exportBlockers.join(' ')}`);
      err.status = 409;
      err.blockers = gates.exportBlockers;
      throw err;
    }
  }

  const mixPath = path.join(project.dir, 'mix.wav');
  if (!(await fileExists(mixPath))) {
    const err = new Error('Missing mix.wav. Run the audio step before exporting.');
    err.status = 400;
    throw err;
  }

  const outDir = path.join(project.dir, 'out');
  const partsDir = path.join(project.dir, 'parts');
  await fs.mkdir(outDir, { recursive: true });
  await fs.mkdir(partsDir, { recursive: true });

  const resolvedMargins = resolveSafeMargins(project.brand || {}, safeMarginPreset);

  // Build stage HTML with inline assets so loopback port never drifts across renders
  const built = await buildStageHtml(project, {
    themeOverride,
    seed,
    useCustomScenes,
    sandbox: true,
    strictCues: true,
    includeBridge: false,
    inlineAssets: true,
    safeMarginPreset,
  });

  const fps = Number(built.timeline.fps || 30);
  const scenes = built.timeline.scenes || [];
  const totalFrames = Number(built.timeline.total_frames || Math.round(built.timeline.total_duration * fps));

  // Partition exact frame ranges across scenes (transitions sit inside each scene's clip)
  const sceneRanges = scenes.map((sc, i) => {
    const startFrame = Math.round(Number(sc.start) * fps);
    const endFrame = i === scenes.length - 1
      ? totalFrames
      : Math.round(Number(scenes[i + 1].start) * fps);
    return {
      idx: i,
      sc,
      startFrame,
      endFrame: Math.max(startFrame + 1, endFrame),
      partName: `part_${String(i).padStart(2, '0')}.mp4`,
      partPath: path.join(partsDir, `part_${String(i).padStart(2, '0')}.mp4`),
    };
  });

  const cachePath = path.join(partsDir, 'render_cache.json');
  let renderCache = {};
  try {
    renderCache = JSON.parse(await fs.readFile(cachePath, 'utf-8'));
  } catch {
    renderCache = {};
  }

  const encoderSpec = { codec: 'libx264', crf: 20, preset: 'veryfast', pix_fmt: 'yuv420p', fps, width: 1080, height: 1920, g: fps, jpgQuality: 92 };
  const modeKey = useCustomScenes ? 'custom' : 'template';

  const toRender = [];
  const cachedScenes = [];
  const newCache = { ...renderCache };

  for (const r of sceneRanges) {
    const scWords = (project.words || []).filter((w) => w.n === r.idx);
    const scCodeHash = useCustomScenes ? (hashes.scene_files?.[`s${r.idx + 1}.js`] || null) : null;
    const assetHash = r.sc.asset ? (hashes.asset_files?.[r.sc.asset] || null) : null;
    const partHash = sha256(canonicalStringify({
      v: 2,
      mode: modeKey,
      encoderSpec,
      theme: built.design?.theme || themeOverride || 'auto',
      design: built.design,
      safeMargins: resolvedMargins,
      scene: r.sc,
      startFrame: r.startFrame,
      endFrame: r.endFrame,
      words: scWords,
      sceneCodeHash: scCodeHash,
      assetHash,
      brandLogo: project.brand?.logo ? (hashes.asset_files?.[project.brand.logo] || null) : null,
      brandName: project.brand?.name || '',
    }));
    r.partHash = partHash;
    const cacheKey = `${modeKey}:${r.partName}`;
    const exists = await fileExists(r.partPath);
    if (!forceRerender && exists && renderCache[cacheKey] === partHash) {
      cachedScenes.push(r.idx + 1);
    } else {
      toRender.push(r);
    }
  }

  // Only launch Chromium when at least one scene part actually needs rendering
  let renderedCountFrames = 0;
  const totalToRenderFrames = toRender.reduce((acc, r) => acc + (r.endFrame - r.startFrame), 0);
  if (toRender.length > 0) {
    const server = await startScopedStageServer(project, built.html);
    const browser = await launchBrowser();
    try {
      const { context, page, pageErrors } = await openSandboxedStagePage(browser, server);
      if (pageErrors.length > 0) {
        throw new Error(`Stage JS error before export: ${pageErrors.slice(0, 3).join(' | ')}`);
      }

      for (const r of toRender) {
        const tmpPart = `${r.partPath}.tmp.mp4`;
        const { proc, wait } = startFfmpegPipe([
          '-y', '-v', 'error',
          '-f', 'image2pipe', '-vcodec', 'mjpeg', '-framerate', String(fps), '-i', '-',
          '-c:v', 'libx264', '-crf', '20', '-preset', 'veryfast',
          '-pix_fmt', 'yuv420p', '-r', String(fps),
          '-g', String(fps), '-keyint_min', String(fps), '-sc_threshold', '0',
          '-video_track_timescale', '15360', '-an',
          tmpPart,
        ]);

        for (let fr = r.startFrame; fr < r.endFrame; fr += 1) {
          const T = fr / fps;
          await page.evaluate((t) => window.render(t), T);
          const jpeg = await page.screenshot({ type: 'jpeg', quality: 92, animations: 'disabled' });
          const ok = proc.stdin.write(jpeg);
          if (!ok) {
            await new Promise((res) => proc.stdin.once('drain', res));
          }
          renderedCountFrames += 1;
          if (onProgress && (renderedCountFrames % 30 === 0 || renderedCountFrames === totalToRenderFrames)) {
            onProgress({
              scene: r.idx + 1,
              frame: renderedCountFrames,
              totalFrames: totalToRenderFrames,
              pct: Math.round((renderedCountFrames / Math.max(1, totalToRenderFrames)) * 100),
            });
          }
        }
        proc.stdin.end();
        await wait();
        await fs.rename(tmpPart, r.partPath);
        newCache[`${modeKey}:${r.partName}`] = r.partHash;
      }

      if (pageErrors.length > 0) {
        throw new Error(`Stage JS error during export: ${pageErrors.slice(0, 3).join(' | ')}`);
      }
      await context.close();
    } finally {
      await browser.close();
      await server.close();
    }
    await fs.writeFile(cachePath, JSON.stringify(newCache, null, 2) + '\n', 'utf-8');
  }

  // Join identical-encoder scene MP4s via concat demuxer with -c copy
  const concatPath = path.join(partsDir, 'concat.txt');
  const concatLines = sceneRanges.map((r) => `file '${r.partName.replace(/'/g, "'\\''")}'`);
  await fs.writeFile(concatPath, concatLines.join('\n') + '\n', 'utf-8');

  const silentTmp = path.join(partsDir, `.silent_${outputFilename}.tmp.mp4`);
  const silentMp4 = path.join(partsDir, `silent_${outputFilename}`);
  await runFfmpeg([
    '-y', '-v', 'error',
    '-f', 'concat', '-safe', '0', '-i', concatPath,
    '-c', 'copy',
    silentTmp,
  ]);
  await fs.rename(silentTmp, silentMp4);

  // Mux audio with -c:v copy, normalized to -14 LUFS with true-peak limiter (no clipping)
  const finalMp4 = path.join(outDir, outputFilename);
  const tmpFinalMp4 = path.join(outDir, `.${outputFilename}.tmp.mp4`);
  try {
    await runFfmpeg([
      '-y', '-v', 'error',
      '-i', silentMp4,
      '-i', mixPath,
      '-map', '0:v', '-map', '1:a',
      '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11,alimiter=limit=0.89',
      '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000',
      '-shortest', '-movflags', '+faststart',
      tmpFinalMp4,
    ]);
    await fs.rename(tmpFinalMp4, finalMp4);
  } catch (err) {
    await fs.unlink(tmpFinalMp4).catch(() => {});
    throw err;
  }

  const caption = (project.storyboard?.caption || `${project.name}. ${project.tagline || ''}`).trim();
  const captionPath = path.join(outDir, 'caption.txt');
  await fs.writeFile(captionPath, caption + '\n', 'utf-8');

  const stat = await fs.stat(finalMp4);
  logStepUsage({
    step: 'export',
    model: 'local',
    durationMs: Date.now() - startedAt,
    meta: { renderedScenes: toRender.map((r) => r.idx + 1), cachedScenes, bytes: stat.size },
  });

  return {
    outputPath: finalMp4,
    outputFilename,
    outputUrl: `/projects/${encodeURIComponent(project.slug)}/out/${encodeURIComponent(outputFilename)}`,
    captionPath,
    bytes: stat.size,
    fps,
    totalFrames,
    duration: built.timeline.total_duration,
    design: built.design,
    safeMargins: resolvedMargins,
    renderedScenes: toRender.map((r) => r.idx + 1),
    cachedScenes,
    customSceneIndices: built.customSceneIndices,
  };
}
