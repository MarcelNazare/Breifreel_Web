/**
 * Gemini Flash custom scene generator with automated static/DOM/visual QA loop.
 * Retries up to 3 times with failure feedback + code + stills, then falls back cleanly
 * to the existing template for that scene and records the exact reason.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { collectSceneCues, findCueTimestamp } from './cues.js';
import { generateDesign } from './design.js';
import { callGemini, getGeminiSceneModel, isGeminiConfigured } from './gemini.js';
import { computeProjectHashes } from './hash.js';
import { loadRegistry, removeSceneCode, saveSceneCode, saveSceneQaFile, TEMPLATES_DIR } from './project.js';
import { auditSceneCode, checkSceneInBrowser, judgeStillsWithGemini } from './qa.js';
import { resolveSafeMargins } from './stage.js';

function stripCodeFences(text) {
  let s = String(text || '').trim();
  if (s.startsWith('```')) {
    s = s.replace(/^```(?:js|javascript)?\s*/i, '').replace(/\s*```$/, '');
  }
  return s.trim();
}

async function pickTwoExampleTemplates(templateName) {
  const reg = await loadRegistry();
  const templates = reg.templates || {};
  const names = Object.keys(templates);
  const primary = templates[templateName] ? templateName : names[0];
  const secondary = names.find((n) => n !== primary && n !== 'reframe') || names[1] || primary;

  const out = [];
  for (const name of [primary, secondary]) {
    const code = await fs.readFile(path.join(TEMPLATES_DIR, templates[name].file), 'utf-8');
    out.push({ name, code });
  }
  return out;
}

function buildScenePrompt({
  sceneIdx,
  sc,
  prevScene = null,
  nextScene = null,
  brand,
  design,
  safeMargins,
  words,
  examples,
  prevCode = null,
  failures = null,
  userFeedback = null,
}) {
  const cueMap = {};
  for (const c of collectSceneCues(sc)) {
    cueMap[c.key] = { word: c.word, t: findCueTimestamp(words, sceneIdx, c.word) };
  }

  const neighbourLines = [];
  if (prevScene) neighbourLines.push(`Previous scene (${sceneIdx}): template="${prevScene.template}", headline="${prevScene.headline || ''}" — choose a visibly DIFFERENT layout & focal structure.`);
  if (nextScene) neighbourLines.push(`Next scene (${sceneIdx + 2}): template="${nextScene.template}", headline="${nextScene.headline || ''}" — keep composition distinct.`);

  const feedbackBlock = userFeedback
    ? `\n\nUSER FEEDBACK FOR THIS SCENE (ADDRESS FIRST):\n- ${userFeedback}`
    : '';

  const retryBlock = (prevCode && failures?.length)
    ? `\n\nYOUR PREVIOUS CODE FAILED QA. FIX ALL OF THESE ISSUES:\n- ${failures.join('\n- ')}\n\nPREVIOUS CODE:\n${prevCode}`
    : (prevCode && userFeedback ? `\n\nCURRENT SCENE CODE TO REVISE:\n${prevCode}` : '');

  return `You are a senior motion graphics engineer writing ONE custom 9:16 scene module for BriefReel.

OUTPUT FORMAT:
Return pure JavaScript ONLY (no markdown fences, no commentary). It must register via:
window.BR.registerCustom(${sceneIdx}, {
  build(ctx) { ... return { flashTimes: [] }; },
  render(T, localT, ctx) { ... }
});

SCENE INDEX: ${sceneIdx} (1-based scene ${sceneIdx + 1})
${neighbourLines.length ? `NEIGHBOURING SCENE VARIETY:\n${neighbourLines.join('\n')}\n` : ''}
SCENE DATA (ctx.sc — ALL visible words and numbers MUST come dynamically from ctx.sc or ctx.brand, NEVER hardcoded):
${JSON.stringify(sc, null, 2)}

RESOLVED CUE TIMESTAMPS:
${JSON.stringify(cueMap, null, 2)}

DESIGN TOKENS (ctx.colors / ctx.theme / ctx.design):
${JSON.stringify({ colors: design.colors, bgMode: design.bgMode, polarity: design.polarity, fontDisplay: design.fontDisplay, fontBody: design.fontBody, cardRadius: design.cardRadius }, null, 2)}

CANVAS & SAFE MARGINS (ctx.safe — preset: ${safeMargins.preset || 'default'}):
- Canvas: 1080 x 1920 px
- Safe content area (keep clear of TikTok/Reels/Shorts buttons & chrome): x=${safeMargins.left}..${safeMargins.right}, y=${safeMargins.top}..${safeMargins.bottom}
- Bottom caption zone (KEEP CLEAR): y=${safeMargins.captionTop}..${safeMargins.captionBottom}

HARD RULES:
1. Each frame depends ONLY on T (no setTimeout, setInterval, requestAnimationFrame, Date.now, new Date, performance.now, Math.random).
2. NO CSS animations, @keyframes, or CSS transitions.
3. NO fetch, XMLHttpRequest, WebSocket, storage, eval, or external URLs. Only use ctx.sc.asset_uri if present.
4. ALL on-screen text and numbers MUST come from ctx.sc / ctx.brand using window.BR.esc(). Do not invent or hardcode claims/copy/stats.
5. Keep all visible text >= 36px, high contrast, inside x=${safeMargins.left}..${safeMargins.right} and y=${safeMargins.top}..${safeMargins.bottom}. Use window.BR.fitSize() to prevent overflow.
6. Use window.BR.wordTime(ctx.idx, keyword) only for whole-word cues that exist in cueMap above.

EXAMPLE TEMPLATE 1 (${examples[0].name}):
${examples[0].code}

EXAMPLE TEMPLATE 2 (${examples[1].name}):
${examples[1].code}${feedbackBlock}${retryBlock}`;
}

export async function generateCustomScenes(project, options = {}) {
  const {
    maxRetries = 3,
    sceneIndices = null,
    skipVisualJudge = false,
    safeMarginPreset = null,
    userFeedbackMap = {},
  } = options;

  if (!isGeminiConfigured()) {
    const err = new Error('GEMINI_API_KEY is not configured. Set it in your environment to generate custom scenes.');
    err.status = 503;
    throw err;
  }

  const scenes = project.timeline?.scenes || [];
  if (scenes.length === 0) {
    const err = new Error('Missing timeline.json. Run timing before generating custom scenes.');
    err.status = 400;
    throw err;
  }
  const words = project.words || [];
  const design = generateDesign(project.slug, project.brand || {}, { numScenes: scenes.length });
  const safeMargins = resolveSafeMargins(project.brand || {}, safeMarginPreset);
  const targets = sceneIndices ? sceneIndices : scenes.map((_, i) => i);
  const sceneModel = getGeminiSceneModel();

  // Preserve previous scene QA entries when regenerating only a subset of scenes
  const existingMap = new Map();
  for (const prev of project.sceneQa?.scenes || []) {
    existingMap.set(prev.index, prev);
  }

  for (const idx of targets) {
    const sc = scenes[idx];
    const prevScene = idx > 0 ? scenes[idx - 1] : null;
    const nextScene = idx < scenes.length - 1 ? scenes[idx + 1] : null;
    const filename = `s${idx + 1}.js`;
    const examples = await pickTwoExampleTemplates(sc.template);
    const userFeedback = userFeedbackMap[idx] || null;

    // Seed previous code when revising one scene from user feedback
    let lastCode = null;
    if (userFeedback) {
      try {
        lastCode = await fs.readFile(path.join(project.dir, 'scenes', filename), 'utf-8');
      } catch {
        lastCode = null;
      }
    }
    let lastFailures = [];
    let lastStills = [];
    let accepted = false;
    let attemptsUsed = 0;

    for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
      attemptsUsed = attempt;
      const prompt = buildScenePrompt({
        sceneIdx: idx,
        sc,
        prevScene,
        nextScene,
        brand: project.brand || {},
        design,
        safeMargins,
        words,
        examples,
        prevCode: lastCode,
        failures: lastFailures,
        userFeedback,
      });

      const images = (attempt > 1 && lastStills.length > 0)
        ? lastStills.slice(0, 4).map((s) => ({ base64: s.base64, mimeType: 'image/png' }))
        : [];

      const raw = await callGemini({
        prompt,
        images,
        jsonMode: false,
        model: sceneModel,
        step: `scene_gen_s${idx + 1}_try${attempt}`,
      });
      const code = stripCodeFences(raw);
      lastCode = code;

      // Step 1: Static security/determinism/hardcoded-copy audit
      const staticErrors = auditSceneCode(code, sc, project.brand || {});
      if (staticErrors.length > 0) {
        lastFailures = staticErrors;
        lastStills = [];
        continue;
      }

      // Step 2: Headless Playwright render + DOM/overflow/collision/contrast/asset/error checks
      const domQa = await checkSceneInBrowser(project, {
        sceneIdx: idx,
        sceneOverrideCode: code,
        useCustomScenes: true,
        safeMarginPreset,
        outputDir: path.join(project.dir, 'previews', `qa_s${idx + 1}`),
      });
      lastStills = domQa.stills;

      if (!domQa.ok) {
        lastFailures = domQa.issues.map((i) => `${i.label} (${i.t.toFixed(2)}s): ${i.problem}`);
        continue;
      }

      // Step 3: Gemini Flash visual QA judgment
      let visualQa = { skipped: true, ok: true, scores: null, issues: [] };
      if (!skipVisualJudge) {
        visualQa = await judgeStillsWithGemini(domQa.stills, { index: idx, template: sc.template, safeMargins });
        if (!visualQa.ok) {
          lastFailures = visualQa.issues.map((i) => `${i.frame}: ${i.problem} (fix: ${i.fix})`);
          continue;
        }
      }

      // Passed all checks — persist custom scene
      await saveSceneCode(project.slug, filename, code);
      existingMap.set(idx, {
        scene: idx + 1,
        index: idx,
        template: sc.template,
        model: sceneModel,
        source: 'custom',
        file: `scenes/${filename}`,
        attempts: attempt,
        userFeedback: userFeedback || null,
        visualScores: visualQa.scores,
        issues: [],
      });
      accepted = true;
      break;
    }

    if (!accepted) {
      // Fall back cleanly to the existing template and remove failed custom code
      await removeSceneCode(project.slug, filename);
      existingMap.set(idx, {
        scene: idx + 1,
        index: idx,
        template: sc.template,
        model: sceneModel,
        source: 'template_fallback',
        file: null,
        attempts: attemptsUsed,
        userFeedback: userFeedback || null,
        issues: lastFailures,
        reason: `Fell back to existing '${sc.template}' template after ${attemptsUsed} failed attempts.`,
      });
    }
  }

  const reportScenes = [...existingMap.values()].sort((a, b) => a.index - b.index);
  const updatedHashes = await computeProjectHashes(project);
  const qaReport = {
    ok: reportScenes.every((s) => s.source === 'template_fallback' || s.issues.length === 0),
    generated_at: new Date().toISOString(),
    model: sceneModel,
    safe_margin_preset: safeMargins.preset || 'default',
    bundle_hash: updatedHashes.bundle_hash,
    scenes_hash: updatedHashes.scenes_hash,
    scenes: reportScenes,
  };
  await saveSceneQaFile(project.slug, qaReport);
  return qaReport;
}

/**
 * Regenerate and recheck ONLY one scene using user feedback (e.g. "headline too small").
 */
export async function regenerateSingleScene(project, sceneIdx, feedback, options = {}) {
  const idx = Number(sceneIdx);
  if (!Number.isInteger(idx) || idx < 0) {
    const err = new Error(`Invalid scene index: ${sceneIdx}`);
    err.status = 400;
    throw err;
  }
  const cleanFeedback = String(feedback || '').trim();
  if (!cleanFeedback) {
    const err = new Error('Please provide brief feedback for this scene (e.g. "headline too small").');
    err.status = 400;
    throw err;
  }
  return generateCustomScenes(project, {
    ...options,
    sceneIndices: [idx],
    userFeedbackMap: { [idx]: cleanFeedback },
  });
}
