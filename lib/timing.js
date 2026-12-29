/**
 * Pure-JS WAV reader, word-level alignment (energy fallback + optional Gemini Transcribe),
 * exact script-word preservation, timeline.json builder, and strict whole-word cue validation.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { cleanWordToken, validateCueTimestamps } from './cues.js';
import { callGemini, DEFAULT_TRANSCRIBE_MODEL, extractJson, isGeminiConfigured } from './gemini.js';

/**
 * Parse a 16-bit PCM WAV file into Float64 mono samples in [-1, 1] and sampleRate.
 */
export async function readWavMono(wavPath) {
  const buf = await fs.readFile(wavPath);
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error(`Invalid WAV header in ${path.basename(wavPath)}`);
  }

  let offset = 12;
  let audioFormat = 1;
  let numChannels = 1;
  let sampleRate = 48000;
  let bitsPerSample = 16;
  let dataStart = -1;
  let dataLength = 0;

  while (offset + 8 <= buf.length) {
    const chunkId = buf.toString('ascii', offset, offset + 4);
    const chunkSize = buf.readUInt32LE(offset + 4);
    const next = offset + 8 + chunkSize + (chunkSize % 2);
    if (chunkId === 'fmt ') {
      audioFormat = buf.readUInt16LE(offset + 8);
      numChannels = buf.readUInt16LE(offset + 10);
      sampleRate = buf.readUInt32LE(offset + 12);
      bitsPerSample = buf.readUInt16LE(offset + 22);
    } else if (chunkId === 'data') {
      dataStart = offset + 8;
      dataLength = Math.min(chunkSize, buf.length - dataStart);
      break;
    }
    offset = next;
  }

  if (dataStart < 0) {
    throw new Error(`No audio data chunk in ${path.basename(wavPath)}`);
  }
  if (audioFormat !== 1 || bitsPerSample !== 16) {
    throw new Error(`Unsupported WAV format in ${path.basename(wavPath)} (format=${audioFormat}, bits=${bitsPerSample}). Convert to 16-bit PCM WAV.`);
  }

  const bytesPerFrame = numChannels * 2;
  const frameCount = Math.floor(dataLength / bytesPerFrame);
  const samples = new Float64Array(frameCount);
  for (let i = 0; i < frameCount; i += 1) {
    let sum = 0;
    const base = dataStart + i * bytesPerFrame;
    for (let ch = 0; ch < numChannels; ch += 1) {
      sum += buf.readInt16LE(base + ch * 2) / 32768.0;
    }
    samples[i] = sum / numChannels;
  }
  return { samples, sampleRate, duration: frameCount / sampleRate };
}

export async function wavDuration(wavPath) {
  const { duration } = await readWavMono(wavPath);
  return duration;
}

function percentile(arr, p) {
  if (arr.length === 0) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((p / 100) * (sorted.length - 1))));
  return sorted[idx];
}

function alignEnergy(scriptWords, samples, sampleRate) {
  const dur = samples.length / sampleRate;
  if (scriptWords.length === 0) return [];
  const hop = Math.max(1, Math.floor(sampleRate * 0.01));
  if (samples.length < hop * 2) {
    const step = Math.max(0.12, dur / scriptWords.length);
    return scriptWords.map((w, i) => ({ w, s: i * step, e: (i + 1) * step }));
  }

  const nFrames = Math.floor((samples.length - hop) / hop);
  const rms = new Float64Array(nFrames);
  for (let f = 0; f < nFrames; f += 1) {
    let sumSq = 0;
    const start = f * hop;
    for (let k = 0; k < hop; k += 1) {
      const v = samples[start + k];
      sumSq += v * v;
    }
    rms[f] = Math.sqrt(sumSq / hop);
  }

  const thresh = Math.max(0.008, percentile(rms, 95) * 0.06);
  const voiced = new Uint8Array(nFrames);
  for (let f = 0; f < nFrames; f += 1) voiced[f] = rms[f] > thresh ? 1 : 0;

  // Treat silences >= 160ms as pauses; bridge shorter dips
  let i = 0;
  while (i < nFrames) {
    if (!voiced[i]) {
      let j = i;
      while (j < nFrames && !voiced[j]) j += 1;
      const fill = (j - i >= 16 || i === 0 || j === nFrames) ? 0 : 1;
      for (let k = i; k < j; k += 1) voiced[k] = fill;
      i = j;
    } else {
      i += 1;
    }
  }

  const clock = new Float64Array(nFrames);
  let acc = 0;
  for (let f = 0; f < nFrames; f += 1) {
    acc += voiced[f] * 0.01;
    clock[f] = acc;
  }
  const totalVoiced = clock[nFrames - 1];
  if (totalVoiced <= 0.05) {
    const step = dur / scriptWords.length;
    return scriptWords.map((w, k) => ({ w, s: k * step, e: (k + 1) * step }));
  }

  const weights = scriptWords.map((w) => Math.max(1, w.replace(/[.,!?;:]/g, '').length) + 2);
  const sumW = weights.reduce((a, b) => a + b, 0);
  const cum = [0];
  let cw = 0;
  for (const wt of weights) {
    cw += wt;
    cum.push((cw / sumW) * totalVoiced);
  }

  const findAt = (target, side) => {
    let lo = 0;
    let hi = nFrames;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      const cmp = side === 'right' ? clock[mid] <= target : clock[mid] < target;
      if (cmp) lo = mid + 1;
      else hi = mid;
    }
    return lo * 0.01;
  };

  return scriptWords.map((w, k) => {
    const s = findAt(cum[k], 'right');
    const e = Math.max(s + 0.12, findAt(cum[k + 1] - 1e-6, 'left'));
    return { w, s: Math.min(dur, s), e: Math.min(dur, e) };
  });
}

function mapTranscribedToScript(scriptWords, transcribedWords, dur) {
  const sNorm = scriptWords.map(cleanWordToken);
  const tNorm = transcribedWords.map((tw) => cleanWordToken(tw.w));
  const out = new Array(scriptWords.length).fill(null);

  // Greedy forward token match preserving script spelling
  let j = 0;
  for (let i = 0; i < scriptWords.length; i += 1) {
    let found = -1;
    for (let k = j; k < Math.min(tNorm.length, j + 6); k += 1) {
      if (tNorm[k] === sNorm[i]) {
        found = k;
        break;
      }
    }
    if (found >= 0) {
      out[i] = { s: Number(transcribedWords[found].s), e: Number(transcribedWords[found].e) };
      j = found + 1;
    }
  }

  // Interpolate unmatched tokens linearly
  for (let i = 0; i < out.length; i += 1) {
    if (out[i]) continue;
    const prevEnd = i > 0 && out[i - 1] ? out[i - 1].e : 0;
    let nextIdx = -1;
    for (let k = i + 1; k < out.length; k += 1) {
      if (out[k]) { nextIdx = k; break; }
    }
    const nextStart = nextIdx >= 0 ? out[nextIdx].s : dur;
    const spanCount = nextIdx >= 0 ? (nextIdx - i) : (out.length - i);
    const step = Math.max(0.12, (nextStart - prevEnd) / Math.max(1, spanCount));
    out[i] = { s: prevEnd, e: Math.min(dur, prevEnd + step) };
  }

  return scriptWords.map((w, i) => ({
    w,
    s: out[i].s,
    e: Math.max(out[i].e, out[i].s + 0.12),
  }));
}

async function alignWithGeminiTranscribe(scriptWords, wavPath, dur) {
  const buf = await fs.readFile(wavPath);
  const raw = await callGemini({
    model: process.env.GEMINI_TRANSCRIBE_MODEL || DEFAULT_TRANSCRIBE_MODEL,
    prompt: 'Return word-level timestamps for this speech audio as JSON: {"words":[{"w":"word","s":0.12,"e":0.45}]}. Use seconds.',
    audio: { base64: buf.toString('base64'), mimeType: 'audio/wav' },
    jsonMode: true,
  });
  const parsed = extractJson(raw);
  const words = Array.isArray(parsed?.words) ? parsed.words : [];
  if (words.length === 0) return null;
  return mapTranscribedToScript(scriptWords, words, dur);
}

export async function buildTimingAndTimeline(project, sb, options = {}) {
  const {
    leadIn = 0.2,
    tailPause = 0.45,
    endHold = 1.6,
    preferGeminiTranscribe = false,
  } = options;

  const scenesOut = [];
  const wordsOut = [];
  const aligners = new Set();
  const scenes = sb?.scenes || [];
  let cursor = 0;

  for (let idx = 0; idx < scenes.length; idx += 1) {
    const sc = scenes[idx];
    const wavRel = `audio/vo_${String(idx + 1).padStart(2, '0')}.wav`;
    const wavPath = path.join(project.dir, wavRel);
    const { samples, sampleRate, duration } = await readWavMono(wavPath);
    const scriptWords = String(sc.voiceover || '').trim().split(/\s+/).filter(Boolean);

    let aligned = null;
    let method = 'energy';
    if (preferGeminiTranscribe && isGeminiConfigured()) {
      try {
        aligned = await alignWithGeminiTranscribe(scriptWords, wavPath, duration);
        if (aligned) method = 'gemini-transcribe';
      } catch {
        aligned = null;
      }
    }
    if (!aligned) {
      aligned = alignEnergy(scriptWords, samples, sampleRate);
      method = 'energy';
    }
    aligners.add(method);

    const extraTail = idx === scenes.length - 1 ? endHold : Number(sc.pause_after ?? tailPause);
    const sceneStart = (sc.pin_start && typeof sc.start === 'number') ? sc.start : cursor;
    let sceneDur = Number(Math.max(2.0, leadIn + duration + extraTail).toFixed(3));
    if (typeof sc.min_duration === 'number') {
      sceneDur = Math.max(sceneDur, sc.min_duration);
    }

    const voiceOffset = sceneStart + leadIn;
    for (const item of aligned) {
      wordsOut.push({
        n: idx,
        w: item.w,
        s: Number((voiceOffset + item.s).toFixed(3)),
        e: Number((voiceOffset + item.e).toFixed(3)),
      });
    }

    scenesOut.push({
      ...sc,
      index: idx,
      start: Number(sceneStart.toFixed(3)),
      duration: sceneDur,
      end: Number((sceneStart + sceneDur).toFixed(3)),
      voice_file: wavRel,
      voice_offset: Number(voiceOffset.toFixed(3)),
      voice_duration: Number(duration.toFixed(3)),
      aligner: method,
    });
    cursor = sceneStart + sceneDur;
  }

  // Strict whole-word cue timestamp validation
  const cueErrors = validateCueTimestamps(scenesOut, wordsOut);
  if (cueErrors.length > 0) {
    const err = new Error(`Cue timestamp validation failed: ${cueErrors.join(' ')}`);
    err.status = 422;
    err.errors = cueErrors;
    throw err;
  }

  const audioCfg = project.brand?.audio || {};
  const timeline = {
    title: sb.title || project.name,
    fps: 30,
    width: 1080,
    height: 1920,
    total_duration: Number(cursor.toFixed(3)),
    total_frames: Math.round(cursor * 30),
    aligners: [...aligners].sort(),
    audio: {
      bpm: Number(audioCfg.bpm || 120),
      mood: String(audioCfg.mood || 'warm'),
    },
    scenes: scenesOut,
  };

  await fs.writeFile(path.join(project.dir, 'words.json'), JSON.stringify(wordsOut, null, 2) + '\n', 'utf-8');
  await fs.writeFile(path.join(project.dir, 'timeline.json'), JSON.stringify(timeline, null, 2) + '\n', 'utf-8');
  return { words: wordsOut, timeline };
}
