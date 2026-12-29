/**
 * Procedural & varied visual design generator for BriefReel.
 * Ported from design.py.
 */
import crypto from 'node:crypto';

export const PALETTES = [
  {
    name: 'lime_obsidian',
    polarity: 'dark',
    bg: '#0c0d0e', fg: '#f4f5f2', accent: '#c9ec78', on_accent: '#0f1306',
    danger: '#f26d6d', secondary: '#9a8fff', tertiary: '#f29a6b',
    card: '#15171a', card_border: 'rgba(244,245,242,0.11)', surface_alt: '#1f2226', muted: '#999da3',
  },
  {
    name: 'warm_editorial',
    polarity: 'light',
    bg: '#f7f4ee', fg: '#1c1a17', accent: '#c24d31', on_accent: '#fffaf7',
    danger: '#b83227', secondary: '#2f5699', tertiary: '#b87624',
    card: '#fcfbf8', card_border: 'rgba(28,26,23,0.11)', surface_alt: '#ece7dc', muted: '#69645b',
  },
  {
    name: 'brutal_yellow',
    polarity: 'light',
    bg: '#f9f6ee', fg: '#121210', accent: '#f2cf1d', on_accent: '#121210',
    danger: '#d9381e', secondary: '#1c4ed8', tertiary: '#15803d',
    card: '#ffffff', card_border: '#121210', surface_alt: '#ede8da', muted: '#52504a',
  },
  {
    name: 'aurora_mint',
    polarity: 'dark',
    bg: '#0b1019', fg: '#f2f6fb', accent: '#6ee7c0', on_accent: '#06261d',
    danger: '#fb7185', secondary: '#8fa4ff', tertiary: '#56c2f6',
    card: 'rgba(255,255,255,0.055)', card_border: 'rgba(255,255,255,0.12)',
    surface_alt: 'rgba(255,255,255,0.09)', muted: '#99a6bd',
  },
  {
    name: 'terminal_green',
    polarity: 'dark',
    bg: '#0b0f14', fg: '#e6edf3', accent: '#4ade80', on_accent: '#052110',
    danger: '#f87171', secondary: '#60a5fa', tertiary: '#eab308',
    card: '#121821', card_border: 'rgba(230,237,243,0.11)', surface_alt: '#1b2430', muted: '#8b96a5',
  },
  {
    name: 'cobalt_paper',
    polarity: 'light',
    bg: '#f5f7fb', fg: '#111827', accent: '#1d4ed8', on_accent: '#ffffff',
    danger: '#dc2626', secondary: '#4f46e5', tertiary: '#0284c7',
    card: '#ffffff', card_border: 'rgba(17,24,39,0.10)', surface_alt: '#e8edf5', muted: '#556070',
  },
  {
    name: 'sunset_coral',
    polarity: 'dark',
    bg: '#130f18', fg: '#faf6f4', accent: '#f28766', on_accent: '#1f0d07',
    danger: '#f45b78', secondary: '#e8bd6a', tertiary: '#a89cf2',
    card: '#1c1624', card_border: 'rgba(250,246,244,0.11)', surface_alt: '#271f32', muted: '#a79ab2',
  },
  {
    name: 'forest_cream',
    polarity: 'light',
    bg: '#f3f5f1', fg: '#14221a', accent: '#1f6f4c', on_accent: '#f7fbf8',
    danger: '#b42318', secondary: '#14606b', tertiary: '#9a6b14',
    card: '#fbfcfa', card_border: 'rgba(20,34,26,0.10)', surface_alt: '#e4e9e0', muted: '#4f6256',
  },
  {
    name: 'mono_crimson',
    polarity: 'dark',
    bg: '#0e0e10', fg: '#f6f6f7', accent: '#e5485d', on_accent: '#ffffff',
    danger: '#e5485d', secondary: '#a1a1aa', tertiary: '#d9913b',
    card: '#161619', card_border: 'rgba(246,246,247,0.11)', surface_alt: '#202024', muted: '#9a9aa3',
  },
  {
    name: 'electric_cyan',
    polarity: 'dark',
    bg: '#090d14', fg: '#f2f6fb', accent: '#48dfc0', on_accent: '#05201b',
    danger: '#f4647a', secondary: '#7f8ff8', tertiary: '#efb25b',
    card: '#111722', card_border: 'rgba(242,246,251,0.11)', surface_alt: '#192232', muted: '#909eb4',
  },
  {
    name: 'alabaster_ink',
    polarity: 'light',
    bg: '#f6f5f2', fg: '#171715', accent: '#2c5e4f', on_accent: '#f8f9f7',
    danger: '#a93226', secondary: '#3d5170', tertiary: '#8c6b3f',
    card: '#fdfdfc', card_border: 'rgba(23,23,21,0.10)', surface_alt: '#eae8e2', muted: '#64635c',
  },
  {
    name: 'obsidian_amber',
    polarity: 'dark',
    bg: '#141413', fg: '#f6f3ed', accent: '#d97757', on_accent: '#1c0f09',
    danger: '#e06253', secondary: '#9a8c76', tertiary: '#c9a66b',
    card: '#1d1c1a', card_border: 'rgba(246,243,237,0.11)', surface_alt: '#272622', muted: '#9e988d',
  },
  {
    name: 'slate_indigo',
    polarity: 'dark',
    bg: '#0d1017', fg: '#f1f5fb', accent: '#7c93ff', on_accent: '#0b1021',
    danger: '#f26f7d', secondary: '#63c5da', tertiary: '#d8b46d',
    card: '#141923', card_border: 'rgba(241,245,251,0.10)', surface_alt: '#1c2331', muted: '#8e98ad',
  },
  {
    name: 'linen_ink',
    polarity: 'light',
    bg: '#f4f3ef', fg: '#19191b', accent: '#19191b', on_accent: '#f8f7f4',
    danger: '#b42318', secondary: '#4d5562', tertiary: '#7a6342',
    card: '#fbfbf9', card_border: 'rgba(25,25,27,0.11)', surface_alt: '#e8e6e0', muted: '#626268',
  },
];

export const FONT_PAIRS = [
  {
    name: 'modern_sans',
    display: "'Noto Sans Display', 'Noto Sans', 'Liberation Sans', system-ui, sans-serif",
    body: "'Noto Sans', 'Liberation Sans', system-ui, sans-serif",
  },
  {
    name: 'editorial_serif',
    display: "'Noto Serif Display', 'Noto Serif', 'Liberation Serif', Georgia, serif",
    body: "'Noto Sans', 'Liberation Sans', system-ui, sans-serif",
  },
  {
    name: 'literary_serif',
    display: "'Noto Serif Display', 'Noto Serif', Georgia, serif",
    body: "'Noto Serif', 'Liberation Serif', Georgia, serif",
  },
  {
    name: 'poster_heavy',
    display: "'Noto Sans Display', 'Arial Black', 'Liberation Sans', sans-serif",
    body: "'Noto Sans', 'Liberation Sans', system-ui, sans-serif",
  },
  {
    name: 'dev_mono',
    display: "'JetBrains Mono', 'Liberation Mono', monospace",
    body: "'Noto Sans', 'JetBrains Mono', system-ui, sans-serif",
  },
];

export const BG_MODES_DARK = ['blobs_grid', 'glass_mesh', 'terminal_crt', 'diagonal_stripes', 'aurora_rings', 'minimal_solid'];
export const BG_MODES_LIGHT = ['paper_dots', 'brutal_grid', 'diagonal_stripes', 'aurora_rings', 'minimal_solid'];

export const CAP_MODES_DARK = ['neon_pill', 'glass_pill', 'terminal_cmd', 'underline_focus', 'boxed_invert'];
export const CAP_MODES_LIGHT = ['editorial_bar', 'brutal_block', 'underline_focus', 'boxed_invert'];

export const WIPE_MODES = ['diagonal', 'slide', 'shutter', 'dissolve', 'scanline', 'curtain_split', 'iris_circle'];

export const CARD_STYLES = {
  rounded_soft: { radius: '32px', border_w: '1.5px', shadow: '0 24px 60px rgba(0,0,0,0.20)' },
  editorial_crisp: { radius: '22px', border_w: '1.5px', shadow: '0 14px 40px rgba(18,18,22,0.06)' },
  brutal_hard: { radius: '6px', border_w: '4px', shadow: '8px 8px 0 #121210' },
  sharp_minimal: { radius: '14px', border_w: '1.5px', shadow: 'none' },
  pill_card: { radius: '40px', border_w: '1.5px', shadow: '0 20px 52px rgba(0,0,0,0.14)' },
};

function seedToInt(seed) {
  if (typeof seed === 'number' && Number.isFinite(seed)) return Math.abs(Math.floor(seed));
  if (seed === null || seed === undefined || seed === '') {
    return crypto.randomInt(1, 10_000_000);
  }
  const digest = crypto.createHash('sha256').update(String(seed)).digest('hex');
  return Number.parseInt(digest.slice(0, 12), 16);
}

// Simple deterministic PRNG (Mulberry32)
function createRng(seed) {
  let state = seed >>> 0;
  const next = () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    random: next,
    int(min, max) {
      return Math.floor(next() * (max - min + 1)) + min;
    },
    choice(arr) {
      return arr[Math.floor(next() * arr.length)];
    },
  };
}

function pickReadableOnAccent(hex) {
  const m = String(hex || '').trim().match(/^#([0-9a-f]{6})$/i);
  if (!m) return '#0b0d04';
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return lum > 0.56 ? '#0b0d04' : '#ffffff';
}

export function getDesignOptions() {
  return {
    palettes: PALETTES.map((p) => ({
      name: p.name,
      polarity: p.polarity,
      bg: p.bg,
      fg: p.fg,
      accent: p.accent,
      secondary: p.secondary,
    })),
    fontPairs: FONT_PAIRS.map((f) => ({ name: f.name })),
    bgModes: [...new Set([...BG_MODES_DARK, ...BG_MODES_LIGHT])],
    capModes: [...new Set([...CAP_MODES_DARK, ...CAP_MODES_LIGHT])],
    wipeModes: [...WIPE_MODES],
    cardStyles: Object.keys(CARD_STYLES),
  };
}

export function generateDesign(slug, brand = {}, options = {}) {
  const { numScenes = 6, seed = null, randomize = false, designOverride = null } = options;
  const savedOverride = (brand?.design && typeof brand.design === 'object') ? brand.design : {};
  const override = { ...savedOverride, ...(designOverride || {}) };
  const hasExplicitOverride = ['palette', 'bgMode', 'capMode', 'wipeMode', 'fontPair', 'cardStyle', 'accent'].some(
    (k) => override[k] && String(override[k]).trim() && String(override[k]).trim() !== 'auto'
  );

  const actualSeed = seedToInt(randomize ? null : (seed !== null && seed !== undefined && seed !== '' ? seed : (brand?._design_seed ?? slug)));
  const rng = createRng(actualSeed);

  const themeName = String(brand.theme || 'auto').toLowerCase();
  const isAuto = themeName === 'auto' || randomize || hasExplicitOverride || (seed !== null && seed !== undefined && seed !== '');
  const sceneVariants = Array.from({ length: Math.max(1, numScenes) }, () => rng.int(0, 2));

  if (!isAuto && themeName !== 'auto') {
    return {
      mode: 'theme',
      theme: themeName,
      seed: actualSeed,
      scene_variants: sceneVariants,
    };
  }

  const chosenPalette = (override.palette && override.palette !== 'auto'
    ? PALETTES.find((p) => p.name === override.palette)
    : null) || rng.choice(PALETTES);

  const polarity = chosenPalette.polarity;
  const validBgModes = [...new Set([...BG_MODES_DARK, ...BG_MODES_LIGHT])];
  const validCapModes = [...new Set([...CAP_MODES_DARK, ...CAP_MODES_LIGHT])];

  const bgMode = (override.bgMode && validBgModes.includes(override.bgMode))
    ? override.bgMode
    : rng.choice(polarity === 'dark' ? BG_MODES_DARK : BG_MODES_LIGHT);

  const capMode = (override.capMode && validCapModes.includes(override.capMode))
    ? override.capMode
    : rng.choice(polarity === 'dark' ? CAP_MODES_DARK : CAP_MODES_LIGHT);

  const wipeMode = (override.wipeMode && WIPE_MODES.includes(override.wipeMode))
    ? override.wipeMode
    : rng.choice(WIPE_MODES);

  const fonts = (override.fontPair && override.fontPair !== 'auto'
    ? FONT_PAIRS.find((f) => f.name === override.fontPair)
    : null) || rng.choice(FONT_PAIRS);

  let cardStyleName;
  if (override.cardStyle && CARD_STYLES[override.cardStyle]) {
    cardStyleName = override.cardStyle;
  } else if (polarity === 'light' && rng.random() < 0.35) {
    cardStyleName = 'brutal_hard';
  } else if (polarity === 'light') {
    cardStyleName = rng.choice(['editorial_crisp', 'pill_card', 'sharp_minimal']);
  } else {
    cardStyleName = rng.choice(['rounded_soft', 'sharp_minimal', 'pill_card']);
  }
  const cardStyle = CARD_STYLES[cardStyleName];

  const { name: _name, polarity: _polarity, ...colors } = chosenPalette;
  if (override.accent && /^#[0-9a-f]{6}$/i.test(String(override.accent).trim())) {
    colors.accent = String(override.accent).trim();
    colors.on_accent = pickReadableOnAccent(colors.accent);
  }

  return {
    mode: 'procedural',
    theme: 'procedural',
    seed: actualSeed,
    palette_name: chosenPalette.name,
    polarity,
    colors,
    bgMode,
    capMode,
    wipeMode,
    fontDisplay: fonts.display,
    fontBody: fonts.body,
    fontPair: fonts.name,
    cardStyle: cardStyleName,
    cardRadius: cardStyle.radius,
    cardBorderW: cardStyle.border_w,
    cardShadow: cardStyle.shadow,
    scene_variants: sceneVariants,
    overrides: hasExplicitOverride ? override : null,
  };
}
