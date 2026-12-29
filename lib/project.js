/**
 * Load, validate, list, and initialize BriefReel project folders.
 * Ported from project.py.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const ROOT = path.resolve(__dirname, '..');
export const TEMPLATES_DIR = path.join(ROOT, 'templates');
export const PROJECTS_DIR = path.join(ROOT, 'projects');
export const REGISTRY_PATH = path.join(TEMPLATES_DIR, '_registry.json');

export const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.svg']);
export const VIDEO_EXTS = new Set(['.mp4', '.webm', '.mov']);
export const AUDIO_EXTS = new Set(['.wav', '.mp3', '.m4a']);
export const ASSET_EXTS = new Set([...IMAGE_EXTS, ...VIDEO_EXTS]);

export const THEME_COLOR_PRESETS = {
  kinetic_dark: {
    bg: '#07090f', fg: '#ffffff', accent: '#3ef2c6', on_accent: '#041210',
    danger: '#ff4d6d', secondary: '#6c7dff', tertiary: '#ffb347',
    card: '#111622', card_border: '#263046',
  },
  editorial_light: {
    bg: '#f6f2e9', fg: '#16161a', accent: '#d94e28', on_accent: '#ffffff',
    danger: '#c92a2a', secondary: '#2b59c3', tertiary: '#e08e26',
    card: '#ffffff', card_border: '#dcd4c4',
  },
  brutalist: {
    bg: '#fffdf5', fg: '#000000', accent: '#ffe600', on_accent: '#000000',
    danger: '#ff2e00', secondary: '#0055ff', tertiary: '#00c853',
    card: '#ffffff', card_border: '#000000',
  },
  glass_minimal: {
    bg: '#0b1020', fg: '#f5f7ff', accent: '#6ee7b7', on_accent: '#052e23',
    danger: '#fb7185', secondary: '#818cf8', tertiary: '#38bdf8',
    card: 'rgba(255,255,255,0.08)', card_border: 'rgba(255,255,255,0.18)',
  },
  terminal_dev: {
    bg: '#090d12', fg: '#e6edf3', accent: '#39d353', on_accent: '#041408',
    danger: '#f85149', secondary: '#58a6ff', tertiary: '#d29922',
    card: '#111720', card_border: '#263241',
  },
};

export function sanitizeSlug(raw) {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!cleaned) {
    throw new Error('Invalid project slug.');
  }
  return cleaned;
}

export function resolveSafeSubpath(baseDir, relPath) {
  if (!relPath || typeof relPath !== 'string') return null;
  const resolvedBase = path.resolve(baseDir);
  const candidate = path.resolve(resolvedBase, relPath);
  if (candidate !== resolvedBase && !candidate.startsWith(resolvedBase + path.sep)) {
    return null;
  }
  return candidate;
}

async function exists(targetPath) {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

async function readJsonSafe(filePath, fallback = null) {
  try {
    const raw = await fs.readFile(filePath, 'utf-8');
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

async function readTextSafe(filePath, fallback = '') {
  try {
    return await fs.readFile(filePath, 'utf-8');
  } catch {
    return fallback;
  }
}

export async function loadRegistry() {
  const raw = await fs.readFile(REGISTRY_PATH, 'utf-8');
  return JSON.parse(raw);
}

export async function listProjects() {
  if (!(await exists(PROJECTS_DIR))) return [];
  const entries = await fs.readdir(PROJECTS_DIR, { withFileTypes: true });
  const results = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const slug = entry.name;
    try {
      const p = await loadProject(slug, { summaryOnly: true });
      results.push(p);
    } catch {
      // Skip invalid directories
    }
  }
  results.sort((a, b) => a.slug.localeCompare(b.slug));
  return results;
}

export async function loadProject(slug, options = {}) {
  const { summaryOnly = false } = options;
  const safeSlug = sanitizeSlug(slug);
  const projectDir = resolveSafeSubpath(PROJECTS_DIR, safeSlug);
  if (!projectDir || !(await exists(projectDir))) {
    const err = new Error(`Project folder not found: ${safeSlug}`);
    err.status = 404;
    throw err;
  }

  const brandPath = path.join(projectDir, 'brand.json');
  const briefPath = path.join(projectDir, 'brief.md');
  const factsPath = path.join(projectDir, 'facts.md');
  const assetsDir = path.join(projectDir, 'assets');
  const previewsDir = path.join(projectDir, 'previews');
  const audioDir = path.join(projectDir, 'audio');
  const outDir = path.join(projectDir, 'out');
  const storyboardPath = path.join(projectDir, 'storyboard.json');
  const timelinePath = path.join(projectDir, 'timeline.json');
  const wordsPath = path.join(projectDir, 'words.json');
  const factCheckPath = path.join(projectDir, 'fact_check.json');
  const approvalPath = path.join(projectDir, 'approved.json');
  const sceneQaPath = path.join(projectDir, 'scene_qa.json');
  const scenesDir = path.join(projectDir, 'scenes');
  const mixPath = path.join(projectDir, 'mix.wav');
  const videoPath = path.join(outDir, `${safeSlug}.mp4`);
  const captionPath = path.join(outDir, 'caption.txt');

  const brand = (await readJsonSafe(brandPath, {})) || {};
  const storyboard = await readJsonSafe(storyboardPath, null);
  const timeline = await readJsonSafe(timelinePath, null);
  const hasMix = await exists(mixPath);
  const hasVideo = await exists(videoPath);
  const hasSheet = await exists(path.join(previewsDir, 'sheet.png'));

  let customSceneFiles = [];
  if (await exists(scenesDir)) {
    const items = await fs.readdir(scenesDir, { withFileTypes: true });
    customSceneFiles = items
      .filter((d) => d.isFile() && d.name.endsWith('.js'))
      .map((d) => d.name)
      .sort();
  }

  let assetNames = [];
  if (await exists(assetsDir)) {
    const items = await fs.readdir(assetsDir, { withFileTypes: true });
    assetNames = items
      .filter((d) => d.isFile() && ASSET_EXTS.has(path.extname(d.name).toLowerCase()))
      .map((d) => d.name)
      .sort();
  }

  let previewFiles = [];
  if (await exists(previewsDir)) {
    const items = await fs.readdir(previewsDir, { withFileTypes: true });
    previewFiles = items
      .filter((d) => d.isFile() && d.name.startsWith('still_') && d.name.endsWith('.png'))
      .map((d) => d.name)
      .sort();
  }

  const base = {
    slug: safeSlug,
    dir: projectDir,
    name: brand.name || safeSlug,
    tagline: brand.tagline || '',
    theme: brand.theme || 'auto',
    videoType: brand.video_type || 'product_demo',
    accent: brand.colors?.accent || '#d4f47a',
    sceneCount: storyboard?.scenes?.length || timeline?.scenes?.length || 0,
    duration: timeline?.total_duration || 0,
    assetCount: assetNames.length,
    previewCount: previewFiles.length,
    hasStoryboard: Boolean(storyboard),
    hasTimeline: Boolean(timeline),
    hasMix,
    hasVideo,
    hasSheet,
    customSceneCount: customSceneFiles.length,
  };

  if (summaryOnly) return base;

  const brief = await readTextSafe(briefPath, '');
  const facts = await readTextSafe(factsPath, '');
  const words = (await readJsonSafe(wordsPath, [])) || [];
  const factCheck = await readJsonSafe(factCheckPath, null);
  const approval = await readJsonSafe(approvalPath, null);
  const sceneQa = await readJsonSafe(sceneQaPath, null);
  const caption = (await readTextSafe(captionPath, '')).trim();
  const audioManifest = (await readJsonSafe(path.join(audioDir, 'manifest.json'), {})) || {};

  let voiceFiles = [];
  if (await exists(audioDir)) {
    const items = await fs.readdir(audioDir, { withFileTypes: true });
    voiceFiles = items
      .filter((d) => d.isFile() && d.name.endsWith('.wav'))
      .map((d) => d.name)
      .sort();
  }

  return {
    ...base,
    brief,
    facts,
    brand,
    storyboard,
    timeline,
    words,
    factCheck,
    approval,
    sceneQa,
    customSceneFiles,
    caption: caption || storyboard?.caption || '',
    assets: assetNames.map((name) => ({
      name,
      url: `/projects/${encodeURIComponent(safeSlug)}/assets/${encodeURIComponent(name)}`,
    })),
    previews: previewFiles.map((name) => ({
      name,
      url: `/projects/${encodeURIComponent(safeSlug)}/previews/${encodeURIComponent(name)}`,
    })),
    sheetUrl: hasSheet ? `/projects/${encodeURIComponent(safeSlug)}/previews/sheet.png` : null,
    mixUrl: hasMix ? `/projects/${encodeURIComponent(safeSlug)}/mix.wav` : null,
    videoUrl: hasVideo ? `/projects/${encodeURIComponent(safeSlug)}/out/${encodeURIComponent(safeSlug + '.mp4')}` : null,
    voiceFiles: voiceFiles.map((name) => ({
      name,
      url: `/projects/${encodeURIComponent(safeSlug)}/audio/${encodeURIComponent(name)}`,
      meta: audioManifest[name.replace(/\.wav$/i, '')] || null,
    })),
  };
}

export async function initProject(rawSlug, options = {}) {
  const safeSlug = sanitizeSlug(rawSlug);
  const projectDir = resolveSafeSubpath(PROJECTS_DIR, safeSlug);
  if (!projectDir) {
    throw new Error('Invalid project folder.');
  }
  const theme = options.theme || 'auto';
  const videoType = options.videoType || 'product_demo';
  const title = options.name?.trim() || safeSlug.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

  await fs.mkdir(path.join(projectDir, 'assets'), { recursive: true });
  await fs.mkdir(path.join(projectDir, 'audio'), { recursive: true });
  await fs.mkdir(path.join(projectDir, 'previews'), { recursive: true });
  await fs.mkdir(path.join(projectDir, 'out'), { recursive: true });

  const briefPath = path.join(projectDir, 'brief.md');
  if (!(await exists(briefPath))) {
    const briefContent = options.brief?.trim() || (
      `# ${title}\n\n` +
      `- **Video type:** ${videoType}\n` +
      `- **Product / Topic:** ${title} — one sentence explaining what this video is about.\n` +
      `- **Audience:** Who is this video for?\n` +
      `- **Call to action:** What should viewers do next?\n` +
      `- **Target length:** 35–45 seconds (4–6 scenes)\n`
    );
    await fs.writeFile(briefPath, briefContent, 'utf-8');
  }

  const factsPath = path.join(projectDir, 'facts.md');
  if (!(await exists(factsPath))) {
    const factsContent = options.facts?.trim() || (
      `# Verified Facts — ${title}\n\n` +
      `List ONLY claims you know are true. The script generator may use only these facts.\n\n` +
      `- Fact 1: ...\n` +
      `- Fact 2: ...\n` +
      `- Fact 3: ...\n`
    );
    await fs.writeFile(factsPath, factsContent, 'utf-8');
  }

  const colors = THEME_COLOR_PRESETS[theme] || THEME_COLOR_PRESETS.kinetic_dark;
  const brandPath = path.join(projectDir, 'brand.json');
  if (!(await exists(brandPath))) {
    const brandObj = {
      name: title,
      logo_text: title.slice(0, 1).toUpperCase(),
      logo: '',
      tagline: options.tagline?.trim() || 'Built to move fast.',
      theme,
      video_type: videoType,
      font_display: 'Inter Display',
      font_body: 'Inter',
      colors,
      audio: {
        bpm: 122,
        mood: 'bright',
      },
    };
    await fs.writeFile(brandPath, JSON.stringify(brandObj, null, 2) + '\n', 'utf-8');
  }

  return loadProject(safeSlug);
}

export async function saveBrand(slug, brandUpdates) {
  const safeSlug = sanitizeSlug(slug);
  const projectDir = resolveSafeSubpath(PROJECTS_DIR, safeSlug);
  const brandPath = path.join(projectDir, 'brand.json');
  const existing = (await readJsonSafe(brandPath, {})) || {};
  const merged = {
    ...existing,
    ...brandUpdates,
    colors: {
      ...(existing.colors || {}),
      ...(brandUpdates.colors || {}),
    },
    audio: {
      ...(existing.audio || {}),
      ...(brandUpdates.audio || {}),
    },
    ...(existing.voice || brandUpdates.voice
      ? {
          voice: {
            ...(existing.voice || {}),
            ...(brandUpdates.voice || {}),
          },
        }
      : {}),
  };
  await fs.writeFile(brandPath, JSON.stringify(merged, null, 2) + '\n', 'utf-8');
  return merged;
}

export async function saveBriefAndFacts(slug, { brief, facts }) {
  const safeSlug = sanitizeSlug(slug);
  const projectDir = resolveSafeSubpath(PROJECTS_DIR, safeSlug);
  if (typeof brief === 'string') {
    await fs.writeFile(path.join(projectDir, 'brief.md'), brief, 'utf-8');
  }
  if (typeof facts === 'string') {
    await fs.writeFile(path.join(projectDir, 'facts.md'), facts, 'utf-8');
  }
}

export async function saveStoryboardFile(slug, sb) {
  const safeSlug = sanitizeSlug(slug);
  const projectDir = resolveSafeSubpath(PROJECTS_DIR, safeSlug);
  await fs.writeFile(path.join(projectDir, 'storyboard.json'), JSON.stringify(sb, null, 2) + '\n', 'utf-8');
}

export async function saveApprovalFile(slug, approval) {
  const safeSlug = sanitizeSlug(slug);
  const projectDir = resolveSafeSubpath(PROJECTS_DIR, safeSlug);
  await fs.writeFile(path.join(projectDir, 'approved.json'), JSON.stringify(approval, null, 2) + '\n', 'utf-8');
}

export async function saveFactCheckFile(slug, result) {
  const safeSlug = sanitizeSlug(slug);
  const projectDir = resolveSafeSubpath(PROJECTS_DIR, safeSlug);
  await fs.writeFile(path.join(projectDir, 'fact_check.json'), JSON.stringify(result, null, 2) + '\n', 'utf-8');
}

export async function saveSceneQaFile(slug, result) {
  const safeSlug = sanitizeSlug(slug);
  const projectDir = resolveSafeSubpath(PROJECTS_DIR, safeSlug);
  await fs.writeFile(path.join(projectDir, 'scene_qa.json'), JSON.stringify(result, null, 2) + '\n', 'utf-8');
}

export async function saveWordsAndTimeline(slug, words, timeline) {
  const safeSlug = sanitizeSlug(slug);
  const projectDir = resolveSafeSubpath(PROJECTS_DIR, safeSlug);
  await fs.writeFile(path.join(projectDir, 'words.json'), JSON.stringify(words, null, 2) + '\n', 'utf-8');
  await fs.writeFile(path.join(projectDir, 'timeline.json'), JSON.stringify(timeline, null, 2) + '\n', 'utf-8');
}

export async function saveSceneCode(slug, filename, code) {
  const safeSlug = sanitizeSlug(slug);
  const projectDir = resolveSafeSubpath(PROJECTS_DIR, safeSlug);
  const scenesDir = path.join(projectDir, 'scenes');
  await fs.mkdir(scenesDir, { recursive: true });
  const target = resolveSafeSubpath(scenesDir, filename);
  if (!target) throw new Error(`Invalid scene filename: ${filename}`);
  await fs.writeFile(target, code, 'utf-8');
  return target;
}

export async function removeSceneCode(slug, filename) {
  const safeSlug = sanitizeSlug(slug);
  const projectDir = resolveSafeSubpath(PROJECTS_DIR, safeSlug);
  const target = resolveSafeSubpath(path.join(projectDir, 'scenes'), filename);
  if (!target) return;
  try {
    await fs.unlink(target);
  } catch {
    // ignore missing file
  }
}
