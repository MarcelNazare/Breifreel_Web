/**
 * Whole-word cue normalization, matching, and strict timestamp resolution.
 * Never falls back to substring matching.
 */

export function cleanWordToken(word) {
  return String(word || '')
    .toLowerCase()
    .replace(/[^a-z0-9'-]/g, '')
    .replace(/^['-]+|['-]+$/g, '');
}

export function tokenizeWords(text) {
  return String(text || '')
    .split(/\s+/)
    .map(cleanWordToken)
    .filter(Boolean);
}

/**
 * Strictly checks whether `cue` matches a whole word (or exact sequence of whole words) in `text`.
 */
export function hasWholeWordCue(text, cue) {
  const cueTokens = tokenizeWords(cue);
  if (cueTokens.length === 0) return false;
  const textTokens = tokenizeWords(text);
  if (textTokens.length < cueTokens.length) return false;

  for (let i = 0; i <= textTokens.length - cueTokens.length; i += 1) {
    let allMatch = true;
    for (let j = 0; j < cueTokens.length; j += 1) {
      if (textTokens[i + j] !== cueTokens[j]) {
        allMatch = false;
        break;
      }
    }
    if (allMatch) return true;
  }
  return false;
}

/**
 * Collect all explicit cue strings declared on a scene (sc.cue and sc.cues.*).
 */
export function collectSceneCues(sc) {
  const list = [];
  if (typeof sc?.cue === 'string' && sc.cue.trim()) {
    list.push({ key: 'cue', word: sc.cue.trim() });
  }
  if (sc?.cues && typeof sc.cues === 'object') {
    for (const [k, v] of Object.entries(sc.cues)) {
      if (typeof v === 'string' && v.trim()) {
        list.push({ key: `cues.${k}`, word: v.trim() });
      } else if (Array.isArray(v)) {
        v.forEach((item, idx) => {
          if (typeof item === 'string' && item.trim()) {
            list.push({ key: `cues.${k}[${idx}]`, word: item.trim() });
          }
        });
      }
    }
  }
  return list;
}

/**
 * Find the exact start timestamp of a whole-word cue inside scene `sceneIdx` of `words`.
 * Returns null if no whole-word match exists.
 */
export function findCueTimestamp(words, sceneIdx, cue) {
  const cueTokens = tokenizeWords(cue);
  if (cueTokens.length === 0) return null;
  const sceneWords = (words || []).filter((w) => w.n === sceneIdx);
  const tokens = sceneWords.map((w) => cleanWordToken(w.w));

  for (let i = 0; i <= tokens.length - cueTokens.length; i += 1) {
    let match = true;
    for (let j = 0; j < cueTokens.length; j += 1) {
      if (tokens[i + j] !== cueTokens[j]) {
        match = false;
        break;
      }
    }
    if (match) {
      return Number(sceneWords[i].s);
    }
  }
  return null;
}

/**
 * Validate that every explicit cue in every scene resolves to a whole-word timestamp.
 * Returns an array of clear error messages (empty when all cues resolve).
 */
export function validateCueTimestamps(scenes, words) {
  const errors = [];
  scenes.forEach((sc, idx) => {
    const cues = collectSceneCues(sc);
    for (const { key, word } of cues) {
      const ts = findCueTimestamp(words, idx, word);
      if (ts === null) {
        errors.push(
          `Scene ${idx + 1} (${sc.template || 'scene'}): ${key}='${word}' has no matching whole-word timestamp in words.json.`
        );
      }
    }
  });
  return errors;
}
