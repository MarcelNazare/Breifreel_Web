/**
 * Text-to-speech synthesis saving one mastered 48kHz mono 16-bit WAV per scene with hash caching.
 * Providers: user-supplied WAVs, speko, gemini (Interactions API TTS on v1beta), or local OS TTS fallback.
 */
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import {
  DEFAULT_EXPRESSIVE_TTS_MODEL,
  DEFAULT_TTS_MODEL,
  formatGeminiError,
  getGeminiAudioClient,
  isGeminiConfigured,
  logStepUsage,
  readUsageCounts,
} from './gemini.js';

export const TTS_VOICES = [
  { id: 'Kore', label: 'Kore', description: 'Warm, clear, composed' },
  { id: 'Puck', label: 'Puck', description: 'Bright, energetic, friendly' },
  { id: 'Zephyr', label: 'Zephyr', description: 'Airy, modern, conversational' },
  { id: 'Charon', label: 'Charon', description: 'Deep, grounded, documentary' },
  { id: 'Fenrir', label: 'Fenrir', description: 'Confident, punchy, dynamic' },
];

export const TTS_MODELS = [
  {
    id: DEFAULT_TTS_MODEL,
    label: 'Standard (Flash Lite TTS)',
    description: 'Fast, low-latency narration for everyday demos',
  },
  {
    id: DEFAULT_EXPRESSIVE_TTS_MODEL,
    label: 'Expressive (Flash TTS)',
    description: 'Richer human prosody, breaths, and natural inflection',
  },
];

export const TTS_STYLE_PRESETS = {
  conversational: {
    label: 'Natural conversational',
    style:
      'Warm, natural conversational narrator speaking to one friend, relaxed micro-pauses, varied pitch, subtle enthusiasm, zero robotic cadence, close-mic studio intimacy.',
  },
  storyteller: {
    label: 'Warm storyteller',
    style:
      'Warm, engaging storyteller with gentle pacing, thoughtful pauses before key reveals, expressive melody, and authentic human warmth.',
  },
  founder: {
    label: 'Confident founder',
    style:
      'Confident, approachable product founder giving a crisp behind-the-scenes demo, conversational energy, natural emphasis on key words, never salesy or stiff.',
  },
  editorial: {
    label: 'Calm editorial',
    style:
      'Calm, articulate documentary narrator, measured pace, warm low-mid presence, crisp diction, understated confidence.',
  },
  energetic: {
    label: 'Energetic creator',
    style:
      'Upbeat, charismatic short-form creator, lively natural rhythm, smiling tone, crisp punchlines, authentic spoken delivery.',
  },
};

const VALID_VOICE_IDS = new Set(TTS_VOICES.map((v) => v.id));

export function getVoiceOptions() {
  return {
    voices: TTS_VOICES,
    models: TTS_MODELS,
    stylePresets: Object.entries(TTS_STYLE_PRESETS).map(([id, spec]) => ({
      id,
      label: spec.label,
      style: spec.style,
    })),
    defaultVoice: 'Kore',
    defaultModel: DEFAULT_TTS_MODEL,
    defaultStylePreset: 'conversational',
    defaultLanguage: 'en-US',
  };
}

export function normalizeVoiceOptions(options = {}, brandVoice = {}) {
  const safeBrand = brandVoice && typeof brandVoice === 'object' ? brandVoice : {};
  const model = String(
    options.model || safeBrand.model || process.env.GEMINI_TTS_MODEL || DEFAULT_TTS_MODEL
  ).trim();
  const rawVoice = String(
    options.voice || safeBrand.voice || process.env.GEMINI_TTS_VOICE || 'Kore'
  ).trim();
  const voice = VALID_VOICE_IDS.has(rawVoice) ? rawVoice : rawVoice || 'Kore';
  const stylePresetKey = String(
    options.stylePreset || safeBrand.stylePreset || 'conversational'
  ).trim();
  const preset = TTS_STYLE_PRESETS[stylePresetKey] || TTS_STYLE_PRESETS.conversational;
  const customStyle = String(
    options.style ?? safeBrand.style ?? process.env.GEMINI_TTS_STYLE ?? ''
  ).trim();
  const style = customStyle || preset.style;
  const language = String(
    options.language || safeBrand.language || process.env.GEMINI_TTS_LANGUAGE || 'en-US'
  ).trim();
  const explicitOverride = Boolean(
    options.model || options.voice || options.stylePreset || options.style || options.language ||
    safeBrand.model || safeBrand.voice || safeBrand.stylePreset || safeBrand.style || safeBrand.language
  );
  return {
    model,
    voice,
    stylePreset: TTS_STYLE_PRESETS[stylePresetKey] ? stylePresetKey : 'conversational',
    style,
    customStyle,
    language,
    explicitOverride,
  };
}

/**
 * Prepare text specifically for natural TTS delivery without mutating captions or manifest text.
 */
export function formatTextForSpeech(rawText) {
  let s = String(rawText || '').trim();
  if (!s) return '';
  s = s
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/https?:\/\/(?:www\.)?/gi, '')
    .replace(/\s*(?:->|→)\s*/g, ', then ')
    .replace(/\s*&\s*/g, ' and ')
    .replace(/\bw\/\s*/gi, 'with ')
    .replace(/\be\.g\.?\s*/gi, 'for example, ')
    .replace(/\bi\.e\.?\s*/gi, 'that is, ')
    .replace(/\s*[—–]\s*/g, ', ')
    .replace(/\b(\d+)\s*fps\b/gi, '$1 frames per second')
    .replace(/\b(\d+)\s*ms\b/gi, '$1 milliseconds')
    .replace(/(\d+(?:\.\d+)?)\s*%/g, '$1 percent')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return s;
}

async function fileExists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

export function voiceConfigHash(text, provider, voiceCfg = {}) {
  const key = [
    provider,
    voiceCfg.model || '',
    voiceCfg.voice || '',
    voiceCfg.language || '',
    voiceCfg.style || '',
    String(text || '').trim(),
  ].join('::');
  return crypto.createHash('sha256').update(key).digest('hex').slice(0, 16);
}

const STUDIO_VOCAL_FILTER = [
  // Trim leading dead air while preserving natural onset breath
  'silenceremove=start_periods=1:start_threshold=-46dB:start_silence=0.045',
  // Trim trailing dead air cleanly without cutting internal micro-pauses
  'areverse',
  'silenceremove=start_periods=1:start_threshold=-46dB:start_silence=0.08',
  'areverse',
  // Gentle close-mic studio EQ, light de-essing, warm compression, and broadcast speech leveling
  'highpass=f=80',
  'equalizer=f=220:t=q:w=1.2:g=1.4',
  'equalizer=f=3200:t=q:w=1.3:g=1.6',
  'deesser=i=0.22',
  'acompressor=threshold=-20dB:ratio=2.3:attack=12:release=140:makeup=2',
  'loudnorm=I=-16:TP=-1.5:LRA=9',
  'aresample=48000',
].join(',');

function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    proc.stderr.on('data', (d) => { stderr += d.toString(); });
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg audio conversion failed (${code}): ${stderr.slice(-400)}`));
    });
  });
}

export async function convertToStandardWav(inputPath, outputPath, { master = true } = {}) {
  if (master) {
    try {
      await runFfmpeg([
        '-y', '-v', 'error', '-i', inputPath,
        '-af', STUDIO_VOCAL_FILTER,
        '-ac', '1', '-ar', '48000', '-c:a', 'pcm_s16le', outputPath,
      ]);
      return { mastered: true };
    } catch (err) {
      console.warn(`[BriefReel] Studio vocal filter fallback to standard conversion: ${err.message}`);
    }
  }
  await runFfmpeg([
    '-y', '-v', 'error', '-i', inputPath,
    '-ac', '1', '-ar', '48000', '-c:a', 'pcm_s16le', outputPath,
  ]);
  return { mastered: false };
}

function runCmd(cmd, args) {
  return new Promise((resolve, reject) => {
    const proc = spawn(cmd, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    proc.stderr.on('data', (d) => { stderr += d.toString(); });
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${cmd} exited with ${code}: ${stderr.slice(-300)}`));
    });
  });
}

function pickProvider(requested = null) {
  const pref = String(requested || process.env.TTS_PROVIDER || 'auto').toLowerCase();
  if (pref !== 'auto') return pref;
  if (isGeminiConfigured()) return 'gemini';
  if (process.env.SPEKO_API_URL && process.env.SPEKO_API_KEY) return 'speko';
  if (process.platform === 'darwin') return 'say';
  if (process.platform === 'win32') return 'sapi';
  return 'espeak';
}

async function synthSpeko(text, outWav, voiceCfg) {
  let url = process.env.SPEKO_API_URL.replace(/\/+$/, '');
  if (!url.endsWith('/v1/synthesize')) url += '/v1/synthesize';
  const apiKey = process.env.SPEKO_API_KEY;
  const spokenText = formatTextForSpeech(text);
  const startedAt = Date.now();
  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      provider: 'google-tts',
      model: process.env.SPEKO_MODEL || voiceCfg.model || DEFAULT_TTS_MODEL,
      voice: process.env.SPEKO_VOICE || voiceCfg.voice || 'Kore',
      text: spokenText,
      instructions: process.env.SPEKO_STYLE || voiceCfg.style,
      format: 'wav',
    }),
  });
  if (!resp.ok) {
    throw new Error(`Speko TTS error (${resp.status}): ${(await resp.text()).slice(0, 300)}`);
  }
  const tmpPath = outWav + '.speko.wav';
  await fs.writeFile(tmpPath, Buffer.from(await resp.arrayBuffer()));
  await convertToStandardWav(tmpPath, outWav, { master: true });
  await fs.unlink(tmpPath).catch(() => {});
  logStepUsage({
    step: 'voice:speko',
    model: process.env.SPEKO_MODEL || voiceCfg.model || DEFAULT_TTS_MODEL,
    durationMs: Date.now() - startedAt,
    meta: { voice: process.env.SPEKO_VOICE || voiceCfg.voice, stylePreset: voiceCfg.stylePreset },
  });
}

async function synthGeminiTts(text, outWav, voiceCfg) {
  const audioAi = getGeminiAudioClient();
  const spokenText = formatTextForSpeech(text);
  const startedAt = Date.now();
  let interaction;
  try {
    interaction = await audioAi.interactions.create({
      model: voiceCfg.model,
      input: [
        {
          type: 'text',
          text: spokenText,
          annotations: [
            {
              type: 'speech_metadata',
              style: voiceCfg.style,
            },
          ],
        },
      ],
      response_format: { type: 'audio' },
      generation_config: {
        speech_config: [
          {
            language: voiceCfg.language,
            voice: voiceCfg.voice,
          },
        ],
      },
      store: false,
    });
  } catch (err) {
    throw formatGeminiError(err);
  }
  const durationMs = Date.now() - startedAt;
  const { inputTokens, outputTokens } = readUsageCounts(interaction);
  logStepUsage({
    step: 'voice:gemini',
    model: voiceCfg.model,
    inputTokens,
    outputTokens,
    durationMs,
    meta: { voice: voiceCfg.voice, stylePreset: voiceCfg.stylePreset },
  });

  // Unary Gemini 3.8 TTS returns a complete RIFF WAV file in interaction.output_audio
  const audioPart =
    (interaction?.output_audio?.data ? interaction.output_audio : null) ||
    (interaction?.outputs || []).find((o) => o?.type === 'audio' && o?.data);
  if (!audioPart?.data) {
    throw new Error(`Gemini TTS (${voiceCfg.model}) returned no audio data.`);
  }
  const mime = String(audioPart.mime_type || 'audio/wav').toLowerCase();
  const ext = mime.includes('mp3') ? '.mp3' : '.wav';
  const tmpPath = outWav + '.gemini' + ext;
  await fs.writeFile(tmpPath, Buffer.from(audioPart.data, 'base64'));
  await convertToStandardWav(tmpPath, outWav, { master: true });
  await fs.unlink(tmpPath).catch(() => {});
}

async function synthLocal(provider, text, outWav) {
  const spokenText = formatTextForSpeech(text);
  const tmp = outWav + '.raw.wav';
  if (provider === 'say') {
    const aiff = outWav + '.raw.aiff';
    const args = ['-r', '175'];
    if (process.env.LOCAL_TTS_VOICE) args.push('-v', process.env.LOCAL_TTS_VOICE);
    args.push('-o', aiff, spokenText);
    await runCmd('say', args);
    await convertToStandardWav(aiff, outWav, { master: true });
    await fs.unlink(aiff).catch(() => {});
    return;
  }
  if (provider === 'sapi') {
    const safeRaw = path.resolve(tmp).replace(/'/g, "''");
    const safeText = spokenText.replace(/'/g, "''").replace(/\n/g, ' ');
    const ps = `Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.Rate = 0; $s.SetOutputToWaveFile('${safeRaw}'); $s.Speak('${safeText}'); $s.Dispose();`;
    await runCmd('powershell', ['-NoProfile', '-Command', ps]);
    await convertToStandardWav(tmp, outWav, { master: true });
    await fs.unlink(tmp).catch(() => {});
    return;
  }
  if (provider === 'espeak') {
    await runCmd('espeak-ng', ['-s', '155', '-p', '44', '-a', '170', '-w', tmp, spokenText]).catch(() =>
      runCmd('espeak', ['-s', '155', '-p', '44', '-a', '170', '-w', tmp, spokenText])
    );
    await convertToStandardWav(tmp, outWav, { master: true });
    await fs.unlink(tmp).catch(() => {});
    return;
  }
  throw new Error(
    `No TTS provider available (${provider}). Configure SPEKO_API_URL/SPEKO_API_KEY, GEMINI_API_KEY, or place pre-recorded WAVs in audio/vo_01.wav..vo_NN.wav.`
  );
}

export async function generateVoices(project, sb, options = {}) {
  const { provider = null, force = false } = options;
  const voiceCfg = normalizeVoiceOptions(options, project?.brand?.voice || {});
  const audioDir = path.join(project.dir, 'audio');
  await fs.mkdir(audioDir, { recursive: true });
  const manifestPath = path.join(audioDir, 'manifest.json');
  let manifest = {};
  try {
    manifest = JSON.parse(await fs.readFile(manifestPath, 'utf-8'));
  } catch {
    manifest = {};
  }

  let chosen = null;
  const results = [];
  const scenes = sb?.scenes || [];

  for (let i = 0; i < scenes.length; i += 1) {
    const num = String(i + 1).padStart(2, '0');
    const key = `vo_${num}`;
    const wavPath = path.join(audioDir, `${key}.wav`);
    const text = String(scenes[i].voiceover || '').trim();
    const entry = manifest[key];
    const targetProvider = provider ? pickProvider(provider) : (chosen || pickProvider(null));
    const expectedHash = voiceConfigHash(text, targetProvider, voiceCfg);

    const canReuse =
      (await fileExists(wavPath)) &&
      !force &&
      (
        !entry ||
        entry.hash === expectedHash ||
        (!voiceCfg.explicitOverride && entry.text === text)
      );

    if (canReuse) {
      results.push({
        key,
        file: `audio/${key}.wav`,
        path: wavPath,
        provider: entry?.provider || 'existing',
        model: entry?.model || null,
        voice: entry?.voice || null,
        stylePreset: entry?.stylePreset || null,
        cached: true,
      });
      continue;
    }

    if (!chosen) chosen = pickProvider(provider);
    if (chosen === 'speko') {
      await synthSpeko(text, wavPath, voiceCfg);
    } else if (chosen === 'gemini') {
      await synthGeminiTts(text, wavPath, voiceCfg);
    } else {
      await synthLocal(chosen, text, wavPath);
    }

    manifest[key] = {
      text,
      provider: chosen,
      model: chosen === 'gemini' ? voiceCfg.model : (chosen === 'speko' ? (process.env.SPEKO_MODEL || voiceCfg.model) : chosen),
      voice: chosen === 'gemini' || chosen === 'speko' ? voiceCfg.voice : (process.env.LOCAL_TTS_VOICE || 'default'),
      stylePreset: voiceCfg.stylePreset,
      style: voiceCfg.style,
      language: voiceCfg.language,
      hash: voiceConfigHash(text, chosen, voiceCfg),
      updated_at: new Date().toISOString(),
    };
    await fs.writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf-8');
    results.push({
      key,
      file: `audio/${key}.wav`,
      path: wavPath,
      provider: chosen,
      model: manifest[key].model,
      voice: manifest[key].voice,
      stylePreset: voiceCfg.stylePreset,
      cached: false,
    });
  }

  return results;
}
