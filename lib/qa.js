/**
 * Automated scene QA checks:
 * 1. Static code audit (determinism, no timers/CSS animations/network/randomness, no hardcoded copy bypassing storyboard).
 * 2. Headless Playwright DOM & computed-style checks (overflow, off-canvas, caption collisions, small text, low contrast, missing assets, console errors).
 * 3. Optional Gemini Flash visual review of rendered stills (layout, hierarchy, readability, variety).
 */
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { callGemini, extractJson, isGeminiConfigured } from './gemini.js';
import { buildSceneSamplePoints, launchBrowser } from './render.js';
import { resolveSafeSubpath } from './project.js';
import { buildStageHtml } from './stage.js';

const FORBIDDEN_PATTERNS = [
  { regex: /\b(setTimeout|setInterval|requestAnimationFrame|queueMicrotask)\b/, msg: 'Timers/rAF forbidden — frame must depend only on T.' },
  { regex: /\b(Date\.now|new\s+Date|performance\.now)\b/, msg: 'Clock/date calls forbidden — frame must depend only on T.' },
  { regex: /\bMath\.random\b/, msg: 'Unseeded Math.random() forbidden — frame must be deterministic.' },
  { regex: /@keyframes\b|animation\s*:/i, msg: 'CSS animations/keyframes forbidden — animate from T in render().' },
  { regex: /transition\s*:/i, msg: 'CSS transitions forbidden — animate from T in render().' },
  { regex: /\b(fetch|XMLHttpRequest|WebSocket|EventSource|navigator\.sendBeacon)\b/, msg: 'Network calls forbidden in sandboxed scene code.' },
  { regex: /\b(localStorage|sessionStorage|indexedDB|document\.cookie)\b/, msg: 'Storage/cookie access forbidden in scene code.' },
  { regex: /\b(window\.open|window\.parent|window\.top|location\.href|eval|new\s+Function)\b/, msg: 'Unsafe browser/eval APIs forbidden in scene code.' },
];

/**
 * Collect allowed words from storyboard scene & brand so hardcoded-text check knows what is fact-checked.
 */
function buildAllowedWordSet(sc, brand = {}) {
  const tokens = new Set(['svg', 'path', 'rect', 'circle', 'div', 'span', 'px', 'em', 'rem', 'vh', 'vw', 'rgb', 'rgba', 'hsl', 'linear', 'radial', 'gradient', 'solid', 'dashed', 'none', 'auto', 'flex', 'grid', 'center', 'left', 'right', 'top', 'bottom', 'block', 'static', 'absolute', 'relative', 'hidden', 'visible', 'nowrap', 'normal', 'bold', 'sans', 'serif', 'mono', 'scale', 'translate', 'translatex', 'translatey', 'rotate', 'skew', 'skewy', 'perspective', 'opacity', 'transform', 'border', 'radius', 'color', 'background', 'font', 'width', 'height', 'padding', 'margin', 'display', 'text', 'align', 'line', 'letter', 'spacing', 'box', 'shadow', 'overflow', 'ellipsis', 'cover', 'contain', 'card', 'chip', 'big', 'lm', 'sc', 'cs', 'var', 'true', 'false']);
  const harvest = (val) => {
    if (typeof val === 'string') {
      for (const w of val.toLowerCase().split(/[^a-z0-9]+/)) {
        if (w) tokens.add(w);
      }
    } else if (Array.isArray(val)) {
      val.forEach(harvest);
    } else if (val && typeof val === 'object') {
      Object.values(val).forEach(harvest);
    }
  };
  harvest(sc);
  harvest(brand.name);
  harvest(brand.tagline);
  harvest(brand.logo_text);
  return tokens;
}

export function auditSceneCode(code, sc = {}, brand = {}) {
  const errors = [];
  if (!code || typeof code !== 'string') {
    return ['Scene code is empty.'];
  }
  if (!/window\.BR\.registerCustom\s*\(/.test(code)) {
    errors.push('Scene code must call window.BR.registerCustom(idx, { build, render }).');
  }
  if (!/\bbuild\s*\(/.test(code) || !/\brender\s*\(/.test(code)) {
    errors.push('Scene code must implement both build(ctx) and render(T, localT, ctx).');
  }
  for (const rule of FORBIDDEN_PATTERNS) {
    if (rule.regex.test(code)) {
      errors.push(rule.msg);
    }
  }

  // Flag suspicious hardcoded visible HTML text nodes not backed by sc/brand expressions
  const allowed = buildAllowedWordSet(sc, brand);
  const literalTextMatches = code.match(/>([^<>${}\n]{4,})</g) || [];
  const suspicious = [];
  for (const raw of literalTextMatches) {
    let inner = raw.slice(1, -1).trim();
    if (!inner) continue;
    // Remove dynamic JS string concatenations referencing storyboard/brand/escape helpers
    inner = inner
      .replace(/['"`]\s*\+\s*(?:window\.BR\.esc\s*\([^)]*\)|ctx\.(?:sc|brand|cs|pal)(?:\.[A-Za-z0-9_[\]]+)*)\s*\+\s*['"`]/g, ' ')
      .replace(/['"`]\s*\+\s*(?:window\.BR\.esc\s*\([^)]*\)|ctx\.(?:sc|brand|cs|pal)(?:\.[A-Za-z0-9_[\]]+)*)/g, ' ')
      .replace(/(?:window\.BR\.esc\s*\([^)]*\)|ctx\.(?:sc|brand|cs|pal)(?:\.[A-Za-z0-9_[\]]+)*)\s*\+\s*['"`]/g, ' ')
      .trim();
    if (!inner || /^[\s•·→←↑↓✓✕★☆●◆■▲▼\-–—_.,:;!?/\\|()[\]]+$/.test(inner)) continue;
    const words = inner.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 2);
    const unknown = words.filter((w) => !allowed.has(w) && !/^\d{1,2}$/.test(w));
    if (unknown.length >= 2 || /\d{3,}|%|\$\d+/.test(inner)) {
      suspicious.push(inner.slice(0, 60));
    }
  }
  if (suspicious.length > 0) {
    errors.push(`Hardcoded viewer-facing text detected (read all text/numbers from ctx.sc instead): ${suspicious.slice(0, 3).map((s) => `"${s}"`).join(', ')}`);
  }

  return errors;
}

async function startTempServer(project, html) {
  const assetsDir = path.join(project.dir, 'assets');
  const mimeMap = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml' };
  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url || '/', 'http://127.0.0.1');
    if (u.pathname === '/__stage__.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }
    if (u.pathname.startsWith('/assets/')) {
      const target = resolveSafeSubpath(assetsDir, decodeURIComponent(u.pathname.slice(8)));
      if (!target) { res.writeHead(403); res.end(); return; }
      try {
        const buf = await fs.readFile(target);
        res.writeHead(200, { 'Content-Type': mimeMap[path.extname(target).toLowerCase()] || 'application/octet-stream' });
        res.end(buf);
      } catch {
        res.writeHead(404); res.end();
      }
      return;
    }
    res.writeHead(404); res.end();
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  return { origin, url: `${origin}/__stage__.html`, assetBaseUrl: `${origin}/assets`, close: () => new Promise((r) => server.close(r)) };
}

/**
 * Render stills for one scene (or all scenes) and run automated DOM/style/contrast/asset/error checks.
 */
export async function checkSceneInBrowser(project, options = {}) {
  const {
    sceneIdx = null,
    sceneOverrideCode = null,
    useCustomScenes = true,
    safeMarginPreset = null,
    outputDir = path.join(project.dir, 'previews', 'qa'),
  } = options;

  await fs.mkdir(outputDir, { recursive: true });
  const built = await buildStageHtml(project, {
    useCustomScenes,
    sandbox: true,
    strictCues: true,
    includeBridge: false,
    assetBaseUrl: '/assets',
    sceneOverrideCode,
    sceneOverrideIdx: sceneIdx,
    safeMarginPreset,
  });

  const server = await startTempServer(project, built.html);
  const browser = await launchBrowser();
  const issues = [];
  const stills = [];
  const pageErrors = [];
  const consoleErrors = [];

  try {
    const context = await browser.newContext({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    await page.route('**/*', (route) => {
      const url = route.request().url();
      if (url.startsWith(server.origin) || url.startsWith('data:')) return route.continue();
      return route.abort('blockedbyclient');
    });
    page.on('pageerror', (e) => pageErrors.push(String(e.message || e)));
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });

    await page.goto(server.url, { waitUntil: 'load' });
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all([...document.images].map((img) =>
        img.complete ? Promise.resolve() : new Promise((r) => {
          img.addEventListener('load', r, { once: true });
          img.addEventListener('error', r, { once: true });
        })
      ));
    });

    const allSamples = buildSceneSamplePoints(built.timeline, project.words || []);
    const targetSamples = sceneIdx !== null ? allSamples.filter((s) => s.sceneIdx === sceneIdx) : allSamples;

    const safeMargins = built.safeMargins || { left: 60, right: 1020, top: 120, bottom: 1450, captionTop: 1485, captionBottom: 1840 };

    for (let i = 0; i < targetSamples.length; i += 1) {
      const s = targetSamples[i];
      await page.evaluate((t) => window.render(t), s.t);
      const report = await page.evaluate(({ activeIdx, isTransition, margins }) => {
        const scEl = document.getElementById(`sc_${activeIdx}`);
        if (!scEl) return { findings: [`Missing scene container #sc_${activeIdx}`] };
        const findings = [];

        const parseColor = (str) => {
          const m = String(str || '').match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([0-9.]+))?\)/);
          if (!m) return null;
          return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a: m[4] === undefined ? 1 : Number(m[4]) };
        };
        const lum = ({ r, g, b }) => {
          const f = (c) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
          return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
        };
        const contrastRatio = (c1, c2) => {
          const l1 = lum(c1);
          const l2 = lum(c2);
          return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
        };
        const effectiveBg = (node) => {
          let cur = node;
          while (cur && cur !== document.documentElement) {
            const bg = parseColor(getComputedStyle(cur).backgroundColor);
            if (bg && bg.a > 0.65) return bg;
            cur = cur.parentElement;
          }
          return parseColor(getComputedStyle(document.body).backgroundColor) || { r: 6, g: 6, b: 7, a: 1 };
        };

        const nodes = [...scEl.querySelectorAll('*')];
        for (const el of nodes) {
          const cs = getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden') continue;
          const opacity = Number(cs.opacity);
          if (el.tagName === 'IMG') {
            if (!el.complete || el.naturalWidth === 0) {
              findings.push(`Missing/broken image asset: ${el.getAttribute('src')}`);
            }
            continue;
          }

          // Skip elements still animating in/out (transition frames, low opacity, or marked data-animating)
          if (isTransition || opacity < 0.85 || el.dataset?.animating === 'true') continue;

          const rect = el.getBoundingClientRect();
          if (rect.width < 2 || rect.height < 2) continue;

          const hasDirectText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 0);
          if (!hasDirectText) continue;

          const text = el.textContent.trim().slice(0, 40);
          const fontSize = parseFloat(cs.fontSize) || 0;

          if (fontSize > 0 && fontSize < 36) {
            findings.push(`Small text (${fontSize.toFixed(0)}px < 36px): "${text}"`);
          }
          if (rect.left < -12 || rect.right > 1092 || rect.top < -12 || rect.bottom > 1932) {
            findings.push(`Off-canvas text (${Math.round(rect.left)},${Math.round(rect.top)}..${Math.round(rect.right)},${Math.round(rect.bottom)}): "${text}"`);
          }
          if (rect.bottom > margins.captionTop - 10 && rect.top < margins.captionBottom) {
            findings.push(`Caption-zone collision (bottom=${Math.round(rect.bottom)}px > ${margins.captionTop - 10}px): "${text}"`);
          }
          if (margins.preset && margins.preset !== 'default' && rect.right > margins.right + 12) {
            findings.push(`Right UI safe-margin intrusion (right=${Math.round(rect.right)}px > ${margins.right}px for ${margins.preset}): "${text}"`);
          }
          if (el.scrollWidth > el.clientWidth + 6 && cs.overflow !== 'visible' && el.clientWidth > 20) {
            findings.push(`Text horizontal overflow (${el.scrollWidth}px > ${el.clientWidth}px): "${text}"`);
          }
          if (el.scrollHeight > el.clientHeight + 8 && cs.overflow !== 'visible' && el.clientHeight > 20) {
            findings.push(`Text vertical overflow (${el.scrollHeight}px > ${el.clientHeight}px): "${text}"`);
          }
          const fg = parseColor(cs.color);
          const bg = effectiveBg(el);
          if (fg && bg) {
            const ratio = contrastRatio(fg, bg);
            const minRatio = fontSize >= 42 ? 2.6 : 3.5;
            if (ratio < minRatio) {
              findings.push(`Low contrast (${ratio.toFixed(2)}:1 < ${minRatio}:1): "${text}"`);
            }
          }
        }
        return { findings: findings.slice(0, 12) };
      }, { activeIdx: s.sceneIdx, isTransition: Boolean(s.isTransition), margins: safeMargins });

      const fname = `qa_s${s.sceneIdx + 1}_${s.label}_${s.t.toFixed(2)}s.png`;
      const outPath = path.join(outputDir, fname);
      const buf = await page.screenshot({ type: 'png', animations: 'disabled' });
      await fs.writeFile(outPath, buf);
      stills.push({ ...s, filename: fname, path: outPath, base64: buf.toString('base64') });

      for (const f of report.findings || []) {
        issues.push({ sceneIdx: s.sceneIdx, label: s.label, t: s.t, problem: f });
      }
    }
    await context.close();
  } finally {
    await browser.close();
    await server.close();
  }

  for (const e of pageErrors) issues.push({ sceneIdx: sceneIdx ?? -1, label: 'runtime', t: 0, problem: `Page error: ${e}` });
  for (const e of consoleErrors) issues.push({ sceneIdx: sceneIdx ?? -1, label: 'console', t: 0, problem: `Console error: ${e}` });

  return {
    ok: issues.length === 0,
    issues,
    stills,
    pageErrors,
    consoleErrors,
  };
}

const VISUAL_QA_SCHEMA = {
  type: 'object',
  properties: {
    ok: { type: 'boolean' },
    scores: {
      type: 'object',
      properties: {
        layout: { type: 'integer' },
        hierarchy: { type: 'integer' },
        readability: { type: 'integer' },
        variety: { type: 'integer' },
      },
      required: ['layout', 'hierarchy', 'readability', 'variety'],
    },
    issues: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          frame: { type: 'string' },
          problem: { type: 'string' },
          fix: { type: 'string' },
        },
        required: ['frame', 'problem', 'fix'],
      },
    },
  },
  required: ['ok', 'scores', 'issues'],
};

/**
 * Send rendered stills to Gemini Flash to evaluate layout, hierarchy, readability, and variety.
 */
export async function judgeStillsWithGemini(stills, sceneMeta = {}) {
  if (!isGeminiConfigured()) {
    return { skipped: true, ok: true, scores: null, issues: [] };
  }
  const sampleStills = stills.slice(0, 6);
  const frameLabels = sampleStills.map((s) => `${s.label} @ ${s.t.toFixed(2)}s`).join(', ');
  const m = sceneMeta.safeMargins || { left: 60, right: 1020, top: 120, bottom: 1450, captionTop: 1485, captionBottom: 1840 };
  const prompt = `You are a senior motion designer inspecting 9:16 vertical video frames (${frameLabels}) for scene ${Number(sceneMeta.index ?? 0) + 1} (${sceneMeta.template || 'custom'}).
Evaluate:
1. Layout & safe margins (no clipping, keep clear of x<${m.left}/x>${m.right}, y<${m.top}, and bottom caption zone y=${m.captionTop}..${m.captionBottom})
2. Visual hierarchy (clear focal point & headline weight)
3. Readability (text >= 36px, spacing, contrast)
4. Variety (distinct composition vs neighbouring scene, not bland boilerplate)

Flag real problems only. Return JSON ONLY matching the schema.`;

  const raw = await callGemini({
    prompt,
    images: sampleStills.map((s) => ({ base64: s.base64, mimeType: 'image/png' })),
    jsonMode: true,
    schema: VISUAL_QA_SCHEMA,
    step: `qa_judge_s${Number(sceneMeta.index ?? 0) + 1}`,
  });
  const result = extractJson(raw);
  const issues = Array.isArray(result?.issues) ? result.issues : [];
  return {
    skipped: false,
    ok: Boolean(result?.ok) && issues.length === 0,
    scores: result?.scores || null,
    issues,
  };
}
