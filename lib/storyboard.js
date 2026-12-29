/**
 * Storyboard validation (whole-word cues), bundle-hash approval support,
 * and server-side Gemini Flash generation/fact-checking via Interactions API.
 */
import { collectSceneCues, hasWholeWordCue } from './cues.js';
import { callGemini, extractJson } from './gemini.js';
import { computeProjectHashes, sha256, canonicalStringify } from './hash.js';
import { loadRegistry, saveFactCheckFile, saveStoryboardFile } from './project.js';

export function storyboardHash(sb) {
  return sha256(canonicalStringify(sb));
}

export async function validateStoryboard(sb, project) {
  const reg = await loadRegistry();
  const registry = reg.templates || {};
  const errors = [];

  if (!sb || typeof sb !== 'object' || Array.isArray(sb)) {
    return ['Storyboard root must be a JSON object.'];
  }

  const scenes = sb.scenes;
  if (!Array.isArray(scenes) || scenes.length < 3 || scenes.length > 8) {
    errors.push("Storyboard must contain a 'scenes' list with 3 to 8 scenes (5–6 recommended).");
    return errors;
  }

  const availableAssets = new Set((project.assets || []).map((a) => (typeof a === 'string' ? a : a.name)));

  scenes.forEach((sc, idx) => {
    const prefix = `Scene ${idx + 1}`;
    if (!sc || typeof sc !== 'object' || Array.isArray(sc)) {
      errors.push(`${prefix}: must be an object.`);
      return;
    }

    const tplName = sc.template;
    if (!registry[tplName]) {
      errors.push(`${prefix}: unknown template '${tplName}'. Allowed: ${Object.keys(registry).join(', ')}.`);
      return;
    }

    const spec = registry[tplName];
    for (const req of spec.fields?.required || []) {
      const val = sc[req];
      if (typeof val !== 'string' || !val.trim()) {
        errors.push(`${prefix} (${tplName}): missing or empty required field '${req}'.`);
      }
    }

    const headline = sc.headline || '';
    const maxH = spec.max_headline_chars;
    if (typeof headline === 'string' && headline.length > maxH) {
      errors.push(`${prefix} (${tplName}): headline too long (${headline.length} chars > max ${maxH}): '${headline}'.`);
    }

    if (sc.items !== undefined && sc.items !== null) {
      if (!Array.isArray(sc.items)) {
        errors.push(`${prefix} (${tplName}): 'items' must be a list of strings.`);
      } else {
        if (sc.items.length > spec.max_items) {
          errors.push(`${prefix} (${tplName}): too many items (${sc.items.length} > max ${spec.max_items}).`);
        }
        sc.items.forEach((item, j) => {
          if (typeof item !== 'string' || !item.trim()) {
            errors.push(`${prefix} (${tplName}): item ${j + 1} must be a non-empty string.`);
          } else if (item.length > spec.max_item_chars) {
            errors.push(`${prefix} (${tplName}): item ${j + 1} too long (${item.length} > max ${spec.max_item_chars}): '${item}'.`);
          }
        });
      }
    }

    if (sc.asset && !availableAssets.has(sc.asset)) {
      errors.push(
        `${prefix} (${tplName}): asset '${sc.asset}' not found in assets/. Available: ${
          availableAssets.size ? [...availableAssets].join(', ') : '(none)'
        }`
      );
    }

    // Strict whole-word cue check against voiceover
    if (typeof sc.voiceover === 'string') {
      for (const { key, word } of collectSceneCues(sc)) {
        if (!hasWholeWordCue(sc.voiceover, word)) {
          errors.push(
            `${prefix} (${tplName}): ${key} word '${word}' does not match any whole word in voiceover.`
          );
        }
      }
    }

    if (Array.isArray(sc.scores)) {
      for (const s of sc.scores) {
        if (typeof s !== 'number' || s < 0 || s > 100) {
          errors.push(`${prefix} (${tplName}): score '${s}' must be 0–100.`);
        }
      }
    }

    if (sc.bar_pct !== undefined && sc.bar_pct !== null) {
      if (typeof sc.bar_pct !== 'number' || sc.bar_pct < 0 || sc.bar_pct > 100) {
        errors.push(`${prefix} (${tplName}): bar_pct '${sc.bar_pct}' must be 0–100.`);
      }
    }

    for (const sideField of ['left_items', 'right_items']) {
      const sideVal = sc[sideField];
      if (sideVal === undefined || sideVal === null) continue;
      if (!Array.isArray(sideVal)) {
        errors.push(`${prefix} (${tplName}): '${sideField}' must be a list of strings.`);
      } else if (sideVal.length > spec.max_items) {
        errors.push(`${prefix} (${tplName}): too many ${sideField} (${sideVal.length} > max ${spec.max_items}).`);
      } else {
        sideVal.forEach((item, j) => {
          if (typeof item !== 'string' || !item.trim()) {
            errors.push(`${prefix} (${tplName}): ${sideField}[${j + 1}] must be a non-empty string.`);
          } else if (item.length > spec.max_item_chars) {
            errors.push(`${prefix} (${tplName}): ${sideField}[${j + 1}] too long (${item.length} > max ${spec.max_item_chars}): '${item}'.`);
          }
        });
      }
    }
  });

  return errors;
}

async function buildStoryboardPrompt(project, feedback = null, videoType = null) {
  const reg = await loadRegistry();
  const registry = reg.templates || {};
  const videoTypes = reg.video_types || {};
  const vtype = String(videoType || project.brand?.video_type || 'product_demo').toLowerCase();
  const vtypeSpec = videoTypes[vtype] || videoTypes.product_demo || {};
  const arc = (vtypeSpec.recommended_arc || ['hook', 'product_drop', 'feature_grid', 'end_card']).join(' -> ');
  const vtypeDesc = vtypeSpec.description || 'Short-form vertical video.';
  const themeName = project.brand?.theme || 'kinetic_dark';
  const assetNames = (project.assets || []).map((a) => (typeof a === 'string' ? a : a.name));

  const tplDocs = Object.entries(registry).map(([name, spec]) => (
    `- ${name}: ${spec.description} | max_headline_chars=${spec.max_headline_chars}, ` +
    `max_items=${spec.max_items}, max_item_chars=${spec.max_item_chars} | ` +
    `optional_fields=${JSON.stringify(spec.fields?.optional || [])}`
  ));

  const retryBlock = feedback && feedback.length
    ? `\n\nYOUR PREVIOUS OUTPUT FAILED VALIDATION. FIX ALL OF THESE ISSUES:\n- ${feedback.join('\n- ')}`
    : '';

  return `You are a senior short-form video scriptwriter crafting a punchy 9:16 vertical video.

VIDEO TYPE: ${vtype}
FORMAT GOAL: ${vtypeDesc}
RECOMMENDED SCENE ARC: ${arc}
VISUAL THEME: ${themeName}

PROJECT BRIEF:
${project.brief}

VERIFIED FACTS (STRICT RULE — DO NOT INVENT ANY CLAIM, NUMBER, PRICE, URL, RATING, OR FEATURE OUTSIDE THIS LIST):
${project.facts}

BRAND:
${JSON.stringify(project.brand, null, 2)}

AVAILABLE ASSETS (only reference filenames from this exact list, or omit "asset"):
${JSON.stringify(assetNames)}

AVAILABLE TEMPLATES:
${tplDocs.join('\n')}

TASK:
Return a single JSON object matching this shape:
{
  "title": "Short title",
  "video_type": "${vtype}",
  "caption": "Ready-to-post social caption (1-2 crisp sentences + 3-5 relevant hashtags, using only verified facts)",
  "scenes": [
    {
      "template": "${(vtypeSpec.recommended_arc || ['hook'])[0]}",
      "voiceover": "Spoken script for this scene (conversational, brisk, natural tone)",
      "headline": "Short punchy headline within max_headline_chars",
      "cue": "a single whole word that appears verbatim inside voiceover",
      "asset": "optional exact filename from AVAILABLE ASSETS"
    }
  ]
}

RULES:
- Produce 4 to 6 scenes total tailored to the "${vtype}" format (typically ending with "end_card").
- Scene 1 MUST hook the viewer within the first 2 seconds: lead with a sharp tension, surprising contrast, or immediate payoff in the first 5–7 spoken words and headline (no slow greetings or filler intros).
- Every claim in every voiceover, headline, item, quote, URL, stat, and caption MUST be supported by VERIFIED FACTS.
- Respect max_headline_chars, max_items, and max_item_chars strictly so text never overflows.
- Every "cue" word (and any word in "cues") must match a WHOLE WORD (case-insensitive) inside that scene's "voiceover".
- JSON only, no markdown fences.${retryBlock}`;
}

export async function generateStoryboard(project, options = {}) {
  const { videoType = null, maxRetries = 3 } = options;
  let feedback = null;

  for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
    const prompt = await buildStoryboardPrompt(project, feedback, videoType);
    const raw = await callGemini({ prompt, jsonMode: true });
    let data;
    try {
      data = extractJson(raw);
    } catch (err) {
      feedback = [`Output was not valid JSON: ${err.message}`];
      continue;
    }

    const errors = await validateStoryboard(data, project);
    if (errors.length === 0) {
      await saveStoryboardFile(project.slug, data);
      return { storyboard: data, attempts: attempt };
    }
    feedback = errors;
  }

  const err = new Error(`Failed to produce a valid storyboard after ${maxRetries} attempts: ${feedback?.join('; ')}`);
  err.status = 422;
  throw err;
}

/**
 * Extract all viewer-facing text entries from a storyboard (including voiceover and caption).
 */
export function collectViewerFacingText(sb) {
  const entries = [];
  if (sb?.title) entries.push({ scene: 0, field: 'title', text: String(sb.title) });
  if (sb?.caption) entries.push({ scene: 0, field: 'caption', text: String(sb.caption) });

  (sb?.scenes || []).forEach((sc, idx) => {
    const sceneNum = idx + 1;
    const skip = new Set(['template', 'cue', 'cues', 'asset', 'scores', 'bar_pct', 'bill_count', 'clip_count', 'variant', 'pin_start', 'min_duration', 'pause_after']);
    for (const [k, v] of Object.entries(sc)) {
      if (skip.has(k)) continue;
      if (typeof v === 'string' && v.trim()) {
        entries.push({ scene: sceneNum, field: k, text: v.trim() });
      } else if (Array.isArray(v)) {
        v.forEach((item, j) => {
          if (typeof item === 'string' && item.trim()) {
            entries.push({ scene: sceneNum, field: `${k}[${j}]`, text: item.trim() });
          } else if (Array.isArray(item)) {
            const joined = item.filter((x) => typeof x === 'string').join(' ').trim();
            if (joined) entries.push({ scene: sceneNum, field: `${k}[${j}]`, text: joined });
          } else if (item && typeof item === 'object' && typeof item.label === 'string') {
            entries.push({ scene: sceneNum, field: `${k}[${j}].label`, text: item.label });
          }
        });
      }
    }
  });
  return entries;
}

const FACT_CHECK_SCHEMA = {
  type: 'object',
  properties: {
    ok: { type: 'boolean' },
    issues: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          scene: { type: 'integer' },
          field: { type: 'string' },
          claim: { type: 'string' },
          reason: { type: 'string' },
        },
        required: ['scene', 'field', 'claim', 'reason'],
      },
    },
  },
  required: ['ok', 'issues'],
};

export async function factCheckStoryboard(project, sb) {
  const viewerText = collectViewerFacingText(sb);
  const prompt = `You are a strict fact-checker. Compare EVERY viewer-facing text field (including title, caption, voiceover, headlines, subheadlines, stats, URLs, quotes, items, labels, and badges) against VERIFIED FACTS.
Flag ANY statement, number, percentage, rating, website/URL, feature, comparison, price, download claim, or implied guarantee that VERIFIED FACTS does not directly support.
Dramatic phrasing or rhetorical questions that make no factual claim are allowed.

VERIFIED FACTS:
${project.facts}

VIEWER-FACING TEXT (EVERY ITEM MUST BE CHECKED):
${JSON.stringify(viewerText, null, 2)}

Return JSON ONLY:
{
  "ok": true or false (false if issues is non-empty),
  "issues": [
    {
      "scene": 0 for caption/title or 1-based scene number,
      "field": "exact field name",
      "claim": "exact quoted text",
      "reason": "why facts.md does not support it"
    }
  ]
}`;

  const raw = await callGemini({
    prompt,
    jsonMode: true,
    schema: FACT_CHECK_SCHEMA,
  });
  let result = extractJson(raw);
  if (!result || typeof result !== 'object') {
    result = {
      ok: false,
      issues: [{ scene: 0, field: 'root', claim: String(raw).slice(0, 200), reason: 'Unexpected fact-check format' }],
    };
  }
  const issues = Array.isArray(result.issues) ? result.issues : [];
  result.issues = issues;
  result.ok = Boolean(result.ok) && issues.length === 0;

  const projectWithSb = { ...project, storyboard: sb };
  const hashes = await computeProjectHashes(projectWithSb);
  result.bundle_hash = hashes.bundle_hash;
  result.storyboard_hash = hashes.storyboard_hash;
  result.facts_hash = hashes.facts_hash;
  result.checked_at = new Date().toISOString();
  result.checked_fields_count = viewerText.length;

  await saveFactCheckFile(project.slug, result);
  return result;
}
