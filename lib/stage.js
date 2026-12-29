/**
 * Bundle templates/_stage.html + template JS + optional custom scene modules + project data.
 * Enforces whole-word cue timestamps and optional strict sandboxing CSP.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { generateDesign } from './design.js';
import { loadRegistry, resolveSafeSubpath, TEMPLATES_DIR } from './project.js';

/**
 * Configurable safe-margin presets clearing TikTok, Reels, and Shorts UI buttons & captions.
 */
export const SAFE_MARGIN_PRESETS = {
  default: { width: 1080, height: 1920, left: 60, right: 1020, top: 120, bottom: 1450, captionTop: 1485, captionBottom: 1840 },
  tiktok: { width: 1080, height: 1920, left: 64, right: 920, top: 150, bottom: 1380, captionTop: 1420, captionBottom: 1730 },
  reels: { width: 1080, height: 1920, left: 60, right: 930, top: 160, bottom: 1390, captionTop: 1430, captionBottom: 1740 },
  shorts: { width: 1080, height: 1920, left: 60, right: 940, top: 140, bottom: 1400, captionTop: 1440, captionBottom: 1750 },
};

export function resolveSafeMargins(brand = {}, presetOverride = null) {
  const presetName = String(
    presetOverride || brand?.safe_margin_preset || process.env.SAFE_MARGIN_PRESET || 'default'
  ).toLowerCase();
  const base = SAFE_MARGIN_PRESETS[presetName] || SAFE_MARGIN_PRESETS.default;
  const custom = (brand?.safe_margins && typeof brand.safe_margins === 'object') ? brand.safe_margins : {};
  const merged = { ...base, ...custom, width: 1080, height: 1920, preset: SAFE_MARGIN_PRESETS[presetName] ? presetName : 'default' };
  return merged;
}

function synthesizeFallbackTimeline(project) {
  const sb = project.storyboard;
  if (!sb || !Array.isArray(sb.scenes) || sb.scenes.length === 0) {
    return {
      title: project.name,
      fps: 30,
      width: 1080,
      height: 1920,
      total_duration: 6,
      total_frames: 180,
      audio: { bpm: project.brand?.audio?.bpm || 120, mood: project.brand?.audio?.mood || 'warm' },
      scenes: [
        {
          template: 'end_card',
          headline: project.name.toUpperCase().slice(0, 20),
          product_name: project.name,
          logo_text: project.brand?.logo_text || project.name.slice(0, 1).toUpperCase(),
          cta: 'COMING SOON',
          subheadline: project.tagline || 'Edit storyboard.json to preview scenes.',
          voiceover: '',
          index: 0,
          start: 0,
          duration: 6,
          end: 6,
        },
      ],
    };
  }

  let cursor = 0;
  const scenes = sb.scenes.map((sc, index) => {
    const wordCount = String(sc.voiceover || '').trim().split(/\s+/).filter(Boolean).length;
    const duration = Math.max(3.5, Math.min(9, Number((wordCount * 0.38 + 1.2).toFixed(2))));
    const entry = {
      ...sc,
      index,
      start: Number(cursor.toFixed(3)),
      duration,
      end: Number((cursor + duration).toFixed(3)),
    };
    cursor += duration;
    return entry;
  });

  return {
    title: sb.title || project.name,
    fps: 30,
    width: 1080,
    height: 1920,
    total_duration: Number(cursor.toFixed(3)),
    total_frames: Math.round(cursor * 30),
    audio: { bpm: project.brand?.audio?.bpm || 120, mood: project.brand?.audio?.mood || 'warm' },
    scenes,
  };
}

function synthesizeFallbackWords(timeline) {
  const words = [];
  for (const sc of timeline.scenes || []) {
    const tokens = String(sc.voiceover || '').trim().split(/\s+/).filter(Boolean);
    if (!tokens.length) continue;
    const usable = Math.max(0.5, sc.duration - 0.6);
    const step = usable / tokens.length;
    tokens.forEach((w, i) => {
      words.push({
        n: sc.index,
        w,
        s: Number((sc.start + 0.2 + i * step).toFixed(3)),
        e: Number((sc.start + 0.2 + (i + 1) * step).toFixed(3)),
      });
    });
  }
  return words;
}

export async function loadCustomSceneScripts(project, options = {}) {
  const { sceneOverrideCode = null, sceneOverrideIdx = null } = options;
  const scenesDir = path.join(project.dir, 'scenes');
  const loaded = [];
  const total = project.timeline?.scenes?.length || project.storyboard?.scenes?.length || 0;

  for (let idx = 0; idx < total; idx += 1) {
    if (sceneOverrideCode && sceneOverrideIdx === idx) {
      loaded.push({ idx, code: sceneOverrideCode, filename: `s${idx + 1}.override.js` });
      continue;
    }
    const candidateNames = [`s${idx + 1}.js`, `scene_${String(idx + 1).padStart(2, '0')}.js`];
    for (const filename of candidateNames) {
      const target = resolveSafeSubpath(scenesDir, filename);
      if (!target) continue;
      try {
        const code = await fs.readFile(target, 'utf-8');
        loaded.push({ idx, code, filename });
        break;
      } catch {
        // file not present
      }
    }
  }
  return loaded;
}

function buildSandboxCsp(assetOrigin = null) {
  const originToken = assetOrigin ? `${assetOrigin} ` : '';
  return `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' ${originToken}data:; media-src 'self' ${originToken}data:; font-src 'self' ${originToken}data:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none';">`;
}

export async function buildStageHtml(project, options = {}) {
  const {
    themeOverride = null,
    seed = null,
    randomize = false,
    useCustomScenes = true,
    strictCues = true,
    sandbox = false,
    assetBaseUrl = null,
    sceneOverrideCode = null,
    sceneOverrideIdx = null,
    includeBridge = true,
    inlineAssets = false,
    safeMarginPreset = null,
    designOverride = null,
  } = options;

  const stageTpl = await fs.readFile(path.join(TEMPLATES_DIR, '_stage.html'), 'utf-8');
  const reg = await loadRegistry();
  const registry = reg.templates || {};

  const brandData = structuredClone(project.brand || {});
  if (themeOverride) {
    brandData.theme = themeOverride;
    brandData._theme_override = themeOverride !== 'auto';
  }
  const safeMargins = resolveSafeMargins(brandData, safeMarginPreset);

  const assetsDir = path.join(project.dir, 'assets');
  const resolveAssetUri = async (filename) => {
    const assetPath = resolveSafeSubpath(assetsDir, filename);
    if (!assetPath) return null;
    try {
      await fs.access(assetPath);
    } catch {
      return null;
    }
    if (inlineAssets) {
      const ext = path.extname(filename).toLowerCase();
      const mime = ext === '.png' ? 'image/png'
        : ext === '.webp' ? 'image/webp'
        : ext === '.svg' ? 'image/svg+xml'
        : 'image/jpeg';
      const buf = await fs.readFile(assetPath);
      return `data:${mime};base64,${buf.toString('base64')}`;
    }
    if (assetBaseUrl) {
      return `${assetBaseUrl.replace(/\/$/, '')}/${encodeURIComponent(filename)}`;
    }
    return `/projects/${encodeURIComponent(project.slug)}/assets/${encodeURIComponent(filename)}`;
  };

  if (brandData.logo) {
    const uri = await resolveAssetUri(brandData.logo);
    if (uri) brandData.logo_uri = uri;
  }

  const hasRealTimeline = Boolean(project.timeline && Array.isArray(project.timeline.scenes) && project.timeline.scenes.length);
  const tlData = hasRealTimeline
    ? structuredClone(project.timeline)
    : synthesizeFallbackTimeline(project);

  const hasRealWords = Boolean(Array.isArray(project.words) && project.words.length > 0 && hasRealTimeline);
  const wordsData = hasRealWords ? project.words : synthesizeFallbackWords(tlData);

  for (const sc of tlData.scenes) {
    if (sc.asset) {
      const uri = await resolveAssetUri(sc.asset);
      if (uri) sc.asset_uri = uri;
    }
  }

  const designData = generateDesign(project.slug, brandData, {
    numScenes: tlData.scenes.length,
    seed: seed ?? brandData._design_seed ?? null,
    randomize,
    designOverride,
  });

  const safeJson = (val) => JSON.stringify(val).replace(/</g, '\\u003c');

  const dataJs = `<script>
window.BRAND = ${safeJson(brandData)};
window.DESIGN = ${safeJson(designData)};
window.TIMELINE = ${safeJson(tlData)};
window.WORDS = ${safeJson(wordsData)};
window.HAS_WORDS = ${safeJson(hasRealWords)};
window.STRICT_CUES = ${safeJson(Boolean(strictCues))};
window.USE_CUSTOM_SCENES = ${safeJson(Boolean(useCustomScenes))};
window.SAFE_MARGINS = ${safeJson(safeMargins)};
</script>`;

  // Optional caption zone override for TikTok/Reels/Shorts safe margin presets
  const capOverrideStyle = safeMargins.preset !== 'default'
    ? `<style>#cap{left:${safeMargins.left}px !important;width:${Math.max(400, safeMargins.right - safeMargins.left)}px !important;top:${safeMargins.captionTop}px !important;}</style>\n`
    : '';

  // Load fallback templates for every scene so fallback works seamlessly
  const usedTemplates = [...new Set(
    tlData.scenes.map((sc) => sc.template).filter((name) => Boolean(registry[name]))
  )].sort();

  const tplScripts = [];
  for (const name of usedTemplates) {
    const jsFile = path.join(TEMPLATES_DIR, registry[name].file);
    const code = await fs.readFile(jsFile, 'utf-8');
    tplScripts.push(`<script>\n/* --- template: ${name} --- */\n${code}\n</script>`);
  }

  // Load generated custom scene modules when enabled
  const customLoaded = useCustomScenes
    ? await loadCustomSceneScripts(project, { sceneOverrideCode, sceneOverrideIdx })
    : [];
  const customScripts = customLoaded.map(({ idx, code, filename }) => (
    `<script>\n/* --- custom scene ${idx + 1}: ${filename} --- */\n${code}\n</script>`
  ));

  const bridgeScript = includeBridge ? `<script>
(() => {
  window.addEventListener('message', (ev) => {
    const data = ev.data || {};
    if (data.type === 'BR_RENDER' && typeof data.t === 'number' && typeof window.render === 'function') {
      window.render(data.t);
    }
  });
  if (window.parent && window.parent !== window) {
    window.parent.postMessage({
      type: 'BR_STAGE_READY',
      duration: window.TIMELINE?.total_duration || 0,
      design: window.DESIGN || {},
      safeMargins: window.SAFE_MARGINS || {},
      scenes: window.TIMELINE?.scenes || [],
      customSceneIndices: ${safeJson(customLoaded.map((c) => c.idx))}
    }, '*');
  }
})();
</script>` : '';

  let cspOrigin = null;
  if (assetBaseUrl && /^https?:\/\//i.test(assetBaseUrl)) {
    cspOrigin = new URL(assetBaseUrl).origin;
  }
  const cspTag = sandbox ? buildSandboxCsp(cspOrigin) + '\n' : '';

  const headInjected = stageTpl.replace('<meta charset="utf-8">', `<meta charset="utf-8">\n${cspTag}${capOverrideStyle}`);
  const html = headInjected
    .replace('<!--DATA_SCRIPTS-->', dataJs)
    .replace('<!--TEMPLATE_SCRIPTS-->', [...tplScripts, ...customScripts, bridgeScript].filter(Boolean).join('\n'));

  return {
    html,
    design: designData,
    timeline: tlData,
    safeMargins,
    customSceneIndices: customLoaded.map((c) => c.idx),
  };
}
