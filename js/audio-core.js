/**
 * audio-core.js — Singleton AudioContext, desbloqueo síncrono móvil,
 * cadena Master, Reverb (0 LEDs = 100% seca por defecto) y FX de Eje Y.
 */

import { getState, setState, subscribe } from './state.js';

let audioCtx = null;
let masterCompressor = null;
let synthInputBus = null;
let synthSidechainGain = null;
let sidechainPoints = [];
let exprFilterNode = null;
let exprDriveNode = null;
let exprDriveWet = null;
let exprDriveDry = null;
let exprVolumeNode = null;
let reverbConvolver = null;
let reverbSendGain = null;
let reverbWet = 0;
let reverbTailUntil = 0;
let reverbIdleTimer = null;
let appliedPerformanceMode = 'normal';
let synthDryGain = null;
let drumBus = null;
let drumGlueShaper = null;
let metroBus = null;
let backingTrackBus = null;

// Curvas de saturación cálida precalculadas para el modo Distorsión del Eje Y
let softClipCurve = null;

const REVERB_WET_LEVELS = [0.0, 0.22, 0.46, 0.78];
const REVERB_DURATIONS = { eco: 0.85, normal: 1.9, studio: 2.2 };
const reverbImpulses = new Map();
const SIDECHAIN_DEPTHS = [0, 0.26, 0.50, 0.72];

/**
 * Protección obligatoria (REGLAS_NO_ROMPER.md #4) para rampas exponenciales
 */
export function safeParam(val, min = 0.0001, max = 22000) {
  const num = Number(val);
  if (!Number.isFinite(num)) return min;
  return Math.max(min, Math.min(max, num));
}

function makeWarmDriveCurve(amount = 22) {
  const nSamples = 2048;
  const curve = new Float32Array(nSamples);
  const k = amount;
  for (let i = 0; i < nSamples; i++) {
    const x = (i * 2) / nSamples - 1;
    curve[i] = ((1 + k) * x) / (1 + k * Math.abs(x));
  }
  return curve;
}

function buildImpulseResponse(ctx, duration, channels) {
  const rate = ctx.sampleRate;
  const length = Math.floor(rate * duration);
  const impulse = ctx.createBuffer(channels, length, rate);
  const fadeIn = rate * 0.012;
  for (let channel = 0; channel < channels; channel++) {
    const samples = impulse.getChannelData(channel);
    for (let i = 0; i < length; i++) {
      const remaining = 1 - i / length;
      const env = i < fadeIn ? i / fadeIn : remaining ** 2 * (0.7 * remaining + 0.3);
      samples[i] = (Math.random() * 2 - 1) * env * 0.6;
    }
  }
  return impulse;
}

function updateReverbImpulse() {
  if (reverbIdleTimer !== null) clearTimeout(reverbIdleTimer);
  reverbIdleTimer = null;
  if (appliedPerformanceMode === 'eco' && reverbWet === 0) {
    if (reverbConvolver.buffer) {
      const remaining = reverbTailUntil - audioCtx.currentTime;
      if (remaining <= 0) reverbConvolver.buffer = null;
      else {
        // Dejar sonar la cola actual antes de liberar el convolucionador.
        reverbIdleTimer = setTimeout(() => {
          reverbConvolver.buffer = null;
          reverbIdleTimer = null;
        }, remaining * 1000);
      }
    }
    return;
  }

  let impulse = reverbImpulses.get(appliedPerformanceMode);
  if (!impulse) {
    const channels = appliedPerformanceMode === 'eco' ? 1 : 2;
    impulse = buildImpulseResponse(audioCtx, REVERB_DURATIONS[appliedPerformanceMode], channels);
    reverbImpulses.set(appliedPerformanceMode, impulse);
  }
  if (reverbConvolver.buffer !== impulse) reverbConvolver.buffer = impulse;
}

export function applyPerformanceMode(mode = getState().performanceMode) {
  if (!audioCtx) return;
  appliedPerformanceMode = Object.hasOwn(REVERB_DURATIONS, mode) ? mode : 'normal';
  exprDriveNode.oversample = appliedPerformanceMode === 'studio' ? '2x' : 'none';
  drumGlueShaper.oversample = appliedPerformanceMode === 'eco' ? 'none' : '2x';
  updateReverbImpulse();
}

subscribe((_, keys) => {
  if (keys.includes('performanceMode')) applyPerformanceMode();
});

/**
 * Inicializa o devuelve el AudioContext y construye el grafo maestro.
 * DEBE invocarse síncronamente dentro de pointerdown / touchstart / keydown.
 */
export function ensureAudioUnlocked() {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!audioCtx) {
    audioCtx = new AudioCtx({ latencyHint: 'interactive' });

    // Compresor/limitador maestro para evitar clipping polifónico
    masterCompressor = audioCtx.createDynamicsCompressor();
    masterCompressor.threshold.setValueAtTime(-9.5, audioCtx.currentTime);
    masterCompressor.knee.setValueAtTime(10, audioCtx.currentTime);
    masterCompressor.ratio.setValueAtTime(4, audioCtx.currentTime);
    masterCompressor.attack.setValueAtTime(0.0035, audioCtx.currentTime);
    masterCompressor.release.setValueAtTime(0.14, audioCtx.currentTime);
    masterCompressor.connect(audioCtx.destination);

    // Bus de entrada del sintetizador
    synthInputBus = audioCtx.createGain();
    synthInputBus.gain.setValueAtTime(0.85, audioCtx.currentTime);

    const synthHighpass = audioCtx.createBiquadFilter();
    synthHighpass.type = 'highpass';
    synthHighpass.frequency.setValueAtTime(34, audioCtx.currentTime);
    synthHighpass.Q.setValueAtTime(0.7, audioCtx.currentTime);

    const synthPocketEq = audioCtx.createBiquadFilter();
    synthPocketEq.type = 'peaking';
    synthPocketEq.frequency.setValueAtTime(420, audioCtx.currentTime);
    synthPocketEq.Q.setValueAtTime(0.9, audioCtx.currentTime);
    synthPocketEq.gain.setValueAtTime(-2, audioCtx.currentTime);

    synthSidechainGain = audioCtx.createGain();
    synthSidechainGain.gain.setValueAtTime(1, audioCtx.currentTime);

    // Etapa 1 Eje Y: Filtro paso bajo resonante estilo Moog
    exprFilterNode = audioCtx.createBiquadFilter();
    exprFilterNode.type = 'lowpass';
    exprFilterNode.frequency.setValueAtTime(14000, audioCtx.currentTime);
    exprFilterNode.Q.setValueAtTime(1.1, audioCtx.currentTime);

    // Etapa 2 Eje Y: Saturación / Drive cálido con mezcla dry/wet
    if (!softClipCurve) softClipCurve = makeWarmDriveCurve(14);
    exprDriveNode = audioCtx.createWaveShaper();
    exprDriveNode.curve = softClipCurve;

    exprDriveDry = audioCtx.createGain();
    exprDriveDry.gain.setValueAtTime(1.0, audioCtx.currentTime);

    exprDriveWet = audioCtx.createGain();
    exprDriveWet.gain.setValueAtTime(0.0, audioCtx.currentTime);

    // Etapa 3 Eje Y: Volumen / Swell dinámico
    exprVolumeNode = audioCtx.createGain();
    exprVolumeNode.gain.setValueAtTime(1.0, audioCtx.currentTime);

    // Cableado serie/paralelo de la sección de expresión
    synthInputBus.connect(synthHighpass);
    synthHighpass.connect(synthPocketEq);
    synthPocketEq.connect(synthSidechainGain);
    synthSidechainGain.connect(exprFilterNode);
    exprFilterNode.connect(exprDriveDry);
    exprFilterNode.connect(exprDriveNode);
    exprDriveNode.connect(exprDriveWet);
    exprDriveDry.connect(exprVolumeNode);
    exprDriveWet.connect(exprVolumeNode);

    // Salida seca del sintetizador
    synthDryGain = audioCtx.createGain();
    synthDryGain.gain.setValueAtTime(0.92, audioCtx.currentTime);

    // Envío de Reverb (0 LEDs = 0.0 ganancia por defecto)
    reverbConvolver = audioCtx.createConvolver();
    reverbSendGain = audioCtx.createGain();
    reverbWet = REVERB_WET_LEVELS[getState().reverbLevel] ?? 0;
    reverbSendGain.gain.setValueAtTime(reverbWet, audioCtx.currentTime);

    exprVolumeNode.connect(synthDryGain);
    synthDryGain.connect(masterCompressor);

    exprVolumeNode.connect(reverbSendGain);
    reverbSendGain.connect(reverbConvolver);
    reverbConvolver.connect(masterCompressor);

    // Bus de Batería: 100% SECO, separado del envío de reverb del sintetizador (REGLAS_NO_ROMPER.md #4)
    drumBus = audioCtx.createGain();
    drumBus.gain.setValueAtTime(0.86, audioCtx.currentTime);
    const drumHighpass = audioCtx.createBiquadFilter();
    drumHighpass.type = 'highpass';
    drumHighpass.frequency.setValueAtTime(28, audioCtx.currentTime);
    drumHighpass.Q.setValueAtTime(0.7, audioCtx.currentTime);
    drumGlueShaper = audioCtx.createWaveShaper();
    drumGlueShaper.curve = Float32Array.from({ length: 2049 }, (_, i) => {
      const x = i / 1024 - 1;
      return x - x ** 5 / 5;
    });
    drumBus.connect(drumHighpass);
    drumHighpass.connect(drumGlueShaper);
    drumGlueShaper.connect(masterCompressor);

    // La base tiene su propia salida para conservar el máster como pista de música nueva.
    backingTrackBus = audioCtx.createGain();
    backingTrackBus.gain.setValueAtTime(getState().backingTrackVol, audioCtx.currentTime);
    backingTrackBus.connect(audioCtx.destination);

    // Bus de Metrónomo
    metroBus = audioCtx.createGain();
    metroBus.gain.setValueAtTime(0.65, audioCtx.currentTime);
    metroBus.connect(audioCtx.destination);
    applyPerformanceMode();
  }

  if (audioCtx.state === 'suspended') {
    audioCtx.resume();
  }

  return audioCtx;
}

export function getAudioContext() {
  return audioCtx || ensureAudioUnlocked();
}

export function getSynthDestination() {
  ensureAudioUnlocked();
  return synthInputBus;
}

export function getDrumDestination() {
  ensureAudioUnlocked();
  return drumBus;
}

// Repone el extremo de la rampa interrumpida para conservar su valor exacto
// en el siguiente bombo, incluso si ambos se programan en el mismo lookahead.
function anchorSidechain(when) {
  const gain = synthSidechainGain.gain;
  const futureIndex = sidechainPoints.findIndex(point => point.time >= when);
  const previous = sidechainPoints.at(futureIndex > 0 ? futureIndex - 1 : -1);
  const next = futureIndex < 0 ? null : sidechainPoints[futureIndex];
  const interpolating = next && futureIndex > 0;
  const value = interpolating
    ? previous.value + (next.value - previous.value) * (when - previous.time) / (next.time - previous.time)
    : next ? 1 : previous?.value ?? 1;

  gain.cancelScheduledValues(when);
  if (interpolating) gain.linearRampToValueAtTime(value, when);
  else gain.setValueAtTime(value, when);

  const pointsBefore = futureIndex < 0 ? sidechainPoints : sidechainPoints.slice(0, futureIndex);
  const firstFuture = pointsBefore.findIndex(point => point.time > audioCtx.currentTime);
  sidechainPoints = firstFuture < 0 ? pointsBefore.slice(-1) : pointsBefore.slice(Math.max(0, firstFuture - 1));
  sidechainPoints.push({ time: when, value });
}

function rampSidechain(value, time) {
  synthSidechainGain.gain.linearRampToValueAtTime(value, time);
  sidechainPoints.push({ time, value });
}

export function triggerSynthSidechain(when, strength = 1.0) {
  const { bpm, sidechainLevel } = getState();
  const depth = SIDECHAIN_DEPTHS[sidechainLevel];
  if (!audioCtx || !depth || !Number.isFinite(strength) || strength <= 0) return;

  const now = audioCtx.currentTime;
  const t = Number.isFinite(when) ? Math.max(now, when) : now;
  const target = Math.max(0.18, 1 - depth * strength);
  const attackEnd = t + 0.008;
  const beat = 60 / (Number.isFinite(bpm) && bpm > 0 ? bpm : 92);
  const recovery = Math.min(0.22, Math.max(0.11, beat * 0.34));
  anchorSidechain(t);
  rampSidechain(target, attackEnd);
  rampSidechain(target + (1 - target) * 0.72, attackEnd + recovery * 0.5);
  rampSidechain(1, attackEnd + recovery);
}

export function releaseSynthSidechain() {
  if (!audioCtx || sidechainPoints.length === 0) return;
  const now = audioCtx.currentTime;
  anchorSidechain(now);
  rampSidechain(1, now + 0.01);
}

export function getMetroDestination() {
  ensureAudioUnlocked();
  return metroBus;
}

export function getBackingTrackDestination() {
  ensureAudioUnlocked();
  return backingTrackBus;
}

export function setBackingTrackVolume(vol01) {
  const volume = safeParam(vol01, 0, 1.5);
  if (backingTrackBus) backingTrackBus.gain.setTargetAtTime(volume, audioCtx.currentTime, 0.02);
  setState({ backingTrackVol: volume });
}

export function getMasterOutputNode() {
  ensureAudioUnlocked();
  return masterCompressor;
}

/**
 * Actualiza el nivel de envío de Reverb (0 = apagada 100% seca, 1..3 LEDs)
 */
export function setReverbLevel(level) {
  if (typeof window === 'undefined') return;
  ensureAudioUnlocked();
  const idx = Math.max(0, Math.min(3, Math.round(Number(level) || 0)));
  const now = audioCtx.currentTime;
  if (reverbWet && idx === 0) reverbTailUntil = now + reverbConvolver.buffer.duration + 0.15;
  reverbWet = REVERB_WET_LEVELS[idx];
  updateReverbImpulse();
  reverbSendGain.gain.cancelScheduledValues(now);
  reverbSendGain.gain.setTargetAtTime(reverbWet, now, 0.025);
}

/**
 * Modula en tiempo real el parámetro elegido para el Eje Y (0.0 abajo .. 1.0 arriba)
 * Cuando se suelta la tecla, resetExpression() devuelve la cadena a su estado neutro.
 */
export function applyYAxisExpression(yNorm, mode = getState().yAxisMode) {
  if (!audioCtx) return;
  const y = Math.max(0, Math.min(1, Number(yNorm) ?? 0.75));
  const now = audioCtx.currentTime;

  if (mode === 'filter') {
    // Filtro paso bajo musical: de 320 Hz (abajo) a 14000 Hz (arriba), Q suave sin silbidos al soltar
    const cutoff = safeParam(320 * Math.pow(44, y), 280, 15000);
    const resonance = 1.0 + Math.sin(y * Math.PI) * 1.35;
    exprFilterNode.frequency.setTargetAtTime(cutoff, now, 0.018);
    exprFilterNode.Q.setTargetAtTime(resonance, now, 0.018);
    exprVolumeNode.gain.setTargetAtTime(1.0, now, 0.02);
    exprDriveWet.gain.setTargetAtTime(0.0, now, 0.02);
    exprDriveDry.gain.setTargetAtTime(1.0, now, 0.02);
  } else if (mode === 'volume') {
    // Swell dinámico expresivo: de 0.22 a 1.25
    const gain = 0.22 + y * 1.03;
    exprVolumeNode.gain.setTargetAtTime(gain, now, 0.018);
    exprFilterNode.frequency.setTargetAtTime(14000, now, 0.02);
    exprFilterNode.Q.setTargetAtTime(1.0, now, 0.02);
    exprDriveWet.gain.setTargetAtTime(0.0, now, 0.02);
    exprDriveDry.gain.setTargetAtTime(1.0, now, 0.02);
  } else if (mode === 'drive') {
    // Saturación cálida progresiva
    const wet = Math.min(0.88, y * 0.90);
    const dry = 1.0 - wet * 0.55;
    exprDriveWet.gain.setTargetAtTime(wet, now, 0.018);
    exprDriveDry.gain.setTargetAtTime(dry, now, 0.018);
    exprFilterNode.frequency.setTargetAtTime(safeParam(2200 + y * 10000), now, 0.02);
    exprFilterNode.Q.setTargetAtTime(1.1 + y * 0.8, now, 0.02);
    exprVolumeNode.gain.setTargetAtTime(1.0, now, 0.02);
  }
}

export function resetYAxisExpression() {
  if (!audioCtx) return;
  const now = audioCtx.currentTime;
  exprFilterNode.frequency.setTargetAtTime(14000, now, 0.04);
  exprFilterNode.Q.setTargetAtTime(1.0, now, 0.04);
  exprVolumeNode.gain.setTargetAtTime(1.0, now, 0.04);
  exprDriveWet.gain.setTargetAtTime(0.0, now, 0.04);
  exprDriveDry.gain.setTargetAtTime(1.0, now, 0.04);
}

/**
 * Síntesis del clic de metrónomo (madera/cristal de alta definición)
 */
export function triggerMetronomeClick(when = null, isDownbeat = false) {
  const ctx = ensureAudioUnlocked();
  const t = when !== null ? Math.max(ctx.currentTime, when) : ctx.currentTime;

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = 'triangle';
  const baseFreq = isDownbeat ? 1320 : 880;
  osc.frequency.setValueAtTime(baseFreq, t);
  osc.frequency.exponentialRampToValueAtTime(safeParam(baseFreq * 0.55), t + 0.035);

  const peak = isDownbeat ? 0.45 : 0.26;
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.linearRampToValueAtTime(peak, t + 0.002);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.042);

  osc.connect(gain);
  gain.connect(getMetroDestination());

  osc.start(t);
  const endsAt = t + 0.048;
  osc.stop(endsAt);
  return {
    startsAt: t,
    endsAt,
    stop() {
      gain.disconnect();
      osc.stop(ctx.currentTime);
    }
  };
}
