/**
 * tonality-mic.js — Servicio 2: Detector de Tonalidad por Micrófono (Clave de Sol)
 * - Detección de pitch en tiempo real (autocorrelación normalizada / YIN)
 * - Buffer deslizante de 20 segundos
 * - Mapa de calor de 4 niveles (1=Rojo, 2=Naranja, 3=Amarillo, 4=Verde)
 * - Estimación de escala con notas en Amarillo y Verde (formato relativo Do M / La m)
 * - Teclado cromático de 1 octava con referencia sonora al pulsar
 */

import { ensureAudioUnlocked, getSynthDestination, safeParam } from './audio-core.js';
import { acquireVocalMicrophoneStream } from './mic-devices.js';
import { getState } from './state.js';
import { detectPitchYIN, analyzePitchSamples } from './tonality-engine.js';
import { getNoteNameTitle, midiToFreq, freqToMidiFloat, getRelativePair } from './theory.js';

const BUFFER_WINDOW_MS = 20000; // Ventana deslizante de 20 segundos (SPEC.md §6)
const MAJOR_INTERVALS = [0, 2, 4, 5, 7, 9, 11];
const MINOR_INTERVALS = [0, 2, 3, 5, 7, 8, 10];

let micStream = null;
let micRequest = null;
let micSourceNode = null;
let analyserNode = null;
let timeDomainBuf = null;
let analysisTimer = null;
let isListening = false;

// Buffer deslizante: cada muestra { timestamp, midiFloat, clarity, rms }
let pitchSamples = [];
let firstSampleTimestamp = 0;
let uiUpdateCallback = null;

// Voz activa de referencia cromática
let activeRefOsc = null;
let activeRefGain = null;

export function isMicListening() {
  return isListening;
}

export function clearTonalityBuffer() {
  pitchSamples = [];
  firstSampleTimestamp = isListening ? performance.now() : 0;
  emitAnalysisSnapshot(null);
}

/**
 * Reproduce una nota limpia de referencia vocal al tocar el teclado cromático (DO4..SI4)
 */
export function startChromaticReferenceNote(pitchClass) {
  stopChromaticReferenceNote();
  const ctx = ensureAudioUnlocked();
  const dest = getSynthDestination();
  const midi = 60 + ((pitchClass % 12) + 12) % 12;
  const freq = safeParam(midiToFreq(midi), 60, 4000);
  const now = ctx.currentTime;

  const osc1 = ctx.createOscillator();
  const osc2 = ctx.createOscillator();
  const filter = ctx.createBiquadFilter();
  const gain = ctx.createGain();

  osc1.type = 'triangle';
  osc2.type = 'sine';
  osc1.frequency.setValueAtTime(freq, now);
  osc2.frequency.setValueAtTime(freq * 2, now);

  const g2 = ctx.createGain();
  g2.gain.setValueAtTime(0.18, now);

  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(2800, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(0.32, now + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.22, now + 0.25);

  osc1.connect(filter);
  osc2.connect(g2);
  g2.connect(filter);
  filter.connect(gain);
  gain.connect(dest);

  osc1.start(now);
  osc2.start(now);

  activeRefOsc = [osc1, osc2];
  activeRefGain = gain;

  // Además, si el usuario toca la tecla de referencia, podemos inyectar un ligero pulso o mantenerla independiente
}

export function stopChromaticReferenceNote() {
  if (!activeRefOsc || !activeRefGain) return;
  try {
    const ctx = ensureAudioUnlocked();
    const now = ctx.currentTime;
    activeRefGain.gain.cancelScheduledValues(now);
    activeRefGain.gain.setValueAtTime(safeParam(activeRefGain.gain.value, 0.0002, 1), now);
    activeRefGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
    activeRefOsc.forEach(o => {
      try { o.stop(now + 0.11); } catch (_) {}
    });
  } catch (_) {}
  activeRefOsc = null;
  activeRefGain = null;
}

function describePair(pair) {
  if (!pair) return null;
  const { preferredRoot, mode } = pair;
  return { preferredRoot, preferredMode: mode, ...getRelativePair(preferredRoot, mode, getState().notation) };
}

export function computeTonalityAnalysis(nowMs = performance.now()) {
  const cutoffMs = nowMs - BUFFER_WINDOW_MS;
  pitchSamples = pitchSamples.filter(sample => sample.timestamp >= cutoffMs);
  const { heatLevels, normPercentages, tuningOffsetCents, topPair, secondPair, margin } = analyzePitchSamples(pitchSamples);

  const startedAt = firstSampleTimestamp || pitchSamples[0]?.timestamp || nowMs;
  const elapsedWindowSec = Math.min(BUFFER_WINDOW_MS, nowMs - startedAt) / 1000;
  return {
    heatLevels,
    normPercentages,
    elapsedWindowSec,
    sampleCount: pitchSamples.length,
    tuningOffsetCents,
    detected: describePair(topPair),
    alternative: margin < 0.08 ? describePair(secondPair) : null
  };
}

function emitAnalysisSnapshot(livePitchInfo = null) {
  if (!uiUpdateCallback) return;
  const summary = computeTonalityAnalysis(performance.now());
  uiUpdateCallback({
    isListening,
    livePitch: livePitchInfo,
    ...summary
  });
}

/**
 * Arranca o detiene la escucha del micrófono
 */
export async function toggleMicrophoneCapture(onUpdate) {
  if (onUpdate) uiUpdateCallback = onUpdate;

  if (isListening || micRequest) {
    stopMicrophoneCapture();
    return { ok: true, listening: false };
  }

  const request = new AbortController();
  micRequest = request;
  try {
    const ctx = ensureAudioUnlocked();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return {
        ok: false,
        error: 'El navegador requiere HTTPS (o localhost) para acceder al micrófono.'
      };
    }

    const mic = await acquireVocalMicrophoneStream(undefined, { audioContext: ctx, signal: request.signal });
    if (request.signal.aborted) {
      mic.stream.getTracks().forEach(track => track.stop());
      return { ok: true, listening: false };
    }
    micStream = mic.stream;

    micSourceNode = ctx.createMediaStreamSource(micStream);
    analyserNode = ctx.createAnalyser();
    analyserNode.fftSize = 4096;
    timeDomainBuf = new Float32Array(analyserNode.fftSize);
    micSourceNode.connect(analyserNode);

    isListening = true;
    if (pitchSamples.length === 0) {
      firstSampleTimestamp = performance.now();
    }

    analysisTimer = setInterval(() => {
      if (!isListening || !analyserNode) return;
      analyserNode.getFloatTimeDomainData(timeDomainBuf);
      const res = detectPitchYIN(timeDomainBuf, ctx.sampleRate);
      const nowMs = performance.now();

      if (res && res.clarity >= 0.55) {
        const midiFloat = freqToMidiFloat(res.freq);
        const midiRound = Math.round(midiFloat);
        const centsOff = Math.round((midiFloat - midiRound) * 100);

        const pc = ((midiRound % 12) + 12) % 12;
        if (pitchSamples.length === 0) firstSampleTimestamp = nowMs;
        pitchSamples.push({ timestamp: nowMs, midiFloat, clarity: res.clarity, rms: res.rms });

        emitAnalysisSnapshot({
          pitchClass: pc,
          noteName: getNoteNameTitle(pc, getState().notation),
          freq: Math.round(res.freq),
          centsOff
        });
        return;
      }
      emitAnalysisSnapshot(null);
    }, 35);

    emitAnalysisSnapshot(null);
    return { ok: true, listening: true, fellBackToInternal: mic.fellBackToInternal };
  } catch (err) {
    if (request.signal.aborted) return { ok: true, listening: false };
    stopMicrophoneCapture();
    if (typeof document !== 'undefined') document.dispatchEvent(new Event('orbita:mic-error'));
    return {
      ok: false,
      error: err?.message || 'No se pudo acceder al micrófono.'
    };
  } finally {
    if (micRequest === request) micRequest = null;
  }
}

export function stopMicrophoneCapture() {
  micRequest?.abort();
  micRequest = null;
  if (analysisTimer) {
    clearInterval(analysisTimer);
    analysisTimer = null;
  }
  if (micSourceNode) {
    try { micSourceNode.disconnect(); } catch (_) {}
    micSourceNode = null;
  }
  analyserNode?.disconnect();
  analyserNode = null;
  timeDomainBuf = null;
  if (micStream) {
    micStream.getTracks().forEach(t => t.stop());
    micStream = null;
  }
  isListening = false;
  emitAnalysisSnapshot(null);
}

/**
 * Inyecta una melodía vocal simulada en el buffer de 20s (y la hace sonar suavemente)
 * para probar el mapa de calor de 4 niveles incluso sin micrófono conectado.
 */
export function simulateSingingScaleDemo(rootPc = 0, mode = 'M', onUpdate = null) {
  if (onUpdate) uiUpdateCallback = onUpdate;
  ensureAudioUnlocked();

  const nowMs = performance.now();
  const intervals = mode === 'M' ? MAJOR_INTERVALS : MINOR_INTERVALS;
  // Grados y duraci?n en frames de una frase que empieza y termina en la t?nica.
  const phrase = [[0, 10], [2, 13], [1, 7], [3, 6], [4, 15], [5, 9], [6, 4], [4, 8], [0, 16]];
  const frameMs = 35;
  const durationMs = phrase.reduce((total, [, count]) => total + count * frameMs, 0);
  let timestamp = nowMs - durationMs;
  if (pitchSamples.length === 0) firstSampleTimestamp = timestamp;

  for (const [degree, count] of phrase) {
    for (let frame = 0; frame < count; frame++) {
      const vibrato = 0.08 * Math.sin(frame * 1.1);
      const midiFloat = 60 + rootPc + intervals[degree] + vibrato;
      pitchSamples.push({ timestamp, midiFloat, clarity: 0.9, rms: 0.08 });
      timestamp += frameMs;
    }
  }

  startChromaticReferenceNote(rootPc);
  setTimeout(() => stopChromaticReferenceNote(), 320);

  emitAnalysisSnapshot({
    pitchClass: rootPc,
    noteName: getNoteNameTitle(rootPc, getState().notation),
    freq: Math.round(midiToFreq(60 + rootPc)),
    centsOff: 0
  });
}

export function registerTonalityUIUpdater(cb) {
  uiUpdateCallback = cb;
}
