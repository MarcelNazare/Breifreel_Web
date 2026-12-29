/**
 * Pure-JS audio mixer: original synthesized music bed, transition/cue SFX,
 * linear resampling of voiceover WAVs, and smooth sidechain ducking lowering music under voice.
 * Writes 48kHz mono 16-bit PCM mix.wav.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { findCueTimestamp } from './cues.js';
import { readWavMono } from './timing.js';

const SR = 48000;

const CHORD_MOODS = {
  warm: [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]],
  bright: [[60, 64, 67], [55, 59, 62], [57, 60, 64], [53, 57, 60]],
  punchy: [[50, 53, 57], [58, 62, 65], [53, 57, 60], [48, 52, 55]],
  chill: [[52, 55, 59], [48, 52, 55], [55, 59, 62], [50, 54, 57]],
  minimal: [[60, 64, 67], [57, 60, 64], [53, 57, 60], [55, 59, 62]],
  energetic: [[52, 55, 59], [48, 52, 55], [55, 59, 62], [50, 54, 57]],
};

function noteFreq(midi) {
  return 440.0 * Math.pow(2, (midi - 69) / 12);
}

// Seeded PRNG for deterministic audio mix
function createRng(seed = 7) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    normal() {
      const u1 = Math.max(1e-7, next());
      const u2 = next();
      return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    },
  };
}

function addSignal(buf, tSec, sig, gain = 1.0) {
  let startIdx = Math.round(tSec * SR);
  let srcOff = 0;
  if (startIdx < 0) {
    srcOff = -startIdx;
    startIdx = 0;
  }
  const copyLen = Math.min(buf.length - startIdx, sig.length - srcOff);
  if (copyLen <= 0) return;
  for (let i = 0; i < copyLen; i += 1) {
    buf[startIdx + i] += sig[srcOff + i] * gain;
  }
}

function resampleLinear(samples, srcRate, dstRate) {
  if (srcRate === dstRate) return samples;
  const outLen = Math.round((samples.length * dstRate) / srcRate);
  const out = new Float64Array(outLen);
  const ratio = srcRate / dstRate;
  for (let i = 0; i < outLen; i += 1) {
    const pos = i * ratio;
    const i0 = Math.floor(pos);
    const i1 = Math.min(samples.length - 1, i0 + 1);
    const frac = pos - i0;
    out[i] = samples[i0] * (1 - frac) + samples[i1] * frac;
  }
  return out;
}

function writeWavMono16(outPath, floatSamples, sampleRate = SR) {
  const dataBytes = floatSamples.length * 2;
  const buf = Buffer.allocUnsafe(44 + dataBytes);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataBytes, 40);
  for (let i = 0; i < floatSamples.length; i += 1) {
    const s = Math.max(-1, Math.min(1, floatSamples[i]));
    buf.writeInt16LE(Math.round(s * 32767), 44 + i * 2);
  }
  return fs.writeFile(outPath, buf);
}

export async function buildAudioMix(project, timeline, words) {
  const dur = Number(timeline.total_duration);
  const nSamples = Math.round(SR * dur);
  const music = new Float64Array(nSamples);
  const fx = new Float64Array(nSamples);
  const voice = new Float64Array(nSamples);
  const rng = createRng(7);

  // Drum primitives
  const kickLen = Math.round(0.35 * SR);
  const kick = new Float64Array(kickLen);
  for (let i = 0; i < kickLen; i += 1) {
    const t = i / SR;
    kick[i] = Math.sin(2 * Math.PI * (45 * t + (110 / 30) * (1 - Math.exp(-t * 30)))) * Math.exp(-t * 11);
  }
  const hatLen = Math.round(0.06 * SR);
  const hat = new Float64Array(hatLen);
  let prev = rng.normal();
  for (let i = 0; i < hatLen; i += 1) {
    const cur = rng.normal();
    hat[i] = (cur - prev) * Math.exp(-(i / SR) * 90) * 0.35;
    prev = cur;
  }
  const clapLen = Math.round(0.18 * SR);
  const clap = new Float64Array(clapLen);
  prev = rng.normal();
  for (let i = 0; i < clapLen; i += 1) {
    const cur = rng.normal();
    clap[i] = (cur - prev) * Math.exp(-(i / SR) * 26) * 0.45;
    prev = cur;
  }

  const audioCfg = timeline.audio || {};
  const bpm = Math.max(80, Math.min(160, Number(audioCfg.bpm || 120)));
  const mood = String(audioCfg.mood || 'warm').toLowerCase();
  const chords = CHORD_MOODS[mood] || CHORD_MOODS.warm;
  const beat = 60 / bpm;
  const scenes = timeline.scenes || [];
  const dropTime = scenes.length > 1 ? scenes[1].start : 0;

  let b = 0;
  let t = 0;
  while (t < dur) {
    const ch = chords[Math.floor(b / 8) % chords.length];
    const full = t >= dropTime;
    if (full || b % 2 === 0) addSignal(music, t, kick, full ? 0.8 : 0.5);
    if (full) addSignal(music, t + beat / 2, hat, 0.5);
    if (full && b % 2 === 1) addSignal(music, t, clap, 0.5);

    const bassLen = Math.round(beat * 0.45 * SR);
    const bass = new Float64Array(bassLen);
    const bf = noteFreq(ch[0] - 24);
    for (let i = 0; i < bassLen; i += 1) {
      const dt = i / SR;
      bass[i] = (Math.sin(2 * Math.PI * bf * dt) + 0.3 * Math.sin(4 * Math.PI * bf * dt)) * Math.exp(-dt * 6);
    }
    addSignal(music, t + beat / 2, bass, 0.5);

    for (let q = 0; q < 2; q += 1) {
      const pLen = Math.round(0.22 * SR);
      const pluck = new Float64Array(pLen);
      const pf = noteFreq(ch[(b * 2 + q) % 3] + 12);
      for (let i = 0; i < pLen; i += 1) {
        const dt = i / SR;
        pluck[i] = (
          Math.sin(2 * Math.PI * pf * dt) +
          0.35 * Math.sin(4 * Math.PI * pf * dt) +
          0.15 * Math.sin(6 * Math.PI * pf * dt)
        ) * Math.exp(-dt * 16);
      }
      addSignal(music, t + (q * beat) / 2, pluck, full ? 0.22 : 0.12);
    }

    t += beat;
    b += 1;
  }

  // Fade music out over final 1.5s
  for (let i = 0; i < nSamples; i += 1) {
    const fade = Math.max(0, Math.min(1, (dur - i / SR) / 1.5));
    music[i] *= fade;
  }

  // SFX builders
  const whoosh = (ts, gain = 0.5) => {
    const len = Math.round(0.5 * SR);
    const sig = new Float64Array(len);
    let v = 0;
    for (let i = 0; i < len; i += 1) {
      const u = i / len;
      const alpha = 0.02 + u * 0.48;
      v += alpha * (rng.normal() - v);
      sig[i] = v * Math.pow(Math.sin(Math.PI * u), 3);
    }
    addSignal(fx, ts - 0.3, sig, gain);
  };
  const hit = (ts, gain = 0.85) => {
    const len = Math.round(0.6 * SR);
    const sig = new Float64Array(len);
    for (let i = 0; i < len; i += 1) {
      const dt = i / SR;
      sig[i] =
        Math.sin(2 * Math.PI * (38 * dt + 3 * (1 - Math.exp(-dt * 20)))) * Math.exp(-dt * 7) +
        rng.normal() * Math.exp(-dt * 40) * 0.3;
    }
    addSignal(fx, ts, sig, gain);
  };
  const pop = (ts, midi = 84, gain = 0.28) => {
    const len = Math.round(0.12 * SR);
    const sig = new Float64Array(len);
    const f = noteFreq(midi);
    for (let i = 0; i < len; i += 1) {
      const dt = i / SR;
      sig[i] = Math.sin(2 * Math.PI * f * dt * (1 + dt * 2)) * Math.exp(-dt * 35);
    }
    addSignal(fx, ts, sig, gain);
  };

  for (const sc of scenes.slice(1)) {
    whoosh(sc.start, 0.7);
    hit(sc.start, 0.65);
  }
  scenes.forEach((sc, idx) => {
    const cueT = sc.cue ? findCueTimestamp(words, idx, sc.cue) : null;
    if (cueT !== null) {
      if (sc.template === 'big_stat' || sc.template === 'end_card') hit(cueT + 0.1, 0.8);
      else pop(cueT, 79 + (idx % 4) * 2, 0.28);
    }
  });

  // Layer RMS-matched voiceover WAVs so every scene sounds like one consistent recording
  for (const sc of scenes) {
    const wavPath = path.join(project.dir, sc.voice_file);
    const { samples, sampleRate } = await readWavMono(wavPath);
    const resampled = resampleLinear(samples, sampleRate, SR);
    let sumSq = 0;
    let activeCount = 0;
    let peak = 0;
    for (let i = 0; i < resampled.length; i += 1) {
      const s = resampled[i];
      const a = Math.abs(s);
      if (a > peak) peak = a;
      if (a > 0.01) {
        sumSq += s * s;
        activeCount += 1;
      }
    }
    const activeRms = activeCount > 0 ? Math.sqrt(sumSq / activeCount) : 0;
    const targetRms = 0.19;
    let normGain = 1;
    if (activeRms > 1e-4) {
      const maxGain = activeRms > 0.015 ? 4.0 : 2.5;
      normGain = Math.max(0.35, Math.min(maxGain, targetRms / activeRms));
    } else if (peak > 1e-6) {
      normGain = 0.85 / peak;
    }
    // Gentle soft-knee limiting above 0.85 so plosives don't force quiet scenes down
    const leveled = new Float64Array(resampled.length);
    for (let i = 0; i < resampled.length; i += 1) {
      const v = resampled[i] * normGain;
      const a = Math.abs(v);
      if (a <= 0.85) {
        leveled[i] = v;
      } else {
        leveled[i] = Math.sign(v) * (0.85 + 0.13 * Math.tanh((a - 0.85) / 0.13));
      }
    }
    addSignal(voice, Number(sc.voice_offset), leveled, 1.0);
  }

  // Smooth sliding-window voice detector + natural attack/release sidechain ducking
  const win = Math.max(1, Math.round(SR * 0.18));
  const half = Math.floor(win / 2);
  const prefix = new Float64Array(nSamples + 1);
  for (let i = 0; i < nSamples; i += 1) prefix[i + 1] = prefix[i] + Math.abs(voice[i]);

  const attackCoef = 1 - Math.exp(-1 / (SR * 0.04));
  const releaseCoef = 1 - Math.exp(-1 / (SR * 0.26));
  let smoothDuck = 1.0;

  const mix = new Float64Array(nSamples);
  let maxAmp = 0;
  let avgDuckSpeaking = 0;
  let speakingCount = 0;

  for (let i = 0; i < nSamples; i += 1) {
    const lo = Math.max(0, i - half);
    const hi = Math.min(nSamples, i + half);
    const env = (prefix[hi] - prefix[lo]) / Math.max(1, hi - lo);
    const targetDuck = 1.0 - 0.65 * Math.min(1, env / 0.05);
    const coef = targetDuck < smoothDuck ? attackCoef : releaseCoef;
    smoothDuck += coef * (targetDuck - smoothDuck);
    if (env > 0.045) {
      avgDuckSpeaking += smoothDuck;
      speakingCount += 1;
    }
    const val = voice[i] * 0.92 + music[i] * smoothDuck * 0.22 + fx[i] * 0.26;
    mix[i] = val;
    const abs = Math.abs(val);
    if (abs > maxAmp) maxAmp = abs;
  }

  // Prevent clipping with headroom before FFmpeg loudnorm (-14 LUFS, TP -1.5 dBTP)
  const targetCeiling = 0.89;
  if (maxAmp > targetCeiling) {
    const scale = targetCeiling / maxAmp;
    for (let i = 0; i < nSamples; i += 1) mix[i] *= scale;
    maxAmp = targetCeiling;
  }

  const outPath = path.join(project.dir, 'mix.wav');
  await writeWavMono16(outPath, mix, SR);

  const peakDb = maxAmp > 1e-6 ? Number((20 * Math.log10(maxAmp)).toFixed(2)) : -96;
  return {
    outputPath: outPath,
    duration: dur,
    bpm,
    mood,
    peak: Number(maxAmp.toFixed(4)),
    peakDb,
    clipped: maxAmp >= 1.0,
    avgMusicGainUnderVoice: speakingCount ? Number((avgDuckSpeaking / speakingCount).toFixed(3)) : 1,
  };
}
