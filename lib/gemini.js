/**
 * Shared server-side Gemini client using the current @google/genai Interactions API.
 * Reads GEMINI_API_KEY and GEMINI_MODEL from environment variables (never exposed to browser).
 */
import { GoogleGenAI } from '@google/genai';

export const DEFAULT_GEMINI_MODEL = 'gemini-helium';
export const DEFAULT_TTS_MODEL = 'gemini-3.8-flash-lite-tts';
export const DEFAULT_EXPRESSIVE_TTS_MODEL = 'gemini-3.8-flash-tts';
export const DEFAULT_TRANSCRIBE_MODEL = 'gemini-3.5-transcribe';

let cachedClient = null;
let cachedKey = null;
let cachedAudioClient = null;
let cachedAudioKey = null;

export function getGeminiApiKey() {
  return (process.env.GEMINI_API_KEY || '')
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .trim();
}

export function isGeminiKeyPlaceholder(key = getGeminiApiKey()) {
  if (!key) return false;
  const upper = key.toUpperCase();
  if (
    upper === 'MY_GEMINI_API_KEY' ||
    upper === 'YOUR_GEMINI_API_KEY' ||
    upper === 'GEMINI_API_KEY' ||
    upper === 'YOUR_API_KEY' ||
    /^<.*>$/.test(key)
  ) {
    return true;
  }
  return key.length < 24 && !key.startsWith('AIza');
}

export function assertValidGeminiKeyShape() {
  const key = getGeminiApiKey();
  if (!key) {
    const err = new Error(
      'GEMINI_API_KEY is not configured. Set it in Settings > Secrets (or your local .env file) to use Gemini features.'
    );
    err.status = 503;
    throw err;
  }
  if (isGeminiKeyPlaceholder(key)) {
    const err = new Error(
      `GEMINI_API_KEY is currently a ${key.length}-character placeholder value, not a valid Google AI Studio API key (usually 39 characters starting with "AIza"). Open Settings > Secrets (or your local .env file), paste a real key from https://aistudio.google.com/apikey, or remove the placeholder secret.`
    );
    err.status = 400;
    err.reason = 'API_KEY_INVALID';
    throw err;
  }
  return key;
}

export function isGeminiConfigured() {
  const key = getGeminiApiKey();
  return Boolean(key) && !isGeminiKeyPlaceholder(key);
}

export function getGeminiModel(override = null) {
  return (override || process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL).trim();
}

export function getGeminiSceneModel(override = null) {
  return (override || process.env.GEMINI_SCENE_MODEL || process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL).trim();
}

// Approximate USD per 1M tokens for logging estimates (overridable via env if needed)
const MODEL_RATES = {
  'gemini-helium': { in: 0.15, out: 0.6 },
  'gemini-3.8-flash-lite-tts': { in: 0.1, out: 0.4 },
  'gemini-3.8-flash-tts': { in: 0.5, out: 1.5 },
  'gemini-3.5-transcribe': { in: 0.1, out: 0.4 },
  default: { in: 0.15, out: 0.6 },
};

const usageHistory = [];

export function estimateTokenCost(model, inputTokens = 0, outputTokens = 0) {
  const rate = MODEL_RATES[model] || MODEL_RATES.default;
  return Number((((inputTokens * rate.in) + (outputTokens * rate.out)) / 1_000_000).toFixed(6));
}

export function logStepUsage({ step, model = 'local', inputTokens = 0, outputTokens = 0, durationMs = 0, meta = null }) {
  const totalTokens = inputTokens + outputTokens;
  const costUsd = model === 'local' ? 0 : estimateTokenCost(model, inputTokens, outputTokens);
  const entry = {
    at: new Date().toISOString(),
    step,
    model,
    inputTokens,
    outputTokens,
    totalTokens,
    costUsd,
    durationMs: Math.round(durationMs),
    ...(meta ? { meta } : {}),
  };
  usageHistory.push(entry);
  if (usageHistory.length > 200) usageHistory.shift();
  const tokenPart = totalTokens ? ` tokens=${totalTokens} (in=${inputTokens}, out=${outputTokens}) est=$${costUsd.toFixed(6)}` : '';
  console.log(`[BriefReel] step=${step} model=${model} time=${entry.durationMs}ms${tokenPart}`);
  return entry;
}

export function getUsageLog(limit = 50) {
  const items = usageHistory.slice(-limit);
  const totals = items.reduce(
    (acc, it) => ({
      inputTokens: acc.inputTokens + (it.inputTokens || 0),
      outputTokens: acc.outputTokens + (it.outputTokens || 0),
      totalTokens: acc.totalTokens + (it.totalTokens || 0),
      costUsd: Number((acc.costUsd + (it.costUsd || 0)).toFixed(6)),
      durationMs: acc.durationMs + (it.durationMs || 0),
    }),
    { inputTokens: 0, outputTokens: 0, totalTokens: 0, costUsd: 0, durationMs: 0 }
  );
  return { items, totals };
}

export function getGeminiClient() {
  const apiKey = assertValidGeminiKeyShape();
  if (!cachedClient || cachedKey !== apiKey) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    cachedKey = apiKey;
  }
  return cachedClient;
}

// Audio transcription (gemini-3.5-transcribe) and TTS (gemini-3.8-flash*-tts) require v1beta.
// @google/genai >= 3.0 defaults to v1 where speech_metadata/speech_config return 404.
export function getGeminiAudioClient() {
  const apiKey = assertValidGeminiKeyShape();
  if (!cachedAudioClient || cachedAudioKey !== apiKey) {
    cachedAudioClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    cachedAudioKey = apiKey;
  }
  return cachedAudioClient;
}

export function extractJson(text) {
  let cleaned = String(text || '').trim();
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  }
  try {
    return JSON.parse(cleaned);
  } catch (err) {
    const objMatch = cleaned.match(/(\{[\s\S]*\})/);
    if (objMatch) {
      return JSON.parse(objMatch[1]);
    }
    const arrMatch = cleaned.match(/(\[[\s\S]*\])/);
    if (arrMatch) {
      return JSON.parse(arrMatch[1]);
    }
    throw err;
  }
}

export function extractInteractionText(interaction) {
  if (typeof interaction?.output_text === 'string' && interaction.output_text.trim()) {
    return interaction.output_text.trim();
  }
  const outputs = interaction?.outputs || [];
  const texts = [];
  for (const out of outputs) {
    if (out?.type === 'text' && typeof out.text === 'string') {
      texts.push(out.text);
    }
  }
  return texts.join('\n').trim();
}

export function readUsageCounts(interaction) {
  const u = interaction?.usage || interaction?.usage_metadata || {};
  const inputTokens = Number(u.total_input_tokens ?? u.input_tokens ?? u.prompt_token_count ?? 0) || 0;
  const outputTokens = Number(u.total_output_tokens ?? u.output_tokens ?? u.candidates_token_count ?? 0) || 0;
  return { inputTokens, outputTokens };
}

export function formatGeminiError(err) {
  if (!err) return new Error('Unknown Gemini API error.');
  const status = Number(err.statusCode || err.status) || 500;
  let detail = '';
  let reason = '';

  const rawBody = typeof err.body === 'string' ? err.body.trim() : '';
  if (rawBody) {
    try {
      const parsed = JSON.parse(rawBody);
      const item = Array.isArray(parsed) ? parsed[0] : parsed;
      const errObj = item?.error || item;
      if (typeof errObj?.message === 'string') detail = errObj.message;
      const info = Array.isArray(errObj?.details)
        ? errObj.details.find((d) => d?.reason)
        : null;
      if (info?.reason) reason = info.reason;
    } catch {
      detail = rawBody.slice(0, 300);
    }
  }
  if (!detail && err.error && typeof err.error === 'object') {
    if (typeof err.error.message === 'string') detail = err.error.message;
  }
  if (!detail) {
    const msg = String(err.message || '');
    detail = msg.includes('httpMeta') ? `Gemini API request failed (HTTP ${status}).` : msg;
  }

  let hint = '';
  if (reason === 'API_KEY_INVALID' || /api key not valid/i.test(detail)) {
    hint = ' Check GEMINI_API_KEY in Settings > Secrets (or your local .env file) and make sure it is copied from https://aistudio.google.com/apikey with no extra quotes or spaces.';
  } else if (reason === 'ACCESS_DENIED' || status === 403) {
    hint = ' Check that your GEMINI_API_KEY is valid and has access to the Gemini API.';
  }

  const friendly = new Error(
    `Gemini API error (${status}${reason ? ` · ${reason}` : ''}): ${detail}${hint}`
  );
  friendly.status = status >= 400 && status < 600 ? status : 500;
  friendly.reason = reason || undefined;
  friendly.originalMessage = detail;
  return friendly;
}

/**
 * Call Gemini via ai.interactions.create() with store: false.
 * Supports text prompts, multimodal images, structured JSON output, and token/cost/time logging.
 */
export async function callGemini({
  prompt,
  images = [],
  audio = null,
  jsonMode = true,
  schema = null,
  model = null,
  systemInstruction = null,
  step = 'gemini',
}) {
  const targetModel = getGeminiModel(model);
  const needsAudioBeta = Boolean(audio) || targetModel.includes('transcribe') || targetModel.includes('tts');
  const ai = needsAudioBeta ? getGeminiAudioClient() : getGeminiClient();

  const hasMedia = (images && images.length > 0) || Boolean(audio);
  let input;
  if (!hasMedia) {
    input = prompt;
  } else {
    const parts = [{ type: 'text', text: prompt }];
    for (const img of images || []) {
      parts.push({
        type: 'image',
        data: img.base64,
        mime_type: img.mimeType || 'image/png',
      });
    }
    if (audio) {
      parts.push({
        type: 'audio',
        data: audio.base64,
        mime_type: audio.mimeType || 'audio/wav',
      });
    }
    input = parts;
  }

  const params = {
    model: targetModel,
    input,
    store: false,
  };
  if (systemInstruction) {
    params.system_instruction = systemInstruction;
  }
  if (jsonMode) {
    const textFmt = { type: 'text', mime_type: 'application/json' };
    if (schema && typeof schema === 'object') {
      textFmt.schema = schema;
    }
    params.response_format = textFmt;
  }

  const startedAt = Date.now();
  let interaction;
  try {
    interaction = await ai.interactions.create(params);
  } catch (err) {
    throw formatGeminiError(err);
  }
  const durationMs = Date.now() - startedAt;
  const { inputTokens, outputTokens } = readUsageCounts(interaction);
  logStepUsage({ step, model: targetModel, inputTokens, outputTokens, durationMs });

  const text = extractInteractionText(interaction);
  if (!text) {
    const err = new Error(`Gemini (${targetModel}) returned no text output (status=${interaction?.status || 'unknown'}).`);
    err.status = 502;
    throw err;
  }
  return text;
}
