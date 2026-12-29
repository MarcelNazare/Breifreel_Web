import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { buildAudioMix } from '../lib/audio.js';
import { assertValidGeminiKeyShape, formatGeminiError, getGeminiAudioClient } from '../lib/gemini.js';
import { readWavMono } from '../lib/timing.js';
import {
  convertToStandardWav,
  formatTextForSpeech,
  getVoiceOptions,
  normalizeVoiceOptions,
  voiceConfigHash,
} from '../lib/voice.js';

function makeWavBuffer(samples, sampleRate = 24000) {
  const dataBytes = samples.length * 2;
  const buf = Buffer.allocUnsafe(44 + dataBytes);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataBytes, 40);
  for (let i = 0; i < samples.length; i += 1) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(Math.round(s * 32767), 44 + i * 2);
  }
  return buf;
}

test('formatTextForSpeech expands awkward tokens without altering natural phrasing', () => {
  const out = formatTextForSpeech(
    'Visit https://www.clipnote.app — save 50% time w/ fast 30fps exports -> done in 120ms, e.g. Reels & Shorts.'
  );
  assert.ok(!out.includes('https://'));
  assert.ok(out.includes('clipnote.app'));
  assert.ok(out.includes('50 percent'));
  assert.ok(out.includes('with fast 30 frames per second'));
  assert.ok(out.includes(', then done in 120 milliseconds'));
  assert.ok(out.includes('for example, Reels and Shorts'));
});

test('getVoiceOptions and normalizeVoiceOptions expose natural defaults and overrides', () => {
  const opts = getVoiceOptions();
  assert.ok(opts.voices.some((v) => v.id === 'Kore'));
  assert.ok(opts.models.some((m) => m.id === 'gemini-3.8-flash-tts'));
  assert.ok(opts.stylePresets.some((p) => p.id === 'conversational'));

  const def = normalizeVoiceOptions({}, {});
  assert.equal(def.voice, 'Kore');
  assert.equal(def.model, 'gemini-3.8-flash-lite-tts');
  assert.equal(def.stylePreset, 'conversational');
  assert.ok(def.style.length > 20);
  assert.equal(def.explicitOverride, false);

  const custom = normalizeVoiceOptions(
    { voice: 'Charon', model: 'gemini-3.8-flash-tts', stylePreset: 'editorial', style: 'Soft, intimate documentary tone' },
    {}
  );
  assert.equal(custom.voice, 'Charon');
  assert.equal(custom.model, 'gemini-3.8-flash-tts');
  assert.equal(custom.stylePreset, 'editorial');
  assert.equal(custom.style, 'Soft, intimate documentary tone');
  assert.equal(custom.explicitOverride, true);
});

test('voiceConfigHash changes whenever voice persona, model, style, language, or text changes', () => {
  const text = 'Ship better videos faster.';
  const base = voiceConfigHash(text, 'gemini', {
    model: 'gemini-3.8-flash-lite-tts',
    voice: 'Kore',
    language: 'en-US',
    style: 'Warm conversational',
  });
  assert.notEqual(
    base,
    voiceConfigHash(text, 'gemini', {
      model: 'gemini-3.8-flash-lite-tts',
      voice: 'Puck',
      language: 'en-US',
      style: 'Warm conversational',
    })
  );
  assert.notEqual(
    base,
    voiceConfigHash(text, 'gemini', {
      model: 'gemini-3.8-flash-tts',
      voice: 'Kore',
      language: 'en-US',
      style: 'Warm conversational',
    })
  );
  assert.notEqual(
    base,
    voiceConfigHash(text, 'gemini', {
      model: 'gemini-3.8-flash-lite-tts',
      voice: 'Kore',
      language: 'en-US',
      style: 'Energetic creator',
    })
  );
});

test('getGeminiAudioClient pins v1beta for TTS/transcription compatibility on SDK 3.x', () => {
  const prevKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'AIzaSyTestDummyKeyForUnitTestOnly12345';
  try {
    const client = getGeminiAudioClient();
    assert.ok(client);
    assert.equal(client.apiClient?.clientOptions?.apiVersion, 'v1beta');
  } finally {
    if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevKey;
  }
});

test('assertValidGeminiKeyShape strips quotes and rejects placeholder values clearly', () => {
  const prevKey = process.env.GEMINI_API_KEY;
  try {
    process.env.GEMINI_API_KEY = '"AIzaSyTestDummyKeyForUnitTestOnly12345"';
    assert.equal(assertValidGeminiKeyShape(), 'AIzaSyTestDummyKeyForUnitTestOnly12345');

    process.env.GEMINI_API_KEY = 'MY_GEMINI_API_KEY';
    assert.throws(
      () => assertValidGeminiKeyShape(),
      (err) => err.status === 400 && /17-character placeholder/i.test(err.message)
    );
  } finally {
    if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevKey;
  }
});

test('convertToStandardWav masters speech-like audio to 48kHz mono and trims dead air', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'br-voice-'));
  try {
    const sr = 24000;
    const totalLen = Math.round(sr * 2.0);
    const samples = new Float64Array(totalLen);
    // 0.35s leading silence, 1.3s voice-like harmonic signal, 0.35s trailing silence
    const start = Math.round(sr * 0.35);
    const end = Math.round(sr * 1.65);
    for (let i = start; i < end; i += 1) {
      const t = i / sr;
      samples[i] = 0.25 * (Math.sin(2 * Math.PI * 190 * t) + 0.5 * Math.sin(2 * Math.PI * 380 * t) + 0.2 * Math.sin(2 * Math.PI * 1800 * t));
    }
    const rawWav = path.join(tmp, 'raw.wav');
    const outWav = path.join(tmp, 'mastered.wav');
    await fs.writeFile(rawWav, makeWavBuffer(samples, sr));

    const res = await convertToStandardWav(rawWav, outWav, { master: true });
    assert.equal(res.mastered, true);

    const wav = await readWavMono(outWav);
    assert.equal(wav.sampleRate, 48000);
    assert.ok(wav.duration < 1.85 && wav.duration > 1.15, `Expected trimmed duration ~1.43s, got ${wav.duration}`);
    let peak = 0;
    for (let i = 0; i < wav.samples.length; i += 1) {
      peak = Math.max(peak, Math.abs(wav.samples[i]));
    }
    assert.ok(peak > 0.1 && peak < 0.99, `Unexpected mastered peak ${peak}`);
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
});

test('buildAudioMix RMS-matches quiet and loud voice scenes with no clipping', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'br-rms-'));
  try {
    await fs.mkdir(path.join(tmp, 'audio'), { recursive: true });
    const sr = 48000;
    const len = sr * 1;
    const quiet = new Float64Array(len);
    const loud = new Float64Array(len);
    for (let i = 0; i < len; i += 1) {
      const t = i / sr;
      const env = Math.sin(Math.PI * (i / len));
      quiet[i] = 0.12 * env * Math.sin(2 * Math.PI * 220 * t);
      loud[i] = 0.85 * env * Math.sin(2 * Math.PI * 220 * t);
    }
    await fs.writeFile(path.join(tmp, 'audio', 'vo_01.wav'), makeWavBuffer(quiet, sr));
    await fs.writeFile(path.join(tmp, 'audio', 'vo_02.wav'), makeWavBuffer(loud, sr));

    const timeline = {
      total_duration: 3.0,
      audio: { bpm: 120, mood: 'minimal' },
      scenes: [
        { template: 'hook', start: 0, end: 1.5, voice_file: 'audio/vo_01.wav', voice_offset: 0.1 },
        { template: 'reframe', start: 1.5, end: 3.0, voice_file: 'audio/vo_02.wav', voice_offset: 1.6 },
      ],
    };
    const mix = await buildAudioMix({ dir: tmp }, timeline, []);
    assert.equal(mix.clipped, false);
    assert.ok(mix.peak <= 0.8901);

    const out = await readWavMono(mix.outputPath);
    const rmsSlice = (s0, s1) => {
      let sq = 0;
      for (let i = s0; i < s1; i += 1) sq += out.samples[i] * out.samples[i];
      return Math.sqrt(sq / Math.max(1, s1 - s0));
    };
    const r1 = rmsSlice(Math.round(0.35 * sr), Math.round(0.85 * sr));
    const r2 = rmsSlice(Math.round(1.85 * sr), Math.round(2.35 * sr));
    const ratio = Math.max(r1, r2) / Math.max(1e-6, Math.min(r1, r2));
    assert.ok(ratio < 1.35, `Expected matched RMS across scenes (ratio=${ratio.toFixed(2)}, r1=${r1.toFixed(3)}, r2=${r2.toFixed(3)})`);
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
});

test('formatGeminiError unwraps opaque SDK 3.x httpMeta errors into actionable messages', () => {
  const sdkErr = new Error('400 API error occurred: {"httpMeta":{"response":{},"request":{}}}');
  sdkErr.statusCode = 400;
  sdkErr.body = JSON.stringify({
    error: {
      code: 400,
      message: 'API key not valid. Please pass a valid API key.',
      status: 'INVALID_ARGUMENT',
      details: [{ reason: 'API_KEY_INVALID' }],
    },
  });
  const friendly = formatGeminiError(sdkErr);
  assert.equal(friendly.status, 400);
  assert.equal(friendly.reason, 'API_KEY_INVALID');
  assert.ok(!friendly.message.includes('httpMeta'));
  assert.ok(friendly.message.includes('API_KEY_INVALID'));
  assert.ok(friendly.message.includes('Settings > Secrets'));
});
