/**
 * state.js — Estado único reactivo y persistencia localStorage para ÓRBITA
 */

import { CUSTOM_SCALE_PRESETS, sanitizeCustomScale } from './theory.js';

const STORAGE_KEY = 'orbita_v4_config_v1';
export const DEFAULT_CAMERA_ZOOM = 0.78;
export const isValidCameraZoom = value => Number.isFinite(value) && value >= 0.55 && value <= 1.50;

const DEFAULT_STATE = {
  // Tonalidad y escala
  rootSemitone: 0,       // 0 = DO, 1 = DO#, ..., 11 = SI
  scaleMode: 'M',        // 'M' | 'm' | 'custom'
  customScale: sanitizeCustomScale(CUSTOM_SCALE_PRESETS[0].degrees),
  customPresetId: 'major',

  // Preferencias
  lang: 'auto',
  notation: 'solfege',
  performanceMode: 'normal',
  micFilterLevel: 0,
  micSource: 'auto',
  cameraEnabled: false,
  cameraZoom: DEFAULT_CAMERA_ZOOM,
  tutorialDone: false,

  // Bloque izquierdo (4 controles)
  playMode: 'chord',     // 'chord' (Acordes - LED ámbar) | 'melody' (Melodía - LED esmeralda)
  humanize: 0,           // 0..3 LEDs cian
  reverbLevel: 0,        // 0..3 LEDs violeta (ESTRICTAMENTE 0 POR DEFECTO - REGLA 4)
  accompaniment: 0,      // 0 = Manual (apagado), 1..9 = hueco activo de selectedAccompaniments
  selectedAccompaniments: [0, 1, 2, 3, 4, 5, 6, 7, 8], // 9 huecos elegidos del banco de 50 acompañamientos

  // Header controls
  yAxisMode: 'filter',   // 'filter' (Filtro) | 'volume' (Volumen) | 'drive' (Distorsión)
  keyStrike: true,       // ⚡ ON = golpe directo + patrón; OFF = Pure Gate

  // Octava y Sonido
  octaveOffset: 0,       // -2, -1, 0, +1, +2
  activeSoundSlot: 0,    // 0..8 (mostrado como 1..9)
  selectedSounds: [0, 1, 2, 3, 4, 5, 6, 7, 8], // Banco comercial 2026

  // Tempo, Metrónomo y Batería
  bpm: 92,               // 40..220 BPM
  metronomeEnabled: false, // ESTRICTAMENTE false en reposo (REGLA 1)
  activeDrumSlot: 0,     // 0..8 (mostrado como 1..9)
  selectedDrums: [0, 1, 2, 3, 4, 5, 6, 7, 8],
  drumPlaying: false,
  sidechainLevel: 2,
  fillLevel: 2,

  // Progresiones
  progressionIndex: -1,
  progressionOctave: 0,
  progressionPlaying: false,
  autoHarmonizer: true,

  // Looper
  looperState: 'idle',   // 'idle' | 'countin' | 'recording' | 'playing'
  loopBars: 0,           // 0, 1, 2, 4, 8
  loadedTrackName: '',
  loadedTrackDuration: 0,
  backingTrackVol: 0.90,
  backingTrackPlaying: false,
  currentBeat: -1,       // -1 en reposo, 0..3 en marcha
  currentStep: 0         // 0..15
};

const configValidators = {
  scaleMode: value => ['M', 'm', 'custom'].includes(value),
  customPresetId: value => CUSTOM_SCALE_PRESETS.some(preset => preset.id === value),
  lang: value => ['auto', 'es', 'en'].includes(value),
  notation: value => ['solfege', 'letter'].includes(value),
  performanceMode: value => ['eco', 'normal', 'studio'].includes(value),
  micFilterLevel: value => [0, 1, 2, 3].includes(value),
  micSource: value => ['auto', 'internal', 'external'].includes(value),
  backingTrackVol: value => Number.isFinite(value) && value >= 0 && value <= 1.5,
  cameraEnabled: value => typeof value === 'boolean',
  cameraZoom: isValidCameraZoom,
  progressionIndex: value => Number.isInteger(value) && value >= -1 && value <= 31,
  progressionOctave: value => [-1, 0, 1].includes(value),
  autoHarmonizer: value => typeof value === 'boolean',
  sidechainLevel: value => [0, 1, 2, 3].includes(value),
  fillLevel: value => [0, 1, 2, 3].includes(value),
  tutorialDone: value => typeof value === 'boolean'
};

const persistentKeys = [
  ...Object.keys(configValidators), 'selectedSounds', 'selectedDrums', 'selectedAccompaniments',
  'rootSemitone', 'customScale', 'bpm', 'yAxisMode', 'keyStrike'
];

function loadPersistedConfig() {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    const safe = {};

    if (Array.isArray(parsed.selectedSounds) && parsed.selectedSounds.length >= 1 && parsed.selectedSounds.length <= 9) {
      safe.selectedSounds = parsed.selectedSounds.map(n => Math.max(0, Math.min(49, Number(n) || 0)));
    }
    if (Array.isArray(parsed.selectedDrums) && parsed.selectedDrums.length >= 1 && parsed.selectedDrums.length <= 9) {
      safe.selectedDrums = parsed.selectedDrums.map(n => Math.max(0, Math.min(49, Number(n) || 0)));
    }
    if (Array.isArray(parsed.selectedAccompaniments) && parsed.selectedAccompaniments.length >= 1 && parsed.selectedAccompaniments.length <= 9) {
      safe.selectedAccompaniments = parsed.selectedAccompaniments.map(n => Math.max(0, Math.min(49, Number(n) || 0)));
    }
    if (typeof parsed.rootSemitone === 'number') {
      safe.rootSemitone = ((Math.round(parsed.rootSemitone) % 12) + 12) % 12;
    }
    if (typeof parsed.bpm === 'number' && parsed.bpm >= 40 && parsed.bpm <= 220) {
      safe.bpm = Math.round(parsed.bpm);
    }
    if (['filter', 'volume', 'drive'].includes(parsed.yAxisMode)) {
      safe.yAxisMode = parsed.yAxisMode;
    }
    if (typeof parsed.keyStrike === 'boolean') {
      safe.keyStrike = parsed.keyStrike;
    }
    for (const [key, isValid] of Object.entries(configValidators)) {
      if (isValid(parsed[key])) safe[key] = parsed[key];
    }
    const preset = CUSTOM_SCALE_PRESETS.find(({ id }) => id === safe.customPresetId);
    safe.customScale = sanitizeCustomScale(parsed.customScale ?? preset?.degrees);
    return safe;
  } catch (_) {
    return {};
  }
}

const state = {
  ...DEFAULT_STATE,
  ...loadPersistedConfig()
};

const listeners = new Set();

export function getState() {
  return state;
}

export function setState(patch) {
  let changed = false;
  const changedKeys = [];
  for (const [k, value] of Object.entries(patch)) {
    const isValid = Object.hasOwn(configValidators, k) && configValidators[k];
    if (isValid && !isValid(value)) continue;
    if (k === 'progressionPlaying' && typeof value !== 'boolean') continue;
    const v = k === 'customScale' ? sanitizeCustomScale(value) : value;
    if (state[k] !== v) {
      state[k] = v;
      changed = true;
      changedKeys.push(k);
    }
  }
  if (changed) {
    if (changedKeys.some(key => persistentKeys.includes(key))) persistConfig();
    for (const fn of listeners) {
      fn(state, changedKeys);
    }
  }
  return state;
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function persistConfig() {
  try {
    if (typeof localStorage === 'undefined') return;
    const toSave = Object.fromEntries(persistentKeys.map(key => [key, state[key]]));
    localStorage.setItem(STORAGE_KEY, JSON.stringify(toSave));
  } catch (_) {}
}
