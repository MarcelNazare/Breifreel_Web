/**
 * BriefReel Node.js + Express server.
 * Serves the live sandboxed 9:16 stage player, complete pipeline API
 * (storyboard, fact-check, approval, voice, timing, audio, scenes, QA, render, export),
 * project assets/media, and the BriefReel Studio web UI on port 3000.
 */
import 'dotenv/config';
import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { buildAudioMix } from './lib/audio.js';
import { getDesignOptions } from './lib/design.js';
import { formatGeminiError, getGeminiModel, getGeminiSceneModel, getUsageLog, isGeminiConfigured, logStepUsage } from './lib/gemini.js';
import { computeProjectHashes, evaluateProjectGates } from './lib/hash.js';
import {
  initProject,
  listProjects,
  loadProject,
  loadRegistry,
  PROJECTS_DIR,
  resolveSafeSubpath,
  ROOT,
  saveApprovalFile,
  saveBrand,
  saveBriefAndFacts,
  saveStoryboardFile,
  TEMPLATES_DIR,
} from './lib/project.js';
import { checkSceneInBrowser } from './lib/qa.js';
import { exportProjectVideo, renderPreviewStills } from './lib/render.js';
import { generateCustomScenes, regenerateSingleScene } from './lib/scene_gen.js';
import { buildStageHtml, SAFE_MARGIN_PRESETS } from './lib/stage.js';
import {
  factCheckStoryboard,
  generateStoryboard,
  validateStoryboard,
} from './lib/storyboard.js';
import { buildTimingAndTimeline } from './lib/timing.js';
import { generateVoices, getVoiceOptions } from './lib/voice.js';

const PORT = Number(process.env.PORT || 3000);
const HOST = '0.0.0.0';

const app = express();
app.use(express.json({ limit: '20mb' }));

// Static assets
app.use('/projects', express.static(PROJECTS_DIR));
app.use('/templates', express.static(TEMPLATES_DIR));
app.use(express.static(path.join(ROOT, 'public')));

function handleErr(res, err) {
  const isSdkErr = Boolean(err?.body || String(err?.message || '').includes('httpMeta'));
  const normalized = isSdkErr ? formatGeminiError(err) : err;
  const status = normalized.status || normalized.statusCode || (normalized.code === 'ENOENT' ? 404 : 500);
  res.status(status).json({
    error: normalized.message || 'Internal server error',
    ...(normalized.reason ? { reason: normalized.reason } : {}),
    ...(err.blockers ? { blockers: err.blockers } : {}),
    ...(err.errors ? { errors: err.errors } : {}),
  });
}

async function buildProjectState(slug) {
  const project = await loadProject(slug);
  const hashes = await computeProjectHashes(project);
  const validationErrors = project.storyboard
    ? await validateStoryboard(project.storyboard, project)
    : [];
  const gates = evaluateProjectGates(project, hashes, validationErrors);
  return { project, hashes, validationErrors, gates };
}

// Registry metadata
app.get('/api/registry', async (_req, res) => {
  try {
    const reg = await loadRegistry();
    res.json({
      ...reg,
      geminiConfigured: isGeminiConfigured(),
      geminiModel: getGeminiModel(),
      geminiSceneModel: getGeminiSceneModel(),
      safeMarginPresets: SAFE_MARGIN_PRESETS,
      designOptions: getDesignOptions(),
      voiceOptions: getVoiceOptions(),
    });
  } catch (err) {
    handleErr(res, err);
  }
});

// Token, estimated cost, and step timing log
app.get('/api/usage', (_req, res) => {
  res.json(getUsageLog(80));
});

// List projects
app.get('/api/projects', async (_req, res) => {
  try {
    const projects = await listProjects();
    res.json({ projects });
  } catch (err) {
    handleErr(res, err);
  }
});

// Create / scaffold project
app.post('/api/projects', async (req, res) => {
  try {
    const { slug, name, theme, videoType, tagline, brief, facts } = req.body || {};
    if (!slug || !String(slug).trim()) {
      return res.status(400).json({ error: 'Project slug is required.' });
    }
    const project = await initProject(slug, { name, theme, videoType, tagline, brief, facts });
    res.status(201).json({ project });
  } catch (err) {
    handleErr(res, err);
  }
});

// Get full project + unified hash/gate statuses
app.get('/api/projects/:slug', async (req, res) => {
  try {
    const { project, gates } = await buildProjectState(req.params.slug);
    res.json({
      ...project,
      ...gates,
      bundleHash: gates.hashes.bundle_hash,
      storyboardHash: gates.hashes.storyboard_hash,
    });
  } catch (err) {
    handleErr(res, err);
  }
});

// Update brief.md / facts.md (automatically invalidates approval & marks fact-check stale)
app.put('/api/projects/:slug/docs', async (req, res) => {
  try {
    await loadProject(req.params.slug, { summaryOnly: true });
    await saveBriefAndFacts(req.params.slug, req.body || {});
    const { project, gates } = await buildProjectState(req.params.slug);
    res.json({ brief: project.brief, facts: project.facts, ...gates });
  } catch (err) {
    handleErr(res, err);
  }
});

// Upload tool snapshots (PNG/JPEG/WebP data URLs) + optional brief description
app.post('/api/projects/:slug/snapshots', async (req, res) => {
  try {
    const project = await loadProject(req.params.slug, { summaryOnly: true });
    const { description = null, snapshots = [] } = req.body || {};
    const assetsDir = path.join(project.dir, 'assets');
    await fs.mkdir(assetsDir, { recursive: true });

    const allowedMime = {
      'image/png': '.png',
      'image/jpeg': '.jpg',
      'image/webp': '.webp',
    };

    const saved = [];
    for (const item of Array.isArray(snapshots) ? snapshots.slice(0, 12) : []) {
      const dataUrl = String(item?.dataUrl || '');
      const match = dataUrl.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=\s]+)$/);
      if (!match) {
        return res.status(400).json({ error: `Unsupported snapshot format for "${item?.name || 'image'}". Use PNG, JPEG, or WebP.` });
      }
      const ext = allowedMime[match[1]];
      const rawName = String(item?.name || `snapshot-${Date.now()}${ext}`).replace(/\.[^.]+$/, '');
      const safeStem = rawName.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48)
        || `snapshot-${crypto.randomBytes(3).toString('hex')}`;
      const filename = `${safeStem}${ext}`;
      const dest = resolveSafeSubpath(assetsDir, filename);
      if (!dest) return res.status(400).json({ error: 'Invalid snapshot filename.' });

      const buf = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
      if (buf.length === 0 || buf.length > 10 * 1024 * 1024) {
        return res.status(400).json({ error: `Snapshot "${filename}" must be between 1 byte and 10 MB.` });
      }
      await fs.writeFile(dest, buf);
      saved.push({ name: filename, bytes: buf.length, url: `/projects/${encodeURIComponent(project.slug)}/assets/${encodeURIComponent(filename)}` });
    }

    if (typeof description === 'string' && description.trim()) {
      await saveBriefAndFacts(project.slug, { brief: description.trim() + '\n' });
    }

    const updated = await buildProjectState(project.slug);
    res.status(201).json({
      saved,
      brief: updated.project.brief,
      assets: updated.project.assets,
      ...updated.gates,
    });
  } catch (err) {
    handleErr(res, err);
  }
});

// Update brand.json (automatically invalidates approval)
app.put('/api/projects/:slug/brand', async (req, res) => {
  try {
    await loadProject(req.params.slug, { summaryOnly: true });
    await saveBrand(req.params.slug, req.body || {});
    const { project, gates } = await buildProjectState(req.params.slug);
    res.json({ brand: project.brand, ...gates });
  } catch (err) {
    handleErr(res, err);
  }
});

// Save & validate storyboard.json
app.put('/api/projects/:slug/storyboard', async (req, res) => {
  try {
    const project = await loadProject(req.params.slug);
    const sb = req.body?.storyboard ?? req.body;
    const errors = await validateStoryboard(sb, project);
    await saveStoryboardFile(project.slug, sb);
    const { gates } = await buildProjectState(project.slug);
    res.json({
      saved: true,
      storyboard: sb,
      errors,
      valid: errors.length === 0,
      ...gates,
    });
  } catch (err) {
    handleErr(res, err);
  }
});

// Deterministic validation
app.post('/api/projects/:slug/validate', async (req, res) => {
  try {
    const project = await loadProject(req.params.slug);
    const sb = req.body?.storyboard || project.storyboard;
    if (!sb) {
      return res.status(400).json({ error: 'No storyboard found to validate.' });
    }
    const errors = await validateStoryboard(sb, project);
    res.json({ valid: errors.length === 0, errors });
  } catch (err) {
    handleErr(res, err);
  }
});

// Strict Approval Gate: requires zero validation errors AND fresh passing fact-check
app.post('/api/projects/:slug/approve', async (req, res) => {
  try {
    const { project, hashes, gates } = await buildProjectState(req.params.slug);
    if (!gates.canApprove) {
      return res.status(409).json({
        error: `Approval blocked: ${gates.approveBlockers.join(' ')}`,
        blockers: gates.approveBlockers,
        factCheckStatus: gates.factCheckStatus,
        sceneQaStatus: gates.sceneQaStatus,
        blockingVisualErrors: gates.blockingVisualErrors,
        validationErrors: gates.validationErrors,
      });
    }
    const approval = {
      approved: true,
      bundle_hash: hashes.bundle_hash,
      storyboard_hash: hashes.storyboard_hash,
      facts_hash: hashes.facts_hash,
      brand_hash: hashes.brand_hash,
      assets_hash: hashes.assets_hash,
      scenes_hash: hashes.scenes_hash,
      voice_hash: hashes.voice_hash,
      words_hash: hashes.words_hash,
      timeline_hash: hashes.timeline_hash,
      scenes: project.storyboard.scenes.length,
      approved_at: new Date().toISOString(),
    };
    await saveApprovalFile(project.slug, approval);
    res.json({ approval, isApproved: true, approvalStatus: 'approved', bundleHash: hashes.bundle_hash });
  } catch (err) {
    handleErr(res, err);
  }
});

// Step 1: Generate storyboard with Gemini Flash
app.post('/api/projects/:slug/storyboard/generate', async (req, res) => {
  try {
    const project = await loadProject(req.params.slug);
    const result = await generateStoryboard(project, {
      videoType: req.body?.videoType || null,
    });
    const { gates } = await buildProjectState(project.slug);
    res.json({ ...result, ...gates });
  } catch (err) {
    handleErr(res, err);
  }
});

// Step 2: Fact-check ALL viewer-facing text against facts.md
app.post('/api/projects/:slug/storyboard/fact-check', async (req, res) => {
  try {
    const project = await loadProject(req.params.slug);
    const sb = req.body?.storyboard || project.storyboard;
    if (!sb) {
      return res.status(400).json({ error: 'No storyboard.json found to fact-check.' });
    }
    const result = await factCheckStoryboard(project, sb);
    const { gates } = await buildProjectState(project.slug);
    res.json({ ...result, ...gates });
  } catch (err) {
    handleErr(res, err);
  }
});

// Step 3a: Voice synthesis
app.post('/api/projects/:slug/voice', async (req, res) => {
  try {
    const started = Date.now();
    const project = await loadProject(req.params.slug);
    if (!project.storyboard) return res.status(400).json({ error: 'Missing storyboard.json.' });
    const body = req.body || {};
    const brandVoice = project.brand?.voice || {};
    const voiceOpts = {
      provider: body.provider || null,
      force: Boolean(body.force),
      model: body.model ?? brandVoice.model ?? null,
      voice: body.voice ?? brandVoice.voice ?? null,
      stylePreset: body.stylePreset ?? brandVoice.stylePreset ?? null,
      style: body.style !== undefined ? body.style : brandVoice.style,
      language: body.language ?? brandVoice.language ?? null,
    };
    const voices = await generateVoices(project, project.storyboard, voiceOpts);
    const hasGeneratedNonGemini = voices.some((v) => !v.cached && v.provider !== 'gemini' && v.provider !== 'speko');
    if (hasGeneratedNonGemini || voices.every((v) => v.cached)) {
      logStepUsage({
        step: 'voice',
        model: voices[0]?.model || voices[0]?.provider || 'local',
        durationMs: Date.now() - started,
        meta: { count: voices.length, cached: voices.filter((v) => v.cached).length },
      });
    }
    const { gates } = await buildProjectState(project.slug);
    res.json({ voices, ...gates });
  } catch (err) {
    handleErr(res, err);
  }
});

// Step 3b: Word timing & timeline (strict whole-word cue validation)
app.post('/api/projects/:slug/timing', async (req, res) => {
  try {
    const started = Date.now();
    const project = await loadProject(req.params.slug);
    if (!project.storyboard) return res.status(400).json({ error: 'Missing storyboard.json.' });
    const result = await buildTimingAndTimeline(project, project.storyboard, {
      preferGeminiTranscribe: Boolean(req.body?.preferGeminiTranscribe),
    });
    logStepUsage({ step: 'timing', model: result.timeline.aligners?.join(',') || 'energy', durationMs: Date.now() - started });
    const { gates } = await buildProjectState(project.slug);
    res.json({
      wordsCount: result.words.length,
      timeline: result.timeline,
      ...gates,
    });
  } catch (err) {
    handleErr(res, err);
  }
});

// Step 3c: Synthesize music + SFX + voice ducking -> mix.wav
app.post('/api/projects/:slug/audio', async (req, res) => {
  try {
    const started = Date.now();
    const project = await loadProject(req.params.slug);
    if (!project.timeline) return res.status(400).json({ error: 'Missing timeline.json. Run timing first.' });
    const result = await buildAudioMix(project, project.timeline, project.words || []);
    logStepUsage({ step: 'audio_mix', model: 'local', durationMs: Date.now() - started });
    res.json({
      ...result,
      mixUrl: `/projects/${encodeURIComponent(project.slug)}/mix.wav`,
    });
  } catch (err) {
    handleErr(res, err);
  }
});

// Step 4: Generate custom per-scene HTML/CSS/JS modules + automated QA retry loop
app.post('/api/projects/:slug/scenes/generate', async (req, res) => {
  try {
    const project = await loadProject(req.params.slug);
    const report = await generateCustomScenes(project, {
      maxRetries: Number(req.body?.maxRetries || 3),
      sceneIndices: Array.isArray(req.body?.sceneIndices) ? req.body.sceneIndices : null,
      skipVisualJudge: Boolean(req.body?.skipVisualJudge),
      safeMarginPreset: req.body?.safeMarginPreset || null,
    });
    const { gates } = await buildProjectState(project.slug);
    res.json({ report, usage: getUsageLog(20), ...gates });
  } catch (err) {
    handleErr(res, err);
  }
});

// Step 8: Regenerate & recheck ONLY ONE scene based on user feedback (e.g. "headline too small")
app.post('/api/projects/:slug/scenes/:idx/feedback', async (req, res) => {
  try {
    const project = await loadProject(req.params.slug);
    const report = await regenerateSingleScene(project, Number(req.params.idx), req.body?.feedback, {
      maxRetries: Number(req.body?.maxRetries || 3),
      skipVisualJudge: Boolean(req.body?.skipVisualJudge),
      safeMarginPreset: req.body?.safeMarginPreset || null,
    });
    const { gates } = await buildProjectState(project.slug);
    res.json({ report, usage: getUsageLog(20), ...gates });
  } catch (err) {
    handleErr(res, err);
  }
});

// Step 5–6: Render stills + run automated DOM/contrast/overflow/collision/asset/error QA
app.post('/api/projects/:slug/qa', async (req, res) => {
  try {
    const started = Date.now();
    const project = await loadProject(req.params.slug);
    const result = await checkSceneInBrowser(project, {
      sceneIdx: req.body?.sceneIdx !== undefined ? Number(req.body.sceneIdx) : null,
      useCustomScenes: req.body?.mode !== 'template',
      safeMarginPreset: req.body?.safeMarginPreset || null,
    });
    logStepUsage({ step: 'qa_dom', model: 'local', durationMs: Date.now() - started });
    res.json({
      ok: result.ok,
      issues: result.issues,
      stillsCount: result.stills.length,
      stills: result.stills.map(({ base64: _b, ...rest }) => ({
        ...rest,
        url: `/projects/${encodeURIComponent(project.slug)}/previews/qa/${encodeURIComponent(rest.filename)}`,
      })),
    });
  } catch (err) {
    handleErr(res, err);
  }
});

// Step 5: Render preview stills at start, each cue, busiest, transition, and end of every scene
app.post('/api/projects/:slug/render', async (req, res) => {
  try {
    const started = Date.now();
    const project = await loadProject(req.params.slug);
    const result = await renderPreviewStills(project, {
      useCustomScenes: req.body?.mode !== 'template',
      themeOverride: req.body?.theme || null,
      seed: req.body?.seed || null,
    });
    logStepUsage({ step: 'render_stills', model: 'local', durationMs: Date.now() - started });
    res.json({
      stillsCount: result.stills.length,
      stills: result.stills.map((s) => ({
        ...s,
        url: `/projects/${encodeURIComponent(project.slug)}/previews/${encodeURIComponent(s.filename)}`,
      })),
      pageErrors: result.pageErrors,
      consoleErrors: result.consoleErrors,
    });
  } catch (err) {
    handleErr(res, err);
  }
});

// Step 9: Export MP4 (STRICT approval + fact-check + visual QA + bundle-hash gate)
app.post('/api/projects/:slug/export', async (req, res) => {
  try {
    const project = await loadProject(req.params.slug);
    const result = await exportProjectVideo(project, {
      useCustomScenes: req.body?.mode !== 'template',
      themeOverride: req.body?.theme || null,
      seed: req.body?.seed || null,
      safeMarginPreset: req.body?.safeMarginPreset || null,
      forceRerender: Boolean(req.body?.forceRerender),
    });
    res.json(result);
  } catch (err) {
    handleErr(res, err);
  }
});

// Live bundled 9:16 stage HTML
app.get('/api/projects/:slug/stage', async (req, res) => {
  try {
    const project = await loadProject(req.params.slug);
    const themeOverride = req.query.theme ? String(req.query.theme) : null;
    const seed = req.query.seed !== undefined && req.query.seed !== '' ? String(req.query.seed) : null;
    const randomize = req.query.randomize === '1' || req.query.randomize === 'true';
    const useCustomScenes = req.query.mode !== 'template';
    const safeMarginPreset = req.query.safeMargins ? String(req.query.safeMargins) : null;
    const designOverride = {};
    for (const k of ['palette', 'bgMode', 'capMode', 'wipeMode', 'fontPair', 'cardStyle', 'accent']) {
      if (req.query[k] && String(req.query[k]).trim()) designOverride[k] = String(req.query[k]).trim();
    }
    const { html } = await buildStageHtml(project, {
      themeOverride,
      seed,
      randomize,
      useCustomScenes,
      safeMarginPreset,
      designOverride: Object.keys(designOverride).length ? designOverride : null,
      sandbox: true,
      strictCues: req.query.strict !== '0',
    });
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.send(html);
  } catch (err) {
    handleErr(res, err);
  }
});

// SPA fallback
app.get('*', (req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'API route not found.' });
  }
  res.sendFile(path.join(ROOT, 'public', 'index.html'));
});

app.listen(PORT, HOST, () => {
  console.log(`BriefReel Studio running at http://${HOST}:${PORT}`);
});
