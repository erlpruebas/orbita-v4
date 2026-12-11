import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import {
  CUSTOM_SCALE_PRESETS,
  INTERVAL_ROMANS,
  ROMAN_DEGREES,
  VALID_CUSTOM_QUALITIES,
  adaptMelodyNoteToChord,
  formatChordLabel,
  getActiveChordContext,
  getDegreeTriggerNotes,
  getDiatonicDegrees,
  getNoteNameTitle,
  getNoteNameUpper,
  getRelativePair,
  midiToFreq,
  sanitizeCustomScale
} from '../js/theory.js';
import { detectSystemLang, INTERVAL_LABELS, resolveLang, SHORT_INTERVAL_LABELS, t } from '../js/i18n.js';
import {
  ACCOMPANIMENT_PATTERNS, buildPatternGrid, getActiveAccompanimentPattern, onMasterClockStep,
  resolveActiveStepEvent, stopAllAccompaniment
} from '../js/accompaniment.js';
import { BEAT_DICE_RECIPES, rollBeatDice, rollSingleBankSlot9 } from '../js/beat-dice.js';
import { POPULAR_PROGRESSIONS, selectProgression, setProgressionVisualCallback } from '../js/progressions.js';
import { getState, setState } from '../js/state.js';
import {
  getBackingTrackDestination, getDrumDestination, getMasterOutputNode, getSynthDestination, setBackingTrackVolume,
  setReverbLevel, triggerSynthSidechain
} from '../js/audio-core.js';
import {
  DRUM_PATTERNS, getActiveDrumPattern, getActiveDrumSwing, getActiveHarmonicRootMidi, getDrumSwingDelay,
  playDrumPreviewOnce, setActiveHarmonicRootMidi, setKeyboard808Midi,
  stopActiveBassDrums, stopDrumPreview, triggerDrumPatternStep
} from '../js/drum-engine.js';
import {
  dbToMeterRatio, linearPeakToDb, readLiveMasterMeter, getMasterCompPreset,
  buildFilteredVoiceSamples, getVoiceFilterPreset, getCurrentPreviewPositionSec, getStudioVoicePeaks,
  cancelDemoCountIn, isDemoCountIn, isDemoRecording, isDemoRecordingOrCountIn,
  getSavedVoiceSyncMs, saveVoiceSyncMs,
  renderFinalMixBuffer, renderFinalMixWav, startDemoPreviewPlayback, stopDemoPreviewPlayback,
  startDemoRecording, stopDemoRecording, updateLivePreviewMix
} from '../js/demo-recorder.js';
import { measureAcousticLagFromCountIn } from '../js/voice-filter.js';
import { acquireVocalMicrophoneStream, classifyMicDevice, probeStreamSignal } from '../js/mic-devices.js';
import { drawCameraFramed, encodeShortVideo, prepareFrontCamera, VIDEO_STYLES } from '../js/short-video.js';
import { SYNTH_PRESETS, getPresetById, spawnSingleNoteVoice, startHumanizedVoiceGroup } from '../js/synth-presets.js';
import { initKeyboardUI } from '../js/ui-keyboard.js';
import { renderConfigModalList } from '../js/ui-modals.js';
import { analyzePitchSamples, detectPitchYIN } from '../js/tonality-engine.js';
import {
  clearTonalityBuffer, registerTonalityUIUpdater, simulateSingingScaleDemo, stopChromaticReferenceNote
} from '../js/tonality-mic.js';
import {
  exportLooperSnapshot,
  extractTempoFromFilename,
  getDebugTelemetry,
  getLoadedBackingTrackBuffer,
  getTransportSnapshot,
  hasLoadedBackingTrack,
  importLooperSnapshot,
  loadLooperAudioBuffer,
  loadLooperAudioFile,
  onBpmChanged,
  pressLooperClear,
  pressLooperPlayStop,
  pressLooperRec,
  startArmedTransportAt,
  stopAllTransportForPlayback,
  toggleDrumPlayback,
  toggleProgressionPlayback
} from '../js/clock-looper.js';
import {
  buildSessionPayload,
  deleteSession,
  listSessions,
  loadSession,
  renameSession,
  saveCurrentSession
} from '../js/sessions.js';

function vocalPhrase(root, mode, cents = 0) {
  const scale = mode === 'M' ? [0, 2, 4, 5, 7, 9, 11] : [0, 2, 3, 5, 7, 8, 10];
  const phrase = [[0, 9], [2, 6], [1, 4], [3, 5], [4, 10], [5, 4], [6, 3], [4, 6], [0, 14]];
  let timestamp = 0;
  return phrase.flatMap(([degree, count]) => {
    const note = Array.from({ length: count }, (_, frame) => {
      const sample = {
        timestamp,
        midiFloat: 60 + root + scale[degree] + cents / 100 + 0.06 * Math.sin(frame),
        clarity: 0.95,
        rms: 0.045 + 0.02 * Math.sin(Math.PI * frame / count)
      };
      timestamp += 35;
      return sample;
    });
    timestamp += 30;
    return note;
  });
}

test('el analizador acierta los 72 pares relativos a 0 y ±35 cents', () => {
  for (const cents of [0, -35, 35]) {
    for (const mode of ['M', 'm']) {
      for (let root = 0; root < 12; root++) {
        const { topPair } = analyzePitchSamples(vocalPhrase(root, mode, cents));
        const expected = mode === 'M' ? [root, (root + 9) % 12] : [(root + 3) % 12, root];
        assert.deepEqual([topPair?.majorRoot, topPair?.minorRoot], expected, `${mode} ${root}, ${cents} c`);
      }
    }
  }
});

test('el analizador estima la desafinación global de −35 cents', () => {
  const { tuningOffsetCents } = analyzePitchSamples(vocalPhrase(0, 'm', -35));
  assert.ok(tuningOffsetCents >= -40 && tuningOffsetCents <= -25, `${tuningOffsetCents} c`);
});

test('el mapa de uso conserva la nota dominante y descarta un pico de octava y el ruido débil', () => {
  const passage = (midiFloat, count, start, rms = 0.08) => Array.from({ length: count }, (_, i) => ({
    timestamp: start + i * 35, midiFloat, clarity: 0.95, rms
  }));
  const samples = [...passage(60, 28, 0), ...passage(66, 3, 1050), ...passage(62, 12, 1250, 0.01)];
  const clean = analyzePitchSamples(samples);
  samples.splice(14, 0, { timestamp: 14 * 35 - 1, midiFloat: 72, clarity: 1, rms: 0.12 });
  const result = analyzePitchSamples(samples);
  assert.deepEqual(result, clean);
  assert.equal(result.voicedFrames, 31);
  assert.equal(result.heatLevels[0], 4);
  assert.equal(result.normPercentages[0], 100);
  assert.equal(result.heatLevels[6], 1);
  assert.equal(result.heatLevels[2], 0);
});

test('YIN usa el tramo reciente y el rango vocal de 65 a 850 Hz', () => {
  for (const sampleRate of [44100, 48000]) {
    const wave = (freq, amplitude = 0.1) => Float32Array.from({ length: 4096 }, (_, i) =>
      amplitude * Math.sin(2 * Math.PI * freq * i / sampleRate));
    for (const freq of [65, 110, 440, 850]) {
      const result = detectPitchYIN(wave(freq), sampleRate);
      assert.ok(result && Math.abs(result.freq - freq) < 1, `${freq} Hz a ${sampleRate} Hz`);
      assert.ok(result.clarity >= 0.95);
      assert.ok(result.rms > 0.06 && result.rms < 0.08);
    }
    const changing = wave(220);
    changing.set(wave(330).subarray(1600), 1600);
    assert.ok(Math.abs(detectPitchYIN(changing, sampleRate).freq - 330) < 1);
    assert.equal(detectPitchYIN(wave(220, 0.005), sampleRate), null);
    assert.equal(detectPitchYIN(wave(60), sampleRate), null);
    assert.equal(detectPitchYIN(wave(1000), sampleRate), null);
  }
});

test('el analizador devuelve un mapa vacío mientras faltan frames', () => {
  assert.deepEqual(analyzePitchSamples(vocalPhrase(0, 'M').slice(0, 3)), {
    heatLevels: Array(12).fill(0),
    normPercentages: Array(12).fill(0),
    tuningOffsetCents: 0,
    topPair: null,
    secondPair: null,
    margin: 0,
    voicedFrames: 0
  });
});

function memoryStorage() {
  const values = new Map();
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value))
  };
}

function replaceGlobal(context, name, value) {
  const original = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { value, writable: true, configurable: true });
  context.after(() => {
    if (original) Object.defineProperty(globalThis, name, original);
    else delete globalThis[name];
  });
}

const andalusian = CUSTOM_SCALE_PRESETS.find(({ id }) => id === 'andalusian');

test('la escala Custom transpone la Cadencia Andaluza de La m a Si m', () => {
  const a = getDiatonicDegrees(9, 'custom', 0, andalusian.degrees);
  const b = getDiatonicDegrees(11, 'custom', 0, andalusian.degrees);

  assert.deepEqual(a.map(degree => degree.chordLabel), ['Lam', 'Sim', 'Do', 'Rem', 'Mi', 'Fa', 'Sol']);
  assert.deepEqual(b.map(degree => degree.chordLabel), ['Sim', 'Do#m', 'Re', 'Mim', 'Fa#', 'Sol', 'La']);
  assert.deepEqual(a.map(degree => degree.roman), ROMAN_DEGREES);
  assert.deepEqual(a.map(degree => degree.intervalRoman), ['I', 'II', 'bIII', 'IV', 'V', 'bVI', 'bVII']);
  assert.deepEqual(b.map(degree => degree.intervalRoman), a.map(degree => degree.intervalRoman));
  assert.deepEqual(b.map(degree => degree.intervalSemitones), [0, 2, 3, 5, 7, 8, 10]);
  assert.deepEqual(b.map(degree => degree.triadMidi), a.map(degree => degree.triadMidi.map(note => note + 2)));

  const state = { rootSemitone: 9, scaleMode: 'custom', octaveOffset: 0, customScale: andalusian.degrees, notation: 'letter' };
  assert.deepEqual(getDegreeTriggerNotes(4, { ...state, playMode: 'chord' }), [76, 80, 83]);
  assert.deepEqual(getDegreeTriggerNotes(4, { ...state, playMode: 'melody' }), [76]);
});

test('los ocho presets mantienen su armonía y Custom admite M, m y 7', () => {
  const expected = {
    major: ['0M', '2m', '4m', '5M', '7M', '9m', '11m'],
    minor: ['0m', '2m', '3M', '5m', '7m', '8M', '10M'],
    andalusian: ['0m', '2m', '3M', '5m', '7M', '8M', '10M'],
    harmonic_minor: ['0m', '2m', '3M', '5m', '7M', '8M', '11m'],
    dorian: ['0m', '2m', '3M', '5M', '7m', '9m', '10M'],
    mixolydian: ['0M', '2m', '4m', '5M', '7m', '9m', '10M'],
    epic_ballad: ['0M', '2m', '4m', '5m', '7M', '8M', '10M'],
    lydian: ['0M', '2M', '4m', '6m', '7M', '9m', '11m']
  };
  assert.equal(CUSTOM_SCALE_PRESETS.length, 8);
  assert.deepEqual(VALID_CUSTOM_QUALITIES, ['M', 'm', '7']);
  for (const { id, degrees } of CUSTOM_SCALE_PRESETS) {
    assert.deepEqual(degrees.map(({ semitones, quality }) => `${semitones}${quality}`), expected[id]);
  }

  const cleaned = sanitizeCustomScale([
    { semitones: 11, quality: 'M7' },
    { semitones: -1, quality: 'M' },
    { semitones: 1.5, quality: 'sus4' },
    { semitones: 12, quality: 'aug' },
    { semitones: 8, quality: 'dim' },
    { semitones: 0, quality: 'm' },
    { semitones: '3', quality: '7' },
    { semitones: 0, quality: 'M' }
  ]);
  assert.deepEqual(cleaned, [
    { semitones: 11, quality: 'M' },
    { semitones: 2, quality: 'M' },
    { semitones: 4, quality: 'm' },
    { semitones: 5, quality: 'M' },
    { semitones: 8, quality: 'm' },
    { semitones: 0, quality: 'm' },
    { semitones: 11, quality: '7' }
  ]);
  assert.deepEqual(sanitizeCustomScale(null), CUSTOM_SCALE_PRESETS[0].degrees);
  assert.notEqual(sanitizeCustomScale(null)[0], CUSTOM_SCALE_PRESETS[0].degrees[0]);
  assert.deepEqual(getDiatonicDegrees(0, 'M')[6].triadMidi, [71, 74, 78]);
  assert.deepEqual(getDiatonicDegrees(0, 'm')[1].triadMidi, [62, 65, 69]);
  const customScale = andalusian.degrees.map((degree, index) => index === 4 ? { ...degree, quality: '7' } : degree);
  const degree = getDiatonicDegrees(9, 'custom', 0, customScale)[4];
  assert.equal(degree.chordLabel, 'Mi7');
  assert.deepEqual(degree.triadMidi.map(note => note - degree.rootMidi), [0, 4, 7, 10]);
  assert.equal(degree.seventhMidi, degree.triadMidi[3]);
  assert.deepEqual(getDegreeTriggerNotes(4, { rootSemitone: 9, scaleMode: 'custom', octaveOffset: 0,
    customScale, playMode: 'chord' }), [76, 80, 83, 86]);
});

test('la notación solfeo y por letras cambia las etiquetas y conserva el MIDI', () => {
  assert.equal(getNoteNameUpper(1), 'DO#');
  assert.equal(getNoteNameTitle(1), 'Do#');
  assert.equal(getNoteNameUpper(13, 'letter'), 'C#');
  assert.equal(getNoteNameTitle(-1, 'letter'), 'B');
  assert.equal(formatChordLabel(11, 'm', 'letter'), 'Bm');
  assert.equal(formatChordLabel(4, '7'), 'Mi7');
  assert.equal(formatChordLabel(7, '7', 'letter'), 'G7');
  assert.equal(getRelativePair(9, 'm').combinedLabel, 'Do M / La m');
  assert.equal(getRelativePair(9, 'm', 'letter').combinedLabel, 'C M / A m');

  const solfege = getDiatonicDegrees(0, 'M', 1);
  const letter = getDiatonicDegrees(0, 'M', 1, null, 'letter');
  assert.equal(solfege[0].melodyLabel, 'Do5');
  assert.equal(letter[0].melodyLabel, 'C5');
  assert.deepEqual(letter.map(degree => degree.triadMidi), solfege.map(degree => degree.triadMidi));
});

test('el armonizador corrige disonancias por semitono y conserva las notas de color', () => {
  const mi = getDiatonicDegrees(9, 'custom', 0, andalusian.degrees)[4].triadMidi;
  const mi7 = [...mi, mi[0] + 10];
  const doMayor = [60, 64, 67];
  const doMenor = [60, 63, 67];
  const laMenor = [69, 72, 76];
  const cases = [
    [79, mi, 1],  // Sol sobre Mi
    [77, mi, -1], // Fa sobre Mi
    [71, [65, 69, 72], 1], // Si sobre Fa
    [65, doMayor, -1], // Fa sobre Do
    [75, mi7, 1], // Re# sobre Mi7
    [68, doMenor, -1], // Choque con la quinta
    [71, doMenor, 1], // Sensible sobre Do menor
    [62, doMayor, 0], // Novena mayor
    [62, doMenor, 0],
    [69, doMayor, 0], // Sexta mayor
    [74, laMenor, 0], // Cuarta justa sobre La menor
    [62, mi7, 0], // Séptima del acorde en otra octava
    [71, doMayor, 0], // Sensible sobre Do mayor
    [66, [60, 65, 68], -1] // Tritono sin quinta justa
  ];
  for (const [midi, chord, shift] of cases) {
    assert.deepEqual(adaptMelodyNoteToChord(midi, chord), { midi: midi + shift, adapted: shift !== 0, shift });
  }
  for (const [midi, chord] of [[60.5, doMayor], [60, null], [60, []]]) {
    assert.deepEqual(adaptMelodyNoteToChord(midi, chord), { midi, adapted: false, shift: 0 });
  }
});

test('el idioma automático detecta es* y usa español si no existe navigator', context => {
  replaceGlobal(context, 'navigator', undefined);
  assert.equal(detectSystemLang(), 'es');
  assert.equal(resolveLang('auto'), 'es');
  assert.equal(resolveLang('en'), 'en');
  globalThis.navigator = { language: 'es-MX' };
  assert.equal(detectSystemLang(), 'es');
  globalThis.navigator = { language: 'fr-FR' };
  assert.equal(resolveLang('auto'), 'en');
  assert.equal(resolveLang('es'), 'es');
});

test('las familias de textos y los doce intervalos están disponibles en español e inglés', () => {
  const translations = [
    ['header.help', 'Ayuda', 'Help'],
    ['bank.title', 'BANCO 50 → 9', 'BANK 50 → 9'],
    ['bank.config', 'CONFIG', 'SETTINGS'],
    ['custom.presets.andalusian.name', 'Cadencia Andaluza', 'Andalusian Cadence'],
    ['custom.quality.7', 'Séptima (7)', 'Seventh (7)'],
    ['config.autoHarmonizer', 'Armonizador automático', 'Automatic harmonizer'],
    ['config.notation', 'Notación musical', 'Note notation'],
    ['studio.filter', 'Filtro voz', 'Voice filter'],
    ['studio.seekHint', 'Toca la onda para saltar a cualquier punto.', 'Tap the waveform to jump to any point.'],
    ['config.camera.on', 'Cámara frontal activada', 'Front camera on'],
    ['progressions.reggaeton.name', 'Urbano / Reggaeton', 'Urban / Reggaeton'],
    ['sessions.save', 'Guardar canción', 'Save song'],
    ['tonality.title', 'DETECTOR DE TONALIDAD (20s)', 'KEY DETECTOR (20s)'],
    ['studio.video.share', 'Compartir vídeo', 'Share video'],
    ['help.title', 'Centro de Ayuda', 'Help Center'],
    ['tutorial.decision.title', '¿Quieres empezar ya?', 'Ready to start?']
  ];
  for (const [key, es, en] of translations) {
    assert.equal(t(key, 'es'), es);
    assert.equal(t(key, 'en'), en);
  }
  assert.equal(t('tutorial.progress', 'es', { step: 2, total: 4 }), 'Paso 2 de 4');
  assert.equal(t('tutorial.progress', 'en', { step: 2, total: 4 }), 'Step 2 of 4');
  assert.equal(t('unknown.key', 'en'), 'unknown.key');
  assert.deepEqual(INTERVAL_LABELS.es, [
    'Unísono (1ª)', '2ª menor', '2ª mayor', '3ª menor', '3ª mayor', '4ª justa',
    'Tritono', '5ª justa', '6ª menor', '6ª mayor', '7ª menor', '7ª mayor'
  ]);
  assert.deepEqual(INTERVAL_LABELS.en, [
    'Unison (1st)', 'Minor 2nd', 'Major 2nd', 'Minor 3rd', 'Major 3rd', 'Perfect 4th',
    'Tritone', 'Perfect 5th', 'Minor 6th', 'Major 6th', 'Minor 7th', 'Major 7th'
  ]);
  assert.deepEqual(INTERVAL_ROMANS, ['I', 'bII', 'II', 'bIII', 'III', 'IV', 'bV', 'V', 'bVI', 'VI', 'bVII', 'VII']);
  assert.equal(SHORT_INTERVAL_LABELS.es.length, INTERVAL_ROMANS.length);
  assert.equal(SHORT_INTERVAL_LABELS.en.length, INTERVAL_ROMANS.length);
  assert.equal(SHORT_INTERVAL_LABELS.es[7], '5ªJ');
  assert.equal(SHORT_INTERVAL_LABELS.en[7], 'P5');
});

test('hay 32 progresiones únicas con grados del 0 al 6 y selección circular', context => {
  const previous = getState().progressionIndex;
  context.after(() => setState({ progressionIndex: previous }));
  assert.equal(POPULAR_PROGRESSIONS.length, 32);
  assert.equal(new Set(POPULAR_PROGRESSIONS.map(prog => prog.id)).size, 32);
  assert.equal(new Set(POPULAR_PROGRESSIONS.map(prog => prog.roman)).size, 32);
  for (const prog of POPULAR_PROGRESSIONS) {
    assert.ok(prog.nameEs && prog.nameEn && prog.genreEs && prog.genreEn);
    assert.ok(prog.degrees.every(degree => Number.isInteger(degree) && degree >= 0 && degree <= 6));
    assert.equal(prog.roman, prog.degrees.map(degree => ROMAN_DEGREES[degree]).join(' - '));
    assert.equal(t(`progressions.${prog.id}.name`, 'es'), prog.nameEs);
    assert.equal(t(`progressions.${prog.id}.name`, 'en'), prog.nameEn);
    assert.equal(t(`progressions.${prog.id}.genre`, 'es'), prog.genreEs);
    assert.equal(t(`progressions.${prog.id}.genre`, 'en'), prog.genreEn);
  }
  assert.deepEqual(POPULAR_PROGRESSIONS.map(({ id, degrees }) => [id, degrees]), [
    ['trap_dark', [0, 5]], ['dark_descent', [0, 5, 2, 6]], ['andalusian', [0, 6, 5, 4]],
    ['reggaeton', [5, 3, 0, 4]], ['trap_tension', [0, 3, 5, 4]], ['minor_circle', [0, 3, 6, 2]],
    ['afro_sunset', [3, 6, 2, 5]], ['pluggnb_dream', [0, 5, 3, 4]], ['pluggnb_night', [0, 3, 6, 5]],
    ['indie_bittersweet', [0, 2, 5, 3]], ['bedroom_jazz', [0, 5, 1, 4]], ['ukg_club', [5, 4, 3, 4]],
    ['afro_vamp', [0, 3]], ['hiphop_loop', [0, 4]], ['indie_emotive', [3, 4, 2, 5]], ['urban_anthem', [5, 6, 0, 0]],
    ['universal_pop', [0, 4, 5, 3]], ['indie_anthem', [3, 0, 4, 5]], ['neo_soul_walk', [3, 2, 1, 0]],
    ['urban_bounce', [0, 6, 5, 6]], ['latin_flow', [0, 4, 5, 2]], ['dark_vamp', [0, 6]],
    ['dream_pop', [3, 4, 0, 5]], ['emotional_rnb', [1, 4, 0, 5]], ['afro_groove', [0, 3, 4, 3]],
    ['house_lift', [5, 3, 4, 2]], ['nostalgic_rise', [0, 2, 3, 4]], ['trap_climb', [0, 5, 3, 6]],
    ['chill_loop', [3, 0]], ['urban_minor_cadence', [0, 6, 3, 4]], ['synth_drive', [5, 6, 0, 4]],
    ['pachelbel', [0, 4, 5, 2, 3, 0, 3, 4]]
  ]);
  assert.equal(selectProgression(-1, true), -1);
  assert.equal(getState().progressionIndex, -1);
  for (let index = 0; index <= 31; index++) {
    assert.equal(selectProgression(1), index);
    assert.equal(getState().progressionIndex, index);
  }
  setState({ progressionIndex: 32 });
  assert.equal(getState().progressionIndex, 31);
  assert.equal(selectProgression(1), -1);
  assert.equal(getState().progressionIndex, -1);
  assert.equal(selectProgression(-1), 31);
  assert.equal(getState().progressionIndex, 31);
});

test('los 50 patrones de acompañamiento conservan sus IDs y los modernos frasean en varios registros', () => {
  assert.deepEqual(ACCOMPANIMENT_PATTERNS.map(({ id }) => id), Array.from({ length: 50 }, (_, id) => id));
  assert.equal(new Set(ACCOMPANIMENT_PATTERNS.map(({ name }) => name)).size, 50);
  assert.deepEqual(ACCOMPANIMENT_PATTERNS.slice(0, 9).map(({ name }) => name), [
    'Trap Minimal Dark', 'Dembow Bounce', 'Pluggnb Dream', 'R&B Slow Swell',
    'Afro Pluck Groove', 'UKG Chop Stabs', 'Indie Chorus Band', 'Club Sidechain Pulse', 'Full Beat Arreglo'
  ]);
  assert.deepEqual([2, 14, 37].map(id => ACCOMPANIMENT_PATTERNS[id]), [
    { id: 2, name: 'Pluggnb Dream', category: 'Pluggnb · Acordes soñadores' },
    { id: 14, name: 'Arpegio Cristal', category: 'Arpegio · Tríada abierta' },
    { id: 37, name: 'Acordes Lo-Fi Chillhop', category: 'Urbano · Tríadas cálidas' }
  ]);
  const [degree] = getDiatonicDegrees(0, 'm');
  for (const { id } of ACCOMPANIMENT_PATTERNS) {
    const bars = [0, 1, 2, 3].map(bar => buildPatternGrid(id, degree, bar));
    assert.ok(bars.every(grid => grid.length === 16 && grid[0]?.notes.length));
    for (const event of bars.flat().filter(Boolean)) {
      assert.ok(event.notes.every(note => Number.isInteger(note) && note >= 0 && note <= 127));
      assert.ok(event.durSteps > 0);
    }
    if (id > 8) continue;
    const notes = bars.flat().filter(Boolean).flatMap(event => event.notes);
    assert.ok(notes.includes(48) && notes.includes(63) && notes.some(note => note >= 72));
    assert.notDeepEqual(bars[0], bars[3]);
  }
  const [first, second, third, fourth] = [0, 1, 2, 3].map(bar => buildPatternGrid(0, degree, bar));
  assert.deepEqual(first, third);
  assert.ok(first[0].durSteps >= 8);
  assert.ok(!first[13] && second[13].notes[0] === 75 && fourth[13].notes[0] === 79);
  assert.deepEqual(buildPatternGrid(2, degree)[0].notes, [48, 60, 67, 72, 75]);
  assert.notDeepEqual(buildPatternGrid(8, degree, 1), buildPatternGrid(8, degree, 3));
});

test('el acompañamiento incluye la séptima dominante en las voces de acorde', () => {
  const [major] = getDiatonicDegrees(0, 'M');
  const [minor] = getDiatonicDegrees(0, 'm');
  const [dominant] = getDiatonicDegrees(0, 'custom', 0, [{ semitones: 0, quality: '7' }]);

  for (const degree of [major, minor]) {
    for (const { id } of ACCOMPANIMENT_PATTERNS) {
      for (let bar = 0; bar < 4; bar++) {
        const events = buildPatternGrid(id, degree, bar).filter(Boolean);
        assert.ok(events.every(({ notes }) => notes.every(note =>
          degree.triadMidi.some(chordNote => (note - chordNote) % 12 === 0))), `${degree.quality} / ${id} / ${bar}`);
      }
    }
  }
  assert.deepEqual(buildPatternGrid(0, major)[6].notes, [60, 64, 67]);
  assert.deepEqual(buildPatternGrid(0, minor)[6].notes, [60, 63, 67]);
  assert.deepEqual(buildPatternGrid(0, dominant)[6].notes, [60, 64, 67, 70]);
  assert.deepEqual(buildPatternGrid(2, dominant)[0].notes, [48, 60, 67, 72, 76, 70]);
  assert.deepEqual(buildPatternGrid(24, dominant)[4].notes, [60, 64, 67, 70]);
  assert.deepEqual(buildPatternGrid(17, dominant), buildPatternGrid(17, major));
});

test('el enganche respeta los silencios y recupera solo la duración restante del evento anterior', () => {
  const grid = new Array(16).fill(null);
  const event = { notes: [60], durSteps: 1.75 };
  grid[0] = event;

  assert.equal(resolveActiveStepEvent(grid, 1, 0.75), null);
  assert.equal(resolveActiveStepEvent(grid, 1, 0.875), null);
  assert.deepEqual(resolveActiveStepEvent(grid, 1, 0.25), { originStep: 0, event, remainingSteps: 0.5 });
  assert.deepEqual(resolveActiveStepEvent(grid, 1, 0.625), { originStep: 0, event, remainingSteps: 0.25 });
  grid[0] = { notes: [60], durSteps: 0.9 };
  assert.deepEqual(resolveActiveStepEvent(grid, 0, 0.8), { originStep: 0, event: grid[0], remainingSteps: 0.35 });
});

test('la claqueta detecta 118 ms sobre ruido suave y descarta el silencio y un ataque aislado', () => {
  const rate = 48000;
  const offsets = [0, 31703, 63405, 95108];
  const lagSamples = Math.round(0.118 * rate);
  const length = offsets.at(-1) + Math.round(0.35 * rate);
  let seed = 314159;
  const room = Float32Array.from({ length }, (_, i) => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return 0.00035 * (2 * seed / 0x100000000 - 1) + 0.002 * Math.sin(2 * Math.PI * 50 * i / rate);
  });
  const addClick = (offset, gain) => {
    room[offset + lagSamples] += gain;
    room[offset + lagSamples + 3] -= gain * 0.5;
  };
  const silent = measureAcousticLagFromCountIn(new Float32Array(length), offsets, rate);
  assert.deepEqual(silent, { detected: false, lagMs: null, offsetMs: null, bleedDetected: false, confidence: 0 });
  assert.equal(measureAcousticLagFromCountIn(room, offsets, rate).detected, false);
  addClick(offsets[0], 0.34);
  assert.equal(measureAcousticLagFromCountIn(room, offsets, rate).detected, false);
  for (const offset of offsets.slice(1)) addClick(offset, 0.18);
  const calibration = measureAcousticLagFromCountIn(room, offsets, rate);
  assert.equal(calibration.detected, true);
  assert.equal(calibration.bleedDetected, true);
  assert.ok(calibration.confidence >= 3.2);
  assert.ok(Math.abs(calibration.lagMs - 118) <= 2);
  assert.ok(calibration.offsetMs >= -120 && calibration.offsetMs <= -116);
  assert.equal(calibration.offsetMs, -calibration.lagMs);

  const shapedClicks = new Float32Array(length);
  for (const [beat, offset] of offsets.entries()) {
    let phase = 0;
    for (let i = 0; i < 0.048 * rate; i++) {
      const time = i / rate;
      const peak = beat === 0 ? 0.45 : 0.26;
      const gain = time < 0.002
        ? peak * time / 0.002
        : peak * (0.0001 / peak) ** ((time - 0.002) / 0.04);
      shapedClicks[offset + lagSamples + i] = gain * (1 - 4 * Math.abs(phase % 1 - 0.5));
      phase += (beat === 0 ? 1320 : 880) * 0.55 ** (Math.min(time, 0.035) / 0.035) / rate;
    }
  }
  const shaped = measureAcousticLagFromCountIn(shapedClicks, offsets, rate);
  assert.equal(shaped.detected, true);
  assert.ok(Math.abs(shaped.lagMs - 118) <= 1);
});

test('el filtro de voz tiene cuatro presets independientes de la captura', () => {
  const expected = [
    { bleedStrength: 0, noiseStrength: 0, minGain: 1, roomDecay: 0, highpassHz: 40, deMudDb: 0, presenceDb: 0, lowpassHz: 20000, highBleedBoost: 1 },
    { bleedStrength: 1.0, noiseStrength: 0.70, minGain: 0.20, roomDecay: 0.48, highpassHz: 95, deMudDb: -2, presenceDb: 1.0, lowpassHz: 7500, highBleedBoost: 1.6 },
    { bleedStrength: 1.85, noiseStrength: 1.10, minGain: 0.06, roomDecay: 0.58, highpassHz: 135, deMudDb: -3.5, presenceDb: 0.5, lowpassHz: 4800, highBleedBoost: 2.8 },
    { bleedStrength: 4.6, noiseStrength: 2.3, minGain: 0.004, roomDecay: 0.78, highpassHz: 220, deMudDb: -7, presenceDb: -1, lowpassHz: 2200, highBleedBoost: 7 }
  ];
  for (const [level, preset] of expected.entries()) assert.deepEqual(getVoiceFilterPreset(level), preset);
  getVoiceFilterPreset(0).highpassHz = 80;
  assert.deepEqual(getVoiceFilterPreset(0), expected[0]);
  assert.deepEqual(getVoiceFilterPreset(4), expected[0]);
});

// Proyección en cuadratura para medir cada tono sin confundir energía con fase.
function toneRms(samples, hz, rate, startSec, endSec) {
  let sine = 0;
  let cosine = 0;
  for (let i = rate * startSec; i < rate * endSec; i++) {
    const phase = 2 * Math.PI * hz * i / rate;
    sine += samples[i] * Math.sin(phase);
    cosine += samples[i] * Math.cos(phase);
  }
  return Math.SQRT2 * Math.hypot(sine, cosine) / (rate * (endSec - startSec));
}

test('la STFT conserva los bits del nivel 0 y separa el sangrado de la voz simultánea', () => {
  const bits = new Uint32Array([0x3e800000, 0x80000000, 0x7fc12345, 0x00000001]);
  const bypass = buildFilteredVoiceSamples(new Float32Array(bits.buffer), null, 48000, 0);
  assert.notEqual(bypass.buffer, bits.buffer);
  assert.deepEqual(new Uint32Array(bypass.buffer), bits);

  for (const rate of [48000, 16000]) {
    const tone = (i, hz) => Math.sin(2 * Math.PI * hz * i / rate);
    const delaySamples = Math.round(0.118 * rate);
    const music = Float32Array.from({ length: rate * 4 }, (_, i) => 0.4 * Math.SQRT2 * tone(i, 440));
    const raw = music.map((_, i) => 0.3 * (music[i - delaySamples] ?? 0)
      + (i >= rate ? 0.15 * Math.SQRT2 * tone(i, 1100) : 0));
    const before = raw.slice();
    const filtered = buildFilteredVoiceSamples(raw, music, rate, 3, -118);
    assert.equal(filtered.length, raw.length);
    assert.deepEqual(raw, before);
    assert.deepEqual(new Uint32Array(buildFilteredVoiceSamples(raw, music, rate, 0).buffer), new Uint32Array(raw.buffer));

    const bandRms = (samples, hz, startSec, endSec) => toneRms(samples, hz, rate, startSec, endSec);
    const gain = (hz, start, end) => bandRms(filtered, hz, start, end) / bandRms(raw, hz, start, end);
    assert.ok(Math.abs(bandRms(raw, 440, 1.5, 3.5) - 0.12) < 1e-6);
    assert.ok(Math.abs(bandRms(raw, 1100, 1.5, 3.5) - 0.15) < 1e-6);
    assert.ok(20 * Math.log10(gain(440, 1.5, 3.5)) <= -12, `sangrado durante la voz a ${rate} Hz`);
    assert.ok(gain(1100, 1.5, 3.5) ** 2 >= 0.70, `energía vocal a ${rate} Hz`);
    assert.ok(20 * Math.log10(gain(440, 0.35, 0.7)) <= -14, `sangrado sin voz a ${rate} Hz`);
  }
});

test('el filtro recorta progresivamente el hi-hat y conserva los dos tonos de voz', t => {
  const rate = 48000;
  const tone = (i, hz) => Math.sin(2 * Math.PI * hz * i / rate);
  const hiHat = Float32Array.from({ length: 3 * rate }, (_, i) =>
    0.24 * tone(i, 6500) + 0.16 * tone(i, 10000));
  const raw = hiHat.map((sample, i) =>
    0.35 * sample + (i >= rate ? 0.22 * tone(i, 350) + 0.16 * tone(i, 1100) : 0));
  const levels = [0, 1, 2, 3].map(level => buildFilteredVoiceSamples(raw, hiHat, rate, level));
  const measure = (samples, hz) => toneRms(samples, hz, rate, 1.3, 2.7);

  for (const hz of [6500, 10000]) {
    const base = measure(levels[0], hz);
    const reductions = levels.map(samples => 20 * Math.log10(base / measure(samples, hz)));
    assert.ok(reductions.every((db, level) => level === 0 || db > reductions[level - 1]),
      `${hz} Hz: ${reductions.map(db => db.toFixed(2)).join(', ')} dB`);
    assert.ok(reductions[3] >= 12, `${hz} Hz: ${reductions[3].toFixed(2)} dB en nivel 3`);
    t.diagnostic(`${hz} Hz · ${reductions[3].toFixed(2)} dB de recorte en nivel 3`);
  }
  for (const hz of [350, 1100]) {
    const retainedPower = (measure(levels[3], hz) / measure(levels[0], hz)) ** 2;
    assert.ok(retainedPower >= 0.85, `${hz} Hz: ${retainedPower * 100}% de energía conservada`);
    t.diagnostic(`${hz} Hz · ${(retainedPower * 100).toFixed(1)}% de energía conservada`);
  }
});

test('el filtro multietapa cancela reflexiones con fase invertida durante la voz', context => {
  const rate = 48000;
  const hats = [6500, 7310, 8190, 9130, 10000];
  const vocals = [350, 710, 1100];
  const roomDelay = Math.round(0.118 * rate);
  const hop = Math.round(0.01375 * rate);
  const phase = (hz, sec) => 2 * Math.PI * hz * sec;
  const music = Float32Array.from({ length: 5 * rate }, (_, i) => {
    const time = i / rate;
    const percussion = hats.reduce((sum, hz, index) => sum + 0.12 * Math.cos(phase(hz, time) + 0.91 * index), 0);
    return 0.24 * Math.sin(phase(479, time)) + 0.18 * Math.sin(phase(899, time))
      + Math.exp(-(time % 0.25) * 38) * percussion;
  });
  const voice = music.map((_, i) => {
    const time = i / rate;
    if (time <= 1) return 0;
    const vibrato = 0.035 * Math.sin(time * 35);
    const vowel = vocals.reduce((sum, hz, index) =>
      sum + [0.23, 0.13, 0.15][index] * Math.sin(phase(hz, time) + vibrato), 0);
    return (0.7 + 0.3 * Math.sin(time * 5)) * vowel;
  });
  const raw = voice.map((sample, i) => sample - 0.34 * (music[i - roomDelay] ?? 0)
    + 0.16 * (music[i - roomDelay - hop] ?? 0) - 0.098 * (music[i - roomDelay - 3 * hop] ?? 0));
  const filtered = buildFilteredVoiceSamples(raw, i => music[i] ?? 0, rate, 3, -118);
  assert.equal(filtered.length, raw.length);
  assert.ok(filtered.every(Number.isFinite));
  const power = (samples, frequencies) => frequencies.reduce((sum, hz) =>
    sum + toneRms(samples, hz, rate, 1.5, 4.5) ** 2, 0);
  const reduction = frequencies => 10 * Math.log10(power(raw, frequencies) / power(filtered, frequencies));
  assert.ok(reduction([479, 899]) >= 30);
  assert.ok(reduction(hats) >= 40);
  for (const hz of vocals) {
    const retained = power(filtered, [hz]) / power(voice, [hz]);
    assert.ok(retained >= 0.85 && retained <= 1.15, `${hz} Hz · ${retained * 100}% de energía vocal`);
  }
  context.diagnostic(`${reduction([479, 899]).toFixed(1)} dB de sangrado y ${reduction(hats).toFixed(1)} dB de hi-hats`);
});

test('el FDAF conserva una vocal que comparte frecuencia con el eco en contrafase', () => {
  const rate = 48000;
  const delay = Math.round(0.118 * rate);
  const voiceAmplitude = 0.32;
  const echoAmplitude = 0.075;
  const tone = i => Math.sin(2 * Math.PI * 544 * i / rate);
  const music = Float32Array.from({ length: 3 * rate }, (_, i) => 0.3 * tone(i));
  const voice = music.map((_, i) => i >= 1.1 * rate && i < 2.35 * rate ? voiceAmplitude * tone(i - delay) : 0);
  const raw = voice.map((sample, i) => sample - 0.25 * (music[i - delay] ?? 0));
  const filtered = buildFilteredVoiceSamples(raw, music, rate, 3, -118);
  const micAmplitude = voiceAmplitude - echoAmplitude;
  const magnitudeGain = (micAmplitude - echoAmplitude) / micAmplitude;
  let cleanPower = 0;
  let preserved = 0;
  let phaseError = 0;
  let magnitudeError = 0;
  for (let i = Math.round(1.3 * rate); i < Math.round(2.2 * rate); i++) {
    cleanPower += voice[i] ** 2;
    preserved += voice[i] * filtered[i];
    phaseError += (filtered[i] - voice[i]) ** 2;
    magnitudeError += (raw[i] * magnitudeGain - voice[i]) ** 2;
  }
  assert.ok((preserved / cleanPower) ** 2 >= 0.85);
  assert.ok(phaseError < magnitudeError / 4);
});

test('clasifica las etiquetas internas y externas en español e inglés', () => {
  for (const label of ['Micrófono interno', 'Built-in microphone', 'Speakerphone', 'Manos libres',
    'Micrófono integrado', 'Microphone Array', 'Bottom microphone']) {
    assert.equal(classifyMicDevice({ label }), 'internal', label);
  }
  for (const label of ['Headset', 'Bluetooth Speakerphone', 'USB Microphone Array', 'External Microphone',
    'Micrófono externo', 'Auriculares', 'Wired Microphone', 'Hands-Free AG Audio', 'AirPods', 'Galaxy Buds']) {
    assert.equal(classifyMicDevice({ label }), 'external', label);
  }
  for (const label of ['', 'Default', 'Micrófono']) assert.equal(classifyMicDevice({ label }), 'unknown');
});

test('el selector de micrófono mantiene la captura cruda y conmuta si la entrada externa queda en silencio', async context => {
  const internal = { kind: 'audioinput', deviceId: 'integrated', label: 'Micrófono integrado' };
  const external = { kind: 'audioinput', deviceId: 'external', label: 'USB headset' };
  const devices = [internal, external];
  const opened = [];
  let samples = 0;
  let readings = 0;
  let labelsVisible = false;
  let externalPeak = 0.015;
  const raw = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
  const audioContext = {
    createAnalyser() {
      return { disconnect() {}, getFloatTimeDomainData(buffer) { readings++; buffer[0] = samples; } };
    },
    createMediaStreamSource(stream) {
      samples = stream.peak;
      return { connect() {}, disconnect() {} };
    }
  };
  replaceGlobal(context, 'AnalyserNode', class {});
  replaceGlobal(context, 'navigator', { mediaDevices: {
    async enumerateDevices() {
      return labelsVisible ? devices : devices.map(device => ({ ...device, label: '' }));
    },
    async getUserMedia({ audio }) {
      const device = devices.find(item => item.deviceId === audio.deviceId?.ideal) ?? external;
      labelsVisible = true;
      const track = { label: device.label, getSettings: () => ({ deviceId: device.deviceId }),
        stopped: false, stop() { this.stopped = true; } };
      if (opened.length) assert.ok(opened.at(-1).track.stopped, 'se cierra el stream previo antes de reabrir');
      opened.push({ audio, track });
      return { getAudioTracks: () => [track], getTracks: () => [track], peak: device === internal ? -0.02 : externalPeak };
    }
  } });

  const builtIn = await acquireVocalMicrophoneStream('internal', { probeSignal: false });
  assert.deepEqual(opened.map(({ audio }) => audio), [raw, { ...raw, deviceId: { ideal: internal.deviceId } }]);
  assert.equal(builtIn.usedSource, 'internal');
  assert.equal(builtIn.fellBackToInternal, false);
  const signal = await probeStreamSignal(builtIn.stream, 0, { audioContext });
  assert.ok(signal.hasSignal && Math.abs(signal.peak - 0.02) < 1e-6);
  builtIn.stream.getTracks()[0].stop();

  const usb = await acquireVocalMicrophoneStream('external', { audioContext });
  assert.deepEqual(opened.at(-1).audio, { ...raw, deviceId: { ideal: external.deviceId } });
  assert.equal(usb.usedSource, 'external');
  assert.equal(usb.fellBackToInternal, false);
  assert.ok(readings > 1);
  usb.stream.getTracks()[0].stop();

  externalPeak = 0;
  for (const preference of ['external', 'auto']) {
    const backup = await acquireVocalMicrophoneStream(preference, { audioContext });
    assert.deepEqual(opened.at(-2).audio, preference === 'auto' ? raw : { ...raw, deviceId: { ideal: external.deviceId } });
    assert.deepEqual(opened.at(-1).audio, { ...raw, deviceId: { ideal: internal.deviceId } });
    assert.equal(backup.usedSource, 'internal');
    assert.equal(backup.deviceLabel, internal.label);
    assert.equal(backup.fellBackToInternal, true);
    assert.equal(backup.stream.getTracks()[0].stopped, false);
    backup.stream.getTracks()[0].stop();
  }
});

test('el AudioWorklet separa el micro de la precuenta y vacía la toma hasta el fotograma de Stop', async () => {
  const recorder = await readFile(new URL('../js/demo-recorder.js', import.meta.url), 'utf8');
  const code = recorder.match(/const MULTITRACK_WORKLET_CODE = `([\s\S]*?)`;/)[1];
  const messages = [];
  let processor;
  const scope = {
    currentFrame: 0,
    AudioWorkletProcessor: class {
      port = {
        postMessage(message, transfer = []) {
          messages.push(structuredClone(message, { transfer }));
          if (transfer.length) assert.equal(transfer[0].byteLength, 0);
        }
      };
    },
    registerProcessor(name, Type) {
      assert.equal(name, 'orbita-multitrack-recorder');
      processor = new Type();
    }
  };
  runInNewContext(code, scope);
  const quantum = Array.from({ length: 3 }, (_, channel) => new Float32Array(128).fill(channel + 1));
  processor.port.onmessage({ data: { type: 'start', frame: 132, countIn: { startFrame: 5, endFrame: 132 } } });
  for (let i = 0; i < 33; i++) {
    scope.currentFrame = i * 128;
    assert.equal(processor.process([quantum]), true);
  }
  const [calibration] = messages;
  assert.equal(messages.length, 1);
  assert.deepEqual(Object.keys(calibration), ['type', 'frame', 'samples']);
  assert.equal(calibration.type, 'count-in-voice');
  assert.equal(calibration.frame, 5);
  assert.equal(calibration.samples.length, 127);
  assert.ok(calibration.samples.every(sample => sample === 3));
  scope.currentFrame += 128;
  processor.process([quantum]);
  assert.equal(messages.length, 2);
  const full = messages[1];
  assert.equal(full.frame, 132);
  assert.equal(full.length, 4096);
  assert.equal(full.mL.buffer.byteLength, 3 * 4096 * Float32Array.BYTES_PER_ELEMENT);
  for (const [i, channel] of [full.mL, full.mR, full.vM].entries()) {
    assert.equal(channel.buffer, full.mL.buffer);
    assert.ok(channel.every(sample => sample === i + 1));
  }
  const endFrame = scope.currentFrame + 140;
  processor.port.onmessage({ data: { type: 'flush', frame: endFrame } });
  assert.equal(messages.length, 2);
  scope.currentFrame += 128;
  assert.equal(processor.process([quantum]), false);
  const [, , partial, ack] = messages;
  assert.equal(partial.frame, full.frame + full.length);
  assert.equal(partial.length, endFrame - partial.frame);
  assert.ok(partial.vM.subarray(0, partial.length).every(sample => sample === 3));
  assert.equal(ack.type, 'flushed');
});

test('el vídeo corto ofrece cuatro estilos en orden de intensidad', () => {
  assert.deepEqual(VIDEO_STYLES, ['pure', 'keys', 'orbit', 'cosmos']);
});

test('el encuadre 9:16 muestra la imagen horizontal completa al alejar la cámara', () => {
  const video = { videoWidth: 1280, videoHeight: 720 };
  const draws = [];
  const shades = [];
  const ctx = {
    filter: 'none', save() {}, restore() {}, translate() {}, scale() {},
    drawImage(source, x, y, width, height) { draws.push({ source, x, y, width, height, filter: this.filter }); },
    fillRect(...rect) { shades.push({ rect, fillStyle: this.fillStyle }); }
  };
  drawCameraFramed(ctx, video, 720, 1280, 0.65);
  const [background, wide] = draws;
  assert.match(background.filter, /^blur\(/);
  assert.ok(background.width > 720 && background.height > 1280);
  assert.deepEqual(shades[0], { rect: [-360, -640, 720, 1280], fillStyle: '#0008' });
  assert.equal(wide.filter, 'none');
  assert.ok(wide.x >= -360 && wide.x + wide.width <= 360);
  assert.ok(Math.abs(wide.width / wide.height - 1280 / 720) < 1e-12);
  drawCameraFramed(ctx, video, 720, 1280, 1);
  const cover = draws.at(-1);
  drawCameraFramed(ctx, video, 720, 1280, 1.50);
  assert.equal(draws.length, 4);
  assert.ok(Math.min(1, 720 / wide.width) > 3 * (720 / cover.width));
  assert.equal(cover.height, 1280);
  assert.ok(Math.abs(draws.at(-1).width / cover.width - 1.5) < 1e-12);
});

test('la cámara frontal pide captura ancha y usa el zoom óptico mínimo antes de grabar', async context => {
  const previous = getState().cameraZoom;
  setState({ cameraZoom: 0.65 });
  context.after(() => setState({ cameraZoom: previous }));
  const applied = [];
  let stopped = false;
  const track = {
    getCapabilities: () => ({ zoom: { min: 0.5, max: 4 } }),
    getSettings: () => ({ zoom: 1 }),
    async applyConstraints(value) { applied.push(value); },
    stop() { stopped = true; }
  };
  const stream = { getTracks: () => [track], getVideoTracks: () => [track] };
  replaceGlobal(context, 'navigator', { mediaDevices: {
    async getUserMedia(constraints) {
      assert.deepEqual(constraints, { audio: false, video: { facingMode: 'user',
        width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } } });
      return stream;
    }
  } });
  replaceGlobal(context, 'MediaRecorder', class extends EventTarget {
    state = 'inactive';
    start() { this.state = 'recording'; }
    stop() {
      this.state = 'inactive';
      this.dispatchEvent(Object.assign(new Event('dataavailable'), { data: new Blob(['frame']) }));
      this.dispatchEvent(new Event('stop'));
    }
  });
  const capture = await prepareFrontCamera();
  assert.equal(capture.stream, stream);
  assert.deepEqual(applied, [{ advanced: [{ zoom: 0.5 }] }]);
  assert.equal(capture.start(), true);
  assert.equal((await capture.stop()).size, 5);
  assert.equal(stopped, true);
});

test('el tempo del nombre de archivo exige una etiqueta T y un BPM entre 40 y 220', () => {
  for (const [filename, bpm] of [
    ['orbita-maqueta-T120-20261124.mp3', 120], ['tema_t92.wav', 92], ['T140.mp3', 140],
    ['demo T88.mp3', 88], ['T40.wav', 40], ['tema-T220.ogg', 220]
  ]) assert.equal(extractTempoFromFilename(filename), bpm, filename);
  for (const filename of ['BEAT120.mp3', 'tema-T999.mp3', 'tema-T20.mp3', 'sin-tempo.mp3', 'T1200.mp3']) {
    assert.equal(extractTempoFromFilename(filename), null, filename);
  }
});

test('el banco v3 tiene 50 patrones válidos y nueve kits distintos en los huecos iniciales', () => {
  assert.equal(DRUM_PATTERNS.length, 50);
  assert.deepEqual(DRUM_PATTERNS.slice(0, 9).map(({ name, kit, swing }) => [name, kit, swing]), [
    ['Trap 808', 'trap', 0], ['Reggaeton Dark', 'dembow', 0.04], ['Afro Amapiano', 'afro', 0.26],
    ['UK Garage 2-Step', 'ukg', 0.34], ['Indie Electro', 'indie', 0.18], ['Drill Bounce', 'drill', 0.08],
    ['Pluggnb Cloud', 'pluggnb', 0.10], ['Boom Bap MPC', 'boombap', 0.32], ['Afro / Soft House', 'house', 0.16]
  ]);
  DRUM_PATTERNS.forEach(({ id, swing, tracks }, index) => {
    assert.equal(id, index);
    assert.ok(swing >= 0 && swing <= 0.40);
    for (const [voice, grid] of Object.entries(tracks)) {
      assert.ok(['K', '8', 'L', 'S', 'C', 'H', 'O', 'R', 'P'].includes(voice));
      const valid = voice === 'H' ? /^[.XxRT]{16}$/ : voice === '8' ? /^[.XxG]{16}$/ : /^[.Xx]{16}$/;
      assert.match(grid, valid);
    }
  });
});

test('el estado inicial arranca seco y guarda preferencias, excluyendo la reproducción activa', async context => {
  const storage = memoryStorage();
  replaceGlobal(context, 'localStorage', storage);
  storage.setItem('orbita_v2_config_v1', JSON.stringify({ rootSemitone: 7, bpm: 140 }));
  const v3Config = { bpm: 135, autoHarmonizer: false, micSource: 'external' };
  storage.setItem('orbita_v3_config_v1', JSON.stringify(v3Config));
  const initial = await import('../js/state.js?config-initial');
  const defaults = initial.getState();
  assert.equal(defaults.scaleMode, 'M');
  assert.deepEqual(defaults.customScale, CUSTOM_SCALE_PRESETS[0].degrees);
  assert.equal(defaults.customPresetId, 'major');
  assert.equal(defaults.lang, 'auto');
  assert.equal(defaults.notation, 'solfege');
  assert.equal(defaults.performanceMode, 'normal');
  assert.equal(defaults.reverbLevel, 0);
  assert.equal(defaults.metronomeEnabled, false);
  assert.equal(defaults.rootSemitone, 0);
  assert.equal(defaults.bpm, 92);
  for (const bank of ['selectedSounds', 'selectedDrums', 'selectedAccompaniments']) {
    assert.deepEqual(defaults[bank], [0, 1, 2, 3, 4, 5, 6, 7, 8]);
  }
  assert.equal(defaults.micFilterLevel, 0);
  assert.equal(defaults.micSource, 'auto');
  assert.equal(defaults.backingTrackVol, 0.90);
  assert.equal(defaults.cameraEnabled, false);
  assert.equal(defaults.cameraZoom, 0.78);
  assert.equal(defaults.progressionIndex, -1);
  assert.equal(defaults.progressionOctave, 0);
  assert.equal(defaults.sidechainLevel, 2);
  assert.equal(defaults.fillLevel, 2);
  assert.equal(defaults.progressionPlaying, false);
  assert.equal(defaults.autoHarmonizer, true);
  assert.equal(defaults.tutorialDone, false);
  const emptyTrack = { loadedTrackName: '', loadedTrackDuration: 0, backingTrackPlaying: false };
  for (const [key, value] of Object.entries(emptyTrack)) assert.equal(defaults[key], value);

  const preferences = {
    scaleMode: 'custom', customScale: andalusian.degrees, customPresetId: 'andalusian',
    lang: 'en', notation: 'letter', micFilterLevel: 3, micSource: 'external', cameraEnabled: true, cameraZoom: 0.55,
    progressionIndex: 31, progressionOctave: -1, sidechainLevel: 0, fillLevel: 3,
    autoHarmonizer: false, tutorialDone: true, backingTrackVol: 1.25, performanceMode: 'eco'
  };
  initial.setState({ ...preferences, progressionPlaying: true, reverbLevel: 3,
    loadedTrackName: 'maqueta.mp3', loadedTrackDuration: 34, backingTrackPlaying: true });
  for (const cameraZoom of [0.549, 1.501, NaN, Infinity, '0.78', null]) initial.setState({ cameraZoom });
  initial.setState({ progressionOctave: 2, sidechainLevel: '1', fillLevel: 2.5, performanceMode: 'invalid',
    autoHarmonizer: 'true', micSource: 'invalid' });
  const stored = JSON.parse(storage.getItem('orbita_v4_config_v1'));
  assert.deepEqual(JSON.parse(storage.getItem('orbita_v2_config_v1')), { rootSemitone: 7, bpm: 140 });
  assert.deepEqual(JSON.parse(storage.getItem('orbita_v3_config_v1')), v3Config);
  assert.equal(Object.hasOwn(stored, 'progressionPlaying'), false);
  assert.equal(Object.hasOwn(stored, 'reverbLevel'), false);
  const restored = (await import('../js/state.js?config-restored')).getState();
  for (const [key, value] of Object.entries(preferences)) {
    assert.deepEqual(stored[key], value);
    assert.deepEqual(restored[key], value);
  }
  assert.equal(restored.progressionPlaying, false);
  assert.equal(restored.reverbLevel, 0);
  for (const [key, value] of Object.entries(emptyTrack)) {
    assert.equal(Object.hasOwn(stored, key), false);
    assert.equal(restored[key], value);
  }
  initial.setState({ progressionIndex: -1, micSource: 'internal', cameraZoom: 1.50 });
  const updated = (await import('../js/state.js?config-no-progression')).getState();
  assert.equal(updated.progressionIndex, -1);
  assert.equal(updated.micSource, 'internal');
  assert.equal(updated.cameraZoom, 1.50);
  storage.setItem('orbita_v4_config_v1', JSON.stringify({ autoHarmonizer: 0, micSource: 'default', cameraZoom: 1.51 }));
  const invalid = (await import('../js/state.js?config-invalid')).getState();
  assert.equal(invalid.autoHarmonizer, true);
  assert.equal(invalid.micSource, 'auto');
  assert.equal(invalid.cameraZoom, 0.78);
});

test('el ajuste de sincronía vocal de v4 usa su propia clave', context => {
  const storage = memoryStorage();
  replaceGlobal(context, 'localStorage', storage);
  storage.setItem('orbita_voice_sync_offset_ms_v1', '120');
  assert.equal(getSavedVoiceSyncMs(0), 0);
  saveVoiceSyncMs(150);
  assert.equal(getSavedVoiceSyncMs(), 150);
  assert.equal(storage.getItem('orbita_v4_voice_sync_offset_ms_v1'), '150');
  assert.equal(storage.getItem('orbita_voice_sync_offset_ms_v1'), '120');
});

function loopAt120() {
  return {
    version: 1, bpm: 120, loopBars: 2, loopDurationSec: 4,
    events: [{ id: 'note', degreeIndex: 4, offsetSec: 0.5, durationSec: 0.25,
      notes: [69, 73, 76], presetId: 5, humanize: 2, velocity: 0.8 }]
  };
}

function resetMusicAfter(context) {
  const original = { ...getState() };
  context.after(() => {
    stopAllTransportForPlayback();
    pressLooperClear();
    setState(original);
  });
}

test('el looper restaura eventos válidos al BPM actual, sin arrancar y sin compartir referencias', context => {
  resetMusicAfter(context);
  setState({ bpm: 60 });
  const snapshot = loopAt120();
  snapshot.events.push({ notes: [], offsetSec: NaN, durationSec: 1 });
  importLooperSnapshot(snapshot);

  const exported = exportLooperSnapshot();
  assert.deepEqual(exported, {
    ...loopAt120(), bpm: 60, loopDurationSec: 8,
    events: [{ ...snapshot.events[0], offsetSec: 1, durationSec: 0.5 }]
  });
  assert.equal(getState().looperState, 'idle');
  assert.equal(getState().loopBars, 2);
  assert.equal(getDebugTelemetry().running, false);
  exported.events[0].notes[0] = 0;
  snapshot.events[0].notes[0] = 1;
  assert.equal(exportLooperSnapshot().events[0].notes[0], 69);

  importLooperSnapshot({ ...snapshot, events: [] });
  assert.equal(exportLooperSnapshot(), null);
  assert.equal(getState().loopBars, 0);
});

test('las sesiones se guardan, ordenan, renombran, cargan y borran con un storage en memoria', context => {
  resetMusicAfter(context);
  const storage = memoryStorage();
  const isolatedStorage = memoryStorage();
  const musicalState = {
    rootSemitone: 9, scaleMode: 'custom', customScale: andalusian.degrees, customPresetId: 'andalusian',
    playMode: 'melody', humanize: 2, reverbLevel: 3, accompaniment: 2, selectedAccompaniments: [4, 7],
    octaveOffset: -1, activeSoundSlot: 1, selectedSounds: [5, 9], bpm: 120,
    activeDrumSlot: 1, selectedDrums: [3, 8], yAxisMode: 'drive', keyStrike: false,
    progressionIndex: 31, progressionOctave: 1, sidechainLevel: 0, fillLevel: 3, performanceMode: 'studio',
    autoHarmonizer: false, micSource: 'external', cameraZoom: 0.65
  };
  setState(musicalState);
  importLooperSnapshot(loopAt120());

  const snapshot = exportLooperSnapshot();
  const payload = buildSessionPayload('  Prueba  ', getState(), snapshot);
  assert.deepEqual(payload, { name: 'Prueba', ...musicalState, looperSnapshot: loopAt120() });
  snapshot.events[0].notes.push(80);
  assert.deepEqual(payload.looperSnapshot, loopAt120());
  assert.notEqual(payload.selectedSounds, getState().selectedSounds);

  const saved = saveCurrentSession('  Prueba  ', storage);
  assert.deepEqual(saved.looperSnapshot, loopAt120());
  assert.equal(storage.getItem('orbita_v2_sessions_v1'), null);
  assert.equal(storage.getItem('orbita_v3_sessions_v1'), null);
  assert.ok(storage.getItem('orbita_v4_sessions_v1'));
  storage.setItem('orbita_v3_sessions_v1', JSON.stringify([{ ...saved, id: 'v3' }]));
  assert.deepEqual(listSessions(storage).map(record => record.id), [saved.id]);
  assert.deepEqual(listSessions(isolatedStorage), []);
  storage.setItem('orbita_v4_sessions_v1', JSON.stringify([{ ...saved, updatedAt: '2000-01-01T00:00:00.000Z' }]));

  importLooperSnapshot(null);
  setState({ progressionIndex: -1 });
  const second = saveCurrentSession('Segunda', storage);
  assert.equal(second.progressionIndex, -1);
  assert.equal(second.looperSnapshot, null);
  assert.deepEqual(listSessions(storage).map(record => record.id), [second.id, saved.id]);

  const renamed = renameSession(saved.id, '  Cadencia  ', storage);
  assert.equal(renamed.name, 'Cadencia');
  assert.equal(renamed.createdAt, saved.createdAt);
  assert.deepEqual(renamed.looperSnapshot, loopAt120());
  assert.deepEqual(listSessions(storage).map(record => record.name), ['Cadencia', 'Segunda']);

  setState({ rootSemitone: 0, scaleMode: 'M', bpm: 80, reverbLevel: 0, progressionPlaying: true,
    progressionOctave: 0, sidechainLevel: 2, fillLevel: 2, performanceMode: 'eco', autoHarmonizer: true,
    micSource: 'internal', cameraZoom: 1.50 });
  assert.deepEqual(loadSession(saved.id, storage), renamed);
  for (const [key, value] of Object.entries(musicalState)) assert.deepEqual(getState()[key], value);
  assert.deepEqual(exportLooperSnapshot(), loopAt120());
  assert.equal(getState().progressionPlaying, false);
  assert.equal(getState().looperState, 'idle');
  assert.equal(getDebugTelemetry().running, false);
  assert.equal(loadSession(second.id, storage).progressionIndex, -1);
  assert.equal(getState().progressionIndex, -1);
  const olderPayload = buildSessionPayload('Sesión anterior', {}, null);
  assert.equal(olderPayload.progressionIndex, -1);
  assert.equal(olderPayload.progressionOctave, 0);
  assert.equal(olderPayload.sidechainLevel, 2);
  assert.equal(olderPayload.fillLevel, 2);
  assert.equal(olderPayload.performanceMode, 'normal');
  assert.equal(olderPayload.autoHarmonizer, true);
  assert.equal(olderPayload.micSource, 'auto');
  assert.equal(olderPayload.cameraZoom, 0.78);
  assert.equal(buildSessionPayload('Zoom inválido', { cameraZoom: '0.65' }, null).cameraZoom, 0.78);

  assert.equal(deleteSession(saved.id, storage), true);
  assert.equal(deleteSession(saved.id, storage), false);
  assert.equal(loadSession(saved.id, storage), null);
  assert.equal(renameSession(saved.id, 'Ya borrada', storage), null);
  assert.deepEqual(listSessions(storage), [second]);
});

class TestAudioParam {
  value = 0;
  targets = [];
  ramps = [];

  setValueAtTime(value) { this.value = value; }
  linearRampToValueAtTime(value, time) { this.ramps.push({ value, time }); }
  exponentialRampToValueAtTime(value, time) { this.ramps.push({ value, time }); }
  cancelScheduledValues() {}
  setTargetAtTime(value, time, timeConstant) { this.targets.push({ value, time, timeConstant }); }
}

class TestAudioNode extends EventTarget {
  connections = [];
  stopTimes = [];

  constructor(kind, paramNames = []) {
    super();
    this.kind = kind;
    for (const name of paramNames) this[name] = new TestAudioParam();
  }

  connect(node) { this.connections.push(node); return node; }
  disconnect(node) { this.connections = node ? this.connections.filter(connection => connection !== node) : []; }
  start(time, offset, duration) { Object.assign(this, { startTime: time, offset, duration }); }
  stop(time) { this.stopTimes.push(time); }
}

class TestAudioBuffer {
  constructor(numberOfChannels, length, sampleRate) {
    Object.assign(this, { numberOfChannels, length, sampleRate, duration: length / sampleRate });
    this.channels = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
  }
  getChannelData(channel) { return this.channels[channel]; }
  copyToChannel(samples, channel) { this.channels[channel].set(samples); }
}

test('COMP ofrece bypass lineal, dos compresiones y un limitador con soft-clip', () => {
  const expected = [
    null,
    { threshold: -4, knee: 18, ratio: 3, attack: 0.008, release: 0.18, softClip: false },
    { threshold: -2, knee: 10, ratio: 8, attack: 0.004, release: 0.14, softClip: false },
    { threshold: -1, knee: 4, ratio: 16, attack: 0.002, release: 0.10, softClip: true }
  ];
  for (const [level, preset] of expected.entries()) assert.deepEqual(getMasterCompPreset(level), preset);
  getMasterCompPreset(3).ratio = 1;
  assert.deepEqual(getMasterCompPreset(3), expected[3]);
});

test('la escala Master reserva seis segmentos por encima de la raya de 0 dB', () => {
  assert.equal(linearPeakToDb(1), 0);
  assert.equal(dbToMeterRatio(linearPeakToDb(1)), 36 / 42);
  assert.equal(linearPeakToDb(2).toFixed(2), '6.02');
  assert.equal(dbToMeterRatio(linearPeakToDb(2)), 1);
  assert.equal(linearPeakToDb(0.5).toFixed(2), '-6.02');
  assert.equal(linearPeakToDb(0), -Infinity);
  assert.equal(dbToMeterRatio(linearPeakToDb(0)), 0);
  assert.equal(dbToMeterRatio(-36), 0);
  assert.ok(dbToMeterRatio(0.1) > dbToMeterRatio(0));
});

function mockAudioTimeouts(context, audio) {
  const timers = new Map();
  let nextId = 0;
  context.mock.method(globalThis, 'setTimeout', (callback, delay = 0) => {
    const id = ++nextId;
    timers.set(id, { callback, time: audio.currentTime + delay / 1000 });
    return id;
  });
  context.mock.method(globalThis, 'clearTimeout', id => timers.delete(id));
  return function advanceAudioTo(time) {
    while (timers.size > 0) {
      const [id, timer] = [...timers].sort(([, a], [, b]) => a.time - b.time)[0];
      if (timer.time > time) break;
      timers.delete(id);
      audio.currentTime = timer.time;
      timer.callback();
    }
    audio.currentTime = time;
  };
}

const singleBankDiceCases = [
  ['sounds', 'selectedSounds', 'activeSoundSlot', 8, SYNTH_PRESETS],
  ['accomp', 'selectedAccompaniments', 'accompaniment', 9, ACCOMPANIMENT_PATTERNS],
  ['drums', 'selectedDrums', 'activeDrumSlot', 8, DRUM_PATTERNS]
];

for (const [bankType, selection, active, slot, catalog] of singleBankDiceCases) {
  test(`el dado de ${bankType} solo cambia y activa su hueco 9 durante 150 tiradas`, context => {
    const previous = { ...getState() };
    context.after(() => setState(previous));
    setState({
      selectedSounds: [22, 6, 9, 48, 41, 12, 0, 5, 37],
      selectedAccompaniments: [49, 25, 4, 17, 18, 19, 20, 1, 21],
      selectedDrums: [47, 28, 8, 3, 10, 15, 7, 31, 24],
      activeSoundSlot: 2, accompaniment: 3, activeDrumSlot: 4,
      bpm: 107, rootSemitone: 5, scaleMode: 'm', octaveOffset: -1,
      progressionIndex: 12, progressionOctave: 1, playMode: 'chord'
    });

    let seed = 0x20261209;
    context.mock.method(Math, 'random', () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 2 ** 32;
    });

    const expected = structuredClone(getState());
    const seen = new Set();
    for (let roll = 0; roll < 150; roll++) {
      const { id, name, bankType: rolledBank } = rollSingleBankSlot9(bankType);
      assert.equal(rolledBank, bankType);
      assert.ok(Number.isInteger(id) && id >= 0 && id < 50);
      assert.notEqual(id, expected[selection][8]);
      assert.equal(name, catalog[id].name);
      expected[selection][8] = id;
      expected[active] = slot;
      assert.deepEqual(getState(), expected);
      seen.add(id);
    }

    assert.ok([...seen].some(id => id <= 8));
    assert.ok([...seen].some(id => id >= 9));
  });
}

test('el dado completa los huecos vacíos de un banco sin mover sus favoritos', context => {
  const { selectedSounds, activeSoundSlot } = getState();
  context.after(() => setState({ selectedSounds, activeSoundSlot }));
  context.mock.method(Math, 'random', () => 0);
  setState({ selectedSounds: [7, 12] });

  const { id } = rollSingleBankSlot9('sounds');

  assert.equal(id, 0);
  assert.deepEqual(getState().selectedSounds, [7, 12, 1, 2, 3, 4, 5, 6, 0]);
  assert.equal(getState().activeSoundSlot, 8);
});

test('el reloj coordina progresión, acompañamiento, teclado, Dado y looper', async context => {
  resetMusicAfter(context);
  let audio;
  replaceGlobal(context, 'window', {
    AudioContext: class {
      currentTime = 10;
      sampleRate = 1000;
      state = 'running';
      destination = new TestAudioNode('output');
      nodes = [];

      constructor() { audio = this; }
      addNode(kind, params) {
        const node = Object.assign(new TestAudioNode(kind, params), { context: this });
        this.nodes.push(node);
        return node;
      }

      createGain() { return this.addNode('gain', ['gain']); }
      createBiquadFilter() { return this.addNode('filter', ['frequency', 'Q', 'gain']); }
      createWaveShaper() { return this.addNode('waveshaper'); }
      createConvolver() { return this.addNode('convolver'); }
      createDynamicsCompressor() {
        return this.addNode('compressor', ['threshold', 'knee', 'ratio', 'attack', 'release']);
      }
      createOscillator() {
        const osc = this.addNode('oscillator', ['frequency', 'detune']);
        osc.setPeriodicWave = wave => { osc.wave = wave; };
        return osc;
      }
      createPeriodicWave(real, imaginary) { return { real, imaginary }; }
      createStereoPanner() { return this.addNode('panner', ['pan']); }
      createBuffer(channels, length, rate = this.sampleRate) { return new TestAudioBuffer(channels, length, rate); }
      createBufferSource() { return this.addNode('bufferSource'); }
      createChannelMerger() { return this.addNode('merger'); }
      createChannelSplitter() { return this.addNode('splitter'); }
      createDelay() { return this.addNode('delay', ['delayTime']); }
      createMediaStreamSource() { return this.addNode('mic'); }
      createAnalyser() {
        return Object.assign(this.addNode('analyser'), { frequencyBinCount: 2048, getFloatTimeDomainData() {} });
      }
      createMediaStreamDestination() {
        const track = { stop() {} };
        return Object.assign(this.addNode('stream'), {
          stream: { getTracks: () => [track], getAudioTracks: () => [track] }
        });
      }
    }
  });
  let schedulerTick;
  let schedulerInterval;
  let recordingTick;
  context.mock.method(globalThis, 'setInterval', (callback, delay) => {
    if ([18, 22, 32].includes(delay)) {
      schedulerTick = callback;
      schedulerInterval = delay;
    }
    else if (delay === 250) recordingTick = callback;
    return delay;
  });
  context.mock.method(globalThis, 'clearInterval', id => {
    if (id === schedulerInterval) schedulerTick = schedulerInterval = null;
    else if (id === 250) recordingTick = null;
  });

  const visual = [];
  setProgressionVisualCallback(degree => visual.push(degree));
  const oscillators = () => audio.nodes.filter(node => node.kind === 'oscillator');
  const atTime = (nodes, when) => nodes.filter(node => Math.abs(node.startTime - when) < 1e-9);
  const pitches = nodes => nodes.filter(node => node.connections[0]?.kind === 'filter').map(node => node.frequency.value);
  const pitchesNear = when => pitches(oscillators().filter(node => Math.abs(node.startTime - when) < 0.003));

  try {
    setState({
      rootSemitone: 0, scaleMode: 'M', octaveOffset: 0, progressionOctave: 0, bpm: 120,
      accompaniment: 0, playMode: 'chord', humanize: 0, selectedSounds: [22], activeSoundSlot: 0,
      reverbLevel: 0, progressionIndex: -1, metronomeEnabled: true
    });
    assert.equal(getDebugTelemetry().running, false);
    assert.equal(audio, undefined);

    toggleProgressionPlayback();
    assert.equal(getState().progressionIndex, 0);
    assert.equal(getState().progressionPlaying, true);
    assert.equal(getDebugTelemetry().running, true);
    const [drumHighpass] = getDrumDestination().connections;
    assert.equal(drumHighpass.type, 'highpass');
    assert.equal(drumHighpass.frequency.value, 28);
    const [drumShaper] = drumHighpass.connections;
    assert.equal(drumShaper.kind, 'waveshaper');
    assert.equal(drumShaper.connections.length, 1);
    assert.equal(drumShaper.connections[0], getMasterOutputNode());
    const reverbSend = audio.nodes.find(node => node.connections.some(target => target.kind === 'convolver'));
    assert.equal(reverbSend.gain.value, 0);
    const downbeat = atTime(oscillators(), 10.01);
    const [click, root] = downbeat;
    assert.equal(click.frequency.value, 1320);
    assert.deepEqual(pitches(downbeat), [60, 64, 67].map(midiToFreq));
    const [filter] = root.connections;
    const [envGain] = filter.connections;
    const [releaseGain] = envGain.connections;
    assert.equal(envGain.kind, 'gain');
    assert.equal(releaseGain.kind, 'gain');
    assert.ok(Math.abs(releaseGain.gain.targets[0].time - (10.01 + 2 * 0.96)) < 1e-9);
    assert.equal(getActiveChordContext(), null);
    await new Promise(resolve => setTimeout(resolve, 30));
    assert.deepEqual(visual, [0]);
    assert.deepEqual(getActiveChordContext(), [60, 64, 67]);

    setState({ playMode: 'melody', octaveOffset: 2, progressionOctave: 1 });
    assert.equal(getState().progressionPlaying, true);
    assert.deepEqual(getDegreeTriggerNotes(4, getState()), [91]);
    audio.currentTime = 11.94;
    schedulerTick();
    const secondDownbeat = atTime(oscillators(), 12.01);
    assert.deepEqual(pitches(secondDownbeat), [81, 84, 88].map(midiToFreq));
    assert.equal(getActiveHarmonicRootMidi(), 81);
    assert.deepEqual(getActiveChordContext(), [60, 64, 67]);
    const [, secondRoot] = secondDownbeat;
    assert.equal(selectProgression(-1), -1);
    assert.equal(getState().progressionPlaying, false);
    assert.equal(getActiveHarmonicRootMidi(), 36);
    assert.equal(getActiveChordContext(), null);
    assert.deepEqual(visual, [0, null]);
    assert.equal(getDebugTelemetry().running, false);
    assert.equal(schedulerTick, null);
    assert.deepEqual(secondDownbeat[0].connections[0].connections, []);
    assert.equal(secondDownbeat[0].stopTimes.at(-1), audio.currentTime);
    assert.equal(secondRoot.stopTimes.at(-1), audio.currentTime + 0.005);

    const keyEvents = new Map();
    window.addEventListener = (type, handler) => keyEvents.set(type, handler);
    const element = { addEventListener() {}, setAttribute() {}, classList: { toggle() {} } };
    replaceGlobal(context, 'document', {
      querySelectorAll: () => [], querySelector: () => null,
      getElementById: id => id === 'loop-progress-fill' ? null : element
    });
    initKeyboardUI();
    const pressKey = (type, code = 'KeyZ') => keyEvents.get(type)({ code, preventDefault() {} });
    const beforeAccompany = oscillators().length;
    const accompanimentStart = audio.currentTime + 0.01;
    setState({ accompaniment: 1, selectedAccompaniments: [0], keyStrike: true, metronomeEnabled: false,
      playMode: 'chord', octaveOffset: -1, progressionOctave: -1 });
    toggleProgressionPlayback();
    const firstBeat = oscillators().slice(beforeAccompany);
    assert.deepEqual(pitches(firstBeat), [midiToFreq(36)]);
    assert.equal(firstBeat[0].startTime, accompanimentStart);
    assert.equal(getActiveHarmonicRootMidi(), 48);

    const beforeMelody = oscillators().length;
    pressKey('keydown');
    assert.equal(getState().playMode, 'melody');
    assert.equal(getState().octaveOffset, 1);
    assert.deepEqual(pitches(oscillators().slice(beforeMelody)), [midiToFreq(72)]);
    assert.equal(getActiveHarmonicRootMidi(), 48);

    audio.currentTime = accompanimentStart + 0.70;
    schedulerTick();
    assert.deepEqual(pitchesNear(accompanimentStart + 0.75), [48, 52, 55].map(midiToFreq));
    pressKey('keyup');

    setState({ playMode: 'chord', octaveOffset: 2 });
    const beforeHighMelody = oscillators().length;
    pressKey('keydown');
    assert.equal(getState().playMode, 'melody');
    assert.equal(getState().octaveOffset, 2);
    assert.deepEqual(pitches(oscillators().slice(beforeHighMelody)), [midiToFreq(84)]);
    pressKey('keyup');

    audio.currentTime = accompanimentStart + 1.95;
    schedulerTick();
    const nextBeat = atTime(oscillators().slice(beforeAccompany), accompanimentStart + 2);
    assert.deepEqual(pitches(nextBeat), [midiToFreq(45)]);
    assert.equal(getActiveHarmonicRootMidi(), 57);

    toggleDrumPlayback();
    toggleProgressionPlayback();
    assert.equal(getDebugTelemetry().running, true);
    assert.equal(nextBeat[0].stopTimes.at(-1), audio.currentTime + 0.005);
    toggleDrumPlayback();
    assert.equal(getDebugTelemetry().running, false);

    const beforeCountIn = oscillators().length;
    pressLooperRec();
    const countIn = oscillators().slice(beforeCountIn);
    assert.equal(countIn.length, 4);
    assert.equal(getDebugTelemetry().countInActive, true);
    stopAllTransportForPlayback();
    assert.equal(getDebugTelemetry().countInActive, false);
    assert.equal(getDebugTelemetry().running, false);
    assert.ok(countIn.every(node => node.stopTimes.at(-1) === audio.currentTime));

    await context.test('DEMO VOZ publica una frase sostenida y estima su par relativo', demo => {
      demo.mock.method(globalThis, 'setTimeout', () => 0);
      demo.after(() => {
        stopChromaticReferenceNote();
        registerTonalityUIUpdater(null);
        clearTonalityBuffer();
      });
      for (const [root, mode, major, minor] of [[0, 'M', 0, 9], [2, 'm', 5, 2]]) {
        clearTonalityBuffer();
        let snapshot;
        simulateSingingScaleDemo(root, mode, update => { snapshot = update; });
        assert.deepEqual([snapshot.detected.majorRoot, snapshot.detected.minorRoot], [major, minor]);
        assert.equal(snapshot.heatLevels[root], 4);
        assert.equal(snapshot.tuningOffsetCents, 0);
        assert.ok(snapshot.elapsedWindowSec > 2);
      }
    });

    await context.test('el teclado manual afina el bajo, restaura el grado anterior y libera la raíz', () => {
      setState({ accompaniment: 0, playMode: 'chord', octaveOffset: 1 });
      const playKey = (type, code) => keyEvents.get(type)({ code, preventDefault() {} });
      playKey('keydown', 'KeyZ');
      playKey('keydown', 'KeyD');
      assert.equal(getActiveHarmonicRootMidi(), 77);
      playKey('keyup', 'KeyD');
      assert.equal(getActiveHarmonicRootMidi(), 72);
      playKey('keyup', 'KeyZ');
      assert.equal(getActiveHarmonicRootMidi(), 36);
    });

    await context.test('el patrón manual usa la octava del teclado y el instrumento activo', () => {
      setState({ accompaniment: 1, octaveOffset: -1, progressionOctave: 1, keyStrike: false });
      const beforeNotes = oscillators().length;
      pressKey('keydown');
      assert.deepEqual(pitches(oscillators().slice(beforeNotes)), [midiToFreq(36)]);
      assert.equal(getActiveHarmonicRootMidi(), 48);
      pressKey('keyup');
      assert.equal(getActiveHarmonicRootMidi(), 36);
    });

    await context.test('el teclado armoniza sobre el último acorde acompañado que sigue pulsado', manual => {
      resetMusicAfter(manual);
      setState({ rootSemitone: 9, scaleMode: 'custom', customScale: andalusian.degrees, octaveOffset: 0,
        accompaniment: 1, playMode: 'chord', autoHarmonizer: true });
      try {
        pressKey('keydown', 'KeyC');
        assert.deepEqual(getActiveChordContext(), [76, 80, 83]);
        pressKey('keydown', 'KeyZ');
        assert.deepEqual(getActiveChordContext(), [69, 72, 76]);
        pressKey('keyup', 'KeyZ');
        assert.deepEqual(getActiveChordContext(), [76, 80, 83]);

        setState({ playMode: 'melody' });
        const before = oscillators().length;
        pressKey('keydown', 'KeyV');
        pressKey('keyup', 'KeyV');
        assert.deepEqual(pitches(oscillators().slice(before)), [midiToFreq(80)]);
        assert.deepEqual(getActiveChordContext(), [76, 80, 83]);
        pressKey('keyup', 'KeyC');
        assert.equal(getActiveChordContext(), null);
      } finally {
        keyEvents.get('blur')();
      }
    });

    await context.test('el reloj añade la respuesta aguda del cuarto compás con el swing de la batería', () => {
      setState({ accompaniment: 1, progressionOctave: 0, octaveOffset: 2, selectedDrums: [3], activeDrumSlot: 0 });
      const start = audio.currentTime + 0.01;
      toggleDrumPlayback();
      toggleProgressionPlayback();
      for (let step = 1; step <= 63; step++) {
        audio.currentTime = start + step / 8 - 0.05;
        schedulerTick();
      }
      const expectedSwing = 0.34 * 0.125 * 0.55;
      const responses = [[29, 84], [31, 81], [61, 88], [63, 81]];
      for (const [step, note] of responses) {
        assert.ok(pitches(atTime(oscillators(), start + step / 8 + expectedSwing)).includes(midiToFreq(note)));
      }
      for (const step of [13, 15, 45, 47]) {
        assert.ok(!pitches(atTime(oscillators(), start + step / 8 + expectedSwing)).some(pitch => pitch >= midiToFreq(72)));
      }
      stopAllTransportForPlayback();
    });

    await context.test('el Dado rellena bancos cortos y arranca en fase sin perder el bucle', dice => {
      const previous = { ...getState() };
      dice.after(() => {
        stopAllTransportForPlayback();
        importLooperSnapshot(null);
        setState(previous);
      });
      const toast = { hidden: true };
      const getElementById = document.getElementById;
      dice.mock.method(document, 'getElementById', id => id === 'session-toast' ? toast : getElementById(id));
      dice.mock.method(globalThis, 'setTimeout', () => 0);
      let nextRandom = 0.435;
      dice.mock.method(Math, 'random', () => {
        const value = nextRandom;
        nextRandom = 0;
        return value;
      });
      setState({ bpm: 130, lang: 'es', notation: 'solfege', metronomeEnabled: false, selectedSounds: [22],
        selectedDrums: [42], selectedAccompaniments: [49], playMode: 'chord', octaveOffset: -2 });
      const loop = { version: 1, bpm: 130, loopBars: 1, loopDurationSec: 240 / 130,
        events: [{ id: 'original', offsetSec: 0.5, durationSec: 0.25, notes: [64], presetId: 22 }] };
      importLooperSnapshot(loop);
      const firstOrigin = audio.currentTime + 0.015;
      const firstRoll = rollBeatDice();
      assert.equal(firstRoll.label, 'Trap 808');
      assert.equal(toast.textContent, '🎲 Trap 808 · 80 BPM · DO');
      assert.equal(toast.hidden, false);
      assert.equal(getActiveDrumPattern().id, 0);
      assert.equal(getActiveAccompanimentPattern().id, 0);
      const { selectedSounds, selectedDrums, selectedAccompaniments } = getState();
      for (const [bank, firstFavorite, rolledId] of [[selectedSounds, 22, 21], [selectedDrums, 42, 0], [selectedAccompaniments, 49, 0]]) {
        assert.equal(bank[0], firstFavorite);
        assert.equal(bank.length, 9);
        assert.equal(new Set(bank).size, 9);
        assert.ok(bank.every(id => Number.isInteger(id) && 0 <= id && id <= 49));
        assert.equal(bank[8], rolledId);
      }
      assert.equal(getState().activeSoundSlot, 8);
      assert.equal(getState().playMode, 'melody');
      assert.equal(getState().octaveOffset, -2);
      assert.equal(getState().drumPlaying, true);
      assert.equal(getState().progressionPlaying, true);
      assert.equal(getState().metronomeEnabled, false);
      assert.equal(getState().looperState, 'idle');
      assert.equal(getTransportSnapshot().absStepIndex, 0);
      const firstVoices = atTime(oscillators(), firstOrigin);
      assert.ok(pitches(firstVoices).includes(midiToFreq(48)));
      assert.ok(firstVoices.some(node => node.frequency.ramps.length > 0));
      const oldBass = firstVoices.find(node => node.frequency.value === midiToFreq(48));

      const secondOrigin = audio.currentTime + 0.015;
      nextRandom = 0.435;
      const secondRoll = rollBeatDice();
      assert.equal(secondRoll.label, 'Reggaeton Dark');
      assert.equal(toast.textContent, '🎲 Reggaeton Dark · 80 BPM · DO');
      assert.equal(getTransportSnapshot().absStepIndex, 0);
      assert.equal(getActiveAccompanimentPattern().id, 1);
      assert.ok(pitches(atTime(oscillators(), secondOrigin)).includes(midiToFreq(48)));
      assert.equal(oldBass.stopTimes.at(-1), audio.currentTime + 0.005);
      const restored = exportLooperSnapshot();
      assert.equal(restored.loopBars, 1);
      assert.equal(restored.events[0].id, 'original');
      assert.deepEqual(restored.events[0].notes, [64]);
      assert.ok(Math.abs(restored.events[0].offsetSec * restored.bpm - loop.events[0].offsetSec * loop.bpm) < 1e-9);
    });

    await context.test('200 tiradas recorren las progresiones y respetan favoritos, tempo y octava', dice => {
      const previous = { ...getState() };
      dice.after(() => {
        stopAllTransportForPlayback();
        setState(previous);
      });
      const ranges = {
        'Trap Melódico': [80, 96],
        'Trap Oscuro': [80, 94],
        'Reggaeton Dark': [88, 98],
        'Perreo Melancólico': [90, 102],
        'Afro Amapiano': [104, 114],
        'Afro Sunset': [96, 110],
        'UK Garage 2-Step': [110, 120],
        'Indie Bedroom Pop': [80, 98],
        'Indie Electro': [100, 116],
        'Drill Bounce': [82, 96],
        'Pluggnb Cloud': [82, 98],
        'Boom Bap Freestyle': [82, 96],
        'Soft Afro House': [112, 120]
      };
      assert.equal(BEAT_DICE_RECIPES.length, 12);
      assert.deepEqual(BEAT_DICE_RECIPES.flatMap(({ styles }) => styles.map(({ es, bpm }) => [es, bpm])),
        Object.entries(ranges));

      let seed = 0x20261208;
      dice.mock.method(Math, 'random', () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 2 ** 32;
      });
      dice.mock.method(globalThis, 'setTimeout', () => 0);
      const initialBanks = {
        selectedSounds: [22, 6, 9, 48, 41, 12, 0, 5, 37],
        selectedDrums: [47, 28, 8, 3, 10, 15, 7, 31, 24],
        selectedAccompaniments: [49, 25, 4, 17, 18, 19, 20, 1, 21]
      };
      const banks = Object.entries(initialBanks).map(([name, ids]) => ({
        name, favorites: ids.slice(0, 8), lastId: ids[8], seen: new Set()
      }));
      setState(initialBanks);

      const seenProgressions = new Set();
      const octaves = [0, -1, 2, 1, -2];
      for (let roll = 0; roll < 200; roll++) {
        const octaveOffset = octaves[roll % octaves.length];
        setState({ octaveOffset, playMode: 'chord' });
        const { bpm, label } = rollBeatDice();
        const st = getState();
        assert.ok(Number.isInteger(bpm) && 80 <= bpm && bpm <= 120, `${label}: ${bpm} BPM`);
        assert.equal(st.bpm, bpm);
        assert.equal(st.activeSoundSlot, 8);
        assert.equal(st.activeDrumSlot, 8);
        assert.equal(st.accompaniment, 9);
        assert.equal(st.playMode, 'melody');
        assert.equal(st.octaveOffset, octaveOffset);
        assert.ok(Number.isInteger(st.rootSemitone) && 0 <= st.rootSemitone && st.rootSemitone <= 11);
        assert.ok(['M', 'm'].includes(st.scaleMode));
        assert.ok(Number.isInteger(st.progressionIndex) && 0 <= st.progressionIndex && st.progressionIndex <= 31);
        seenProgressions.add(st.progressionIndex);
        assert.ok([0, 1, 2].includes(st.humanize));
        assert.equal(label, getActiveDrumPattern().name);
        for (const bank of banks) {
          const ids = st[bank.name];
          assert.equal(ids.length, 9);
          assert.deepEqual(ids.slice(0, 8), bank.favorites);
          assert.ok(Number.isInteger(ids[8]) && 0 <= ids[8] && ids[8] <= 49, bank.name);
          assert.notEqual(ids[8], bank.lastId, bank.name);
          bank.lastId = ids[8];
          bank.seen.add(ids[8]);
        }
      }
      assert.ok([...seenProgressions].some(index => index >= 16), 'El Dado incluye las progresiones nuevas');
      for (const { name, seen, favorites } of banks) {
        assert.ok([...seen].some(id => id <= 8), name);
        assert.ok([...seen].some(id => id >= 9), name);
        assert.ok(favorites.some(id => seen.has(id)), name);
      }
    });

    await context.test('el banco muestra y libera los dos huecos de un sonido duplicado por el Dado', bank => {
      const previous = { ...getState() };
      bank.after(() => setState(previous));
      class BankElement extends EventTarget {
        children = [];
        classList = { toggle() {} };
        setAttribute() {}
        querySelector() { return this; }
        set innerHTML(_) { this.children = []; }
        appendChild(child) { this.children.push(child); }
      }
      const container = new BankElement();
      const element = new BankElement();
      replaceGlobal(bank, 'document', {
        getElementById: id => id === 'config-list-container' ? container : element,
        querySelector: () => element,
        createElement: () => new BankElement()
      });
      const slot = id => container.children[id].children[0];
      const click = id => slot(id).dispatchEvent(new Event('click'));
      const favorites = [22, 1, 2, 3, 4, 5, 6, 7];
      setState({ selectedSounds: [...favorites, 22], activeSoundSlot: 8 });
      renderConfigModalList();
      assert.equal(container.children.length, 50);
      assert.equal(slot(22).textContent, '1·9');
      click(49);
      assert.deepEqual(getState().selectedSounds, [...favorites, 49]);
      assert.equal(slot(22).textContent, '1');
      assert.equal(slot(49).textContent, '9');

      setState({ selectedSounds: [...favorites, 22] });
      renderConfigModalList();
      click(22);
      assert.deepEqual(getState().selectedSounds, favorites.slice(1));
      assert.equal(slot(22).textContent, '·');
      assert.equal(slot(1).textContent, '1');
      assert.equal(getState().activeSoundSlot, 6);
    });

    const storage = memoryStorage();
    setState({ reverbLevel: 2 });
    const session = saveCurrentSession('Con reverb', storage);
    setState({ reverbLevel: 0 });
    toggleProgressionPlayback();
    assert.equal(getDebugTelemetry().running, true);
    loadSession(session.id, storage);
    assert.equal(getDebugTelemetry().running, false);
    assert.equal(getState().looperState, 'idle');
    assert.equal(reverbSend.gain.targets.at(-1).value, 0.46);

    await context.test('el lookahead mantiene pasos crecientes al cambiar de 92 a 130 y a 75 BPM', () => {
      const { bpm, metronomeEnabled, selectedDrums, activeDrumSlot } = getState();
      const firstNode = audio.nodes.length;
      const firstOscillator = oscillators().length;
      const stepTimes = () => audio.nodes.slice(firstNode)
        .filter(node => node.kind === 'bufferSource' && node.connections[0]?.frequency?.value === 7200)
        .map(node => node.startTime);
      const stepDuration = bpm => 15 / bpm;
      const origin = audio.currentTime + 0.01;
      let expectedTime = origin;
      const expected = [origin];
      function scheduleSteps(bpm, count) {
        for (let i = 0; i < count; i++) {
          expectedTime += stepDuration(bpm);
          audio.currentTime = expectedTime - 0.06;
          schedulerTick();
          expected.push(expectedTime);
        }
        assert.equal(stepTimes().length, expected.length);
      }
      function changeTempo(bpm) {
        const last = stepTimes().at(-1);
        assert.ok(last > audio.currentTime, 'el último golpe sigue en el lookahead');
        onBpmChanged(bpm);
        schedulerTick();
        assert.equal(stepTimes().length, expected.length, 'no se repite el golpe que ya está programado');
      }

      setState({ bpm: 92, metronomeEnabled: false, selectedDrums: [17], activeDrumSlot: 0 });
      importLooperSnapshot({
        version: 1, bpm: 92, loopBars: 1, loopDurationSec: 240 / 92,
        events: [{ offsetSec: 0, durationSec: 0.1, notes: [60], presetId: 22 }]
      });
      // Un charles cerrado por paso y una nota del looper al inicio de cada vuelta.
      startArmedTransportAt(origin, { drumPlaying: true, looperPlaying: true });
      try {
        scheduleSteps(92, 5);
        changeTempo(130);
        scheduleSteps(130, 6);
        changeTempo(75);
        scheduleSteps(75, 8);
        changeTempo(103);
        scheduleSteps(103, 13);
        const times = stepTimes();
        for (let i = 1; i < times.length; i++) {
          const gap = times[i] - times[i - 1];
          assert.ok(times[i] > times[i - 1], `paso ${i}: el reloj se repitió o retrocedió`);
          assert.ok(Math.abs(gap - (expected[i] - expected[i - 1])) < 1e-9, `paso ${i}: separación de ${gap}s`);
        }
        assert.ok(Math.abs(times[0] - origin) < 1e-9);
        const downbeats = oscillators().slice(firstOscillator)
          .filter(node => node.connections[0]?.kind === 'filter' && node.frequency.value === midiToFreq(60));
        assert.equal(downbeats.length, 3);
        downbeats.forEach((node, i) => assert.ok(Math.abs(node.startTime - times[i * 16]) < 1e-9));
      } finally {
        stopAllTransportForPlayback();
        pressLooperClear();
        setState({ bpm, metronomeEnabled, selectedDrums, activeDrumSlot });
      }
    });

    await context.test('el cambio de modo conserva los pasos ya programados y la fase del looper', () => {
      const original = { ...getState() };
      const firstNode = audio.nodes.length;
      const hats = () => audio.nodes.slice(firstNode).filter(node => node.connections[0]?.frequency?.value === 7200);
      const origin = audio.currentTime + 0.01;
      const offsets = [0, 0.125, 0.25];
      try {
        setState({ bpm: 120, metronomeEnabled: false, selectedDrums: [17], activeDrumSlot: 0 });
        importLooperSnapshot({
          ...loopAt120(), events: offsets.map(offsetSec => ({ offsetSec, durationSec: 0.1, notes: [60], presetId: 22 }))
        });
        startArmedTransportAt(origin, { drumPlaying: true, looperPlaying: true });
        assert.equal(schedulerInterval, 22);
        assert.equal(hats().length, 1);

        audio.currentTime = origin - 0.006;
        setState({ performanceMode: 'eco' });
        assert.equal(schedulerInterval, 32);
        assert.equal(hats().length, 2);
        assert.equal(getTransportSnapshot().currentStep, 0);
        setState({ performanceMode: 'studio' });
        assert.equal(schedulerInterval, 18);
        audio.currentTime = origin + 0.16;
        schedulerTick();
        assert.equal(hats().length, 2);
        setState({ performanceMode: 'normal' });
        assert.equal(schedulerInterval, 22);
        assert.equal(getTransportSnapshot().currentStep, 1);
        assert.ok(Math.abs(getTransportSnapshot().stepElapsedSec - 0.035) < 1e-9);
        for (const [i, hit] of hats().entries()) assert.ok(Math.abs(hit.startTime - origin - offsets[i]) < 1e-9);
        assert.equal(hats().length, 3);
        assert.equal(getState().looperState, 'playing');
        const notes = audio.nodes.slice(firstNode).filter(node => node.kind === 'oscillator' &&
          node.connections[0]?.kind === 'filter' && node.frequency.value === midiToFreq(60));
        assert.equal(notes.length, 3);
        for (const [i, note] of notes.entries()) assert.ok(Math.abs(note.startTime - hats()[i].startTime) < 1e-9);
      } finally {
        stopAllTransportForPlayback();
        pressLooperClear();
        setState(original);
      }
    });

    await context.test('el teclado recupera el acompañamiento dentro del lookahead del reloj', async live => {
      function startLiveAccompaniment(testContext, { bpm = 120, keyStrike = false } = {}) {
        const previous = { ...getState() };
        testContext.after(() => {
          pressKey('keyup');
          pressKey('keyup', 'KeyF');
          stopAllAccompaniment();
          stopAllTransportForPlayback();
          setState(previous);
        });
        setState({ bpm, keyStrike, performanceMode: 'eco', drumPlaying: false, metronomeEnabled: false,
          accompaniment: 1, selectedAccompaniments: [11], selectedDrums: [3], activeDrumSlot: 0,
          playMode: 'chord', humanize: 0, octaveOffset: 0, rootSemitone: 0, scaleMode: 'M' });
        assert.deepEqual(getTransportSnapshot().upcomingSteps, []);
        const origin = audio.currentTime + 0.01;
        startArmedTransportAt(origin, { drumPlaying: true });
        assert.equal(schedulerInterval, 32);
        return { origin, stepDur: 15 / bpm };
      }

      await live.test('35 ms tarde en Eco ataca el paso 0 ahora y recupera el paso 1 con swing', scenario => {
        const { origin, stepDur } = startLiveAccompaniment(scenario);
        audio.currentTime = origin + 0.035;
        schedulerTick();
        const snapshot = getTransportSnapshot();
        assert.equal(snapshot.absStepIndex, 0);
        assert.deepEqual(snapshot.upcomingSteps, [{ absStepIndex: 1, time: origin + stepDur }]);

        const firstNote = oscillators().length;
        pressKey('keydown');
        const played = oscillators().slice(firstNote);
        const step1Time = origin + stepDur + getDrumSwingDelay(1, stepDur, getActiveDrumSwing());
        assert.ok(step1Time > origin + stepDur);
        assert.deepEqual(pitches(atTime(played, audio.currentTime)), [midiToFreq(60)]);
        assert.deepEqual(pitches(atTime(played, step1Time)), [midiToFreq(64)]);
        assert.deepEqual(pitches(played), [60, 64].map(midiToFreq));
      });

      await live.test('30 ms antes del paso 0 evita el paso 15 y programa el 0 y el 1 una sola vez', scenario => {
        const { origin, stepDur } = startLiveAccompaniment(scenario, { bpm: 160, keyStrike: true });
        const downbeat = origin + 16 * stepDur;
        audio.currentTime = downbeat - 0.030;
        schedulerTick();
        const snapshot = getTransportSnapshot();
        assert.equal(snapshot.absStepIndex, 15);
        assert.deepEqual(snapshot.upcomingSteps.map(s => s.absStepIndex), [16, 17]);

        const firstNote = oscillators().length;
        pressKey('keydown');
        const [step0, step1] = snapshot.upcomingSteps;
        // Los pasos siguen siendo únicos si se presentan de nuevo después del replay.
        onMasterClockStep(0, step0.time, step0.absStepIndex);
        onMasterClockStep(1, step1.time, step1.absStepIndex);
        audio.currentTime = downbeat + 0.005;
        schedulerTick();
        const played = oscillators().slice(firstNote);
        const step1Time = step1.time + getDrumSwingDelay(1, stepDur, getActiveDrumSwing());
        assert.deepEqual(pitches(atTime(played, step0.time)), [midiToFreq(60)]);
        assert.deepEqual(pitches(atTime(played, step1Time)), [midiToFreq(64)]);
        const immediateNotes = played.filter(node => node.startTime < step0.time);
        assert.deepEqual(pitches(immediateNotes), [64, 67].map(midiToFreq));
        const [releaseGain] = immediateNotes[0].connections[0].connections[0].connections;
        assert.ok(Math.abs(releaseGain.gain.targets[0].time - step1Time) < 1e-9);
        assert.equal(pitches(played).length, 4);
      });

      await live.test('al cambiar del grado 0 al 5 a 40 ms del paso 0 se cancela solo el ataque futuro', scenario => {
        const { origin, stepDur } = startLiveAccompaniment(scenario);
        const downbeat = origin + 16 * stepDur;
        const firstNote = oscillators().length;
        const synthNotes = () => oscillators().slice(firstNote)
          .filter(node => node.connections[0]?.kind === 'filter');
        audio.currentTime = downbeat - 0.2;
        schedulerTick();
        pressKey('keydown');
        const step15Time = downbeat - stepDur + getDrumSwingDelay(15, stepDur, getActiveDrumSwing());
        const [started] = atTime(synthNotes(), step15Time);
        assert.equal(started.frequency.value, midiToFreq(72));
        const [releaseGain] = started.connections[0].connections[0].connections;
        const [release] = releaseGain.gain.targets;
        assert.ok(release.timeConstant * 5 >= 0.32);
        const stopTimes = [...started.stopTimes];

        audio.currentTime = downbeat - 0.040;
        schedulerTick();
        const [future] = atTime(synthNotes(), downbeat);
        assert.equal(future.frequency.value, midiToFreq(60));
        assert.ok(future.stopTimes.at(-1) > downbeat);
        pressKey('keyup');
        pressKey('keydown', 'KeyF');

        assert.ok(future.stopTimes.at(-1) < downbeat);
        assert.deepEqual(started.stopTimes, stopTimes);
        assert.deepEqual(releaseGain.gain.targets, [release]);
        const audible = atTime(synthNotes(), downbeat).filter(node => node.stopTimes.at(-1) > node.startTime);
        assert.deepEqual(pitches(audible), [midiToFreq(69)]);
      });
    });

    await context.test('cada modo ajusta convolución, saturación y capas de batería', () => {
      const original = { ...getState() };
      const convolver = reverbSend.connections[0];
      const expressionDrive = audio.nodes.find(node => node.kind === 'waveshaper' && node !== drumShaper);
      try {
        setReverbLevel(0);
        audio.currentTime += 3;
        setState({ performanceMode: 'eco' });
        assert.equal(convolver.buffer, null);
        const pattern = { swing: 0, kit: DRUM_PATTERNS[0].kit, tracks: { K: 'X', S: 'X', C: 'X' } };
        setReverbLevel(1);
        for (const [mode, duration, drive, glue, noiseLayers] of [
          ['eco', 0.85, 'none', 'none', 4], ['normal', 1.9, 'none', '2x', 8], ['studio', 2.2, '2x', '2x', 8]
        ]) {
          setState({ performanceMode: mode });
          assert.equal(convolver.buffer.duration, duration);
          assert.equal(expressionDrive.oversample, drive);
          assert.equal(drumShaper.oversample, glue);
          const first = audio.nodes.length;
          triggerDrumPatternStep(pattern, 0, audio.currentTime + 0.01);
          const hit = audio.nodes.slice(first);
          assert.equal(hit.filter(node => node.kind === 'bufferSource').length, noiseLayers);
          assert.equal(hit.find(node => node.kind === 'waveshaper').oversample, drive);
        }
      } finally {
        setState(original);
        setReverbLevel(original.reverbLevel);
      }
    });

    await context.test('el banco aplica los topes de voces, conserva el release y limpia las conexiones', () => {
      const original = { ...getState() };
      assert.equal(new Set(DRUM_PATTERNS.map(pattern => pattern.name)).size, 50);
      assert.deepEqual(SYNTH_PRESETS.map(preset => preset.id), Array.from({ length: 50 }, (_, i) => i));
      assert.deepEqual(SYNTH_PRESETS.slice(0, 9).map(preset => preset.engine), [
        'darkBell', 'tapeRhodes', 'pluggCloud', 'indieChorusGuitar', 'afroPluck', 'velvetKeys', 'vocalChop',
        'feltPiano', 'brumaNeon'
      ]);
      function endSources(from) {
        for (const source of audio.nodes.slice(from)) source.onended?.();
      }
      try {
        audio.currentTime += 5;
        for (const [mode, limit] of [['eco', 12], ['normal', 22], ['studio', 32]]) {
          setState({ performanceMode: mode });
          const first = audio.nodes.length;
          const when = audio.currentTime + 0.03;
          const voices = Array.from({ length: limit + 1 }, () =>
            spawnSingleNoteVoice(60, getPresetById(22), when, 1, null, 0.6));
          assert.equal(voices[0].endsAt, when + 0.018);
          assert.ok(voices.slice(1).every(voice => voice.endsAt > when + 0.9));
          const [source] = audio.nodes.slice(first).filter(node => node.kind === 'oscillator');
          const [tone] = source.connections;
          const [env] = tone.connections;
          const [release] = env.connections;
          assert.deepEqual(release.gain.ramps.at(-1), { value: 0, time: when + 0.018 });
          endSources(first);
          assert.deepEqual(release.connections, []);
        }

        const liveStart = audio.nodes.length;
        const liveVoices = Array.from({ length: 14 }, () =>
          spawnSingleNoteVoice(60, getPresetById(22), audio.currentTime));
        setState({ performanceMode: 'eco' });
        assert.ok(liveVoices.slice(0, 2).every(voice => voice.endsAt === audio.currentTime + 0.018));
        assert.ok(liveVoices.slice(2).every(voice => voice.endsAt === null));
        endSources(liveStart);

        setState({ performanceMode: 'studio' });
        const first = audio.nodes.length;
        const guitar = spawnSingleNoteVoice(60, getPresetById(3), audio.currentTime);
        const chorus = audio.nodes.slice(first).find(node => node.frequency?.value === 1.3);
        assert.ok(chorus);
        setState({ performanceMode: 'eco' });
        assert.equal(chorus.stopTimes.at(-1), audio.currentTime + 0.018);
        guitar.stop();
        assert.ok(guitar.endsAt >= audio.currentTime + 0.32);
        endSources(first);

        for (const preset of SYNTH_PRESETS) {
          const at = audio.nodes.length;
          spawnSingleNoteVoice(72, preset, audio.currentTime, 1, null, 0.24);
          const graph = audio.nodes.slice(at);
          assert.ok(graph.filter(node => node.kind === 'oscillator').length <= 2, preset.name);
          assert.ok(graph.every(node => node.kind !== 'delay' && node.oversample !== '2x'), preset.name);
          endSources(at);
        }
      } finally {
        setState(original);
      }
    });

    await context.test('el sidechain conserva la ganancia instantánea entre bombos solapados', () => {
      const original = { ...getState() };
      try {
        const [highpass] = getSynthDestination().connections;
        const [eq] = highpass.connections;
        const [sidechain] = eq.connections;
        assert.equal(highpass.frequency.value, 34);
        assert.equal(eq.frequency.value, 420);
        assert.equal(eq.gain.value, -2);
        setState({ bpm: 120, sidechainLevel: 2 });
        const t = audio.currentTime + 0.02;
        triggerSynthSidechain(t);
        assert.deepEqual(sidechain.gain.ramps.at(-3), { value: 0.5, time: t + 0.008 });
        assert.deepEqual(sidechain.gain.ramps.at(-1), { value: 1, time: t + 0.008 + 0.17 });
        triggerSynthSidechain(t + 0.004);
        const anchor = sidechain.gain.ramps.at(-4);
        assert.ok(Math.abs(anchor.value - 0.75) < 1e-10);
        assert.equal(anchor.time, t + 0.004);
        const rampCount = sidechain.gain.ramps.length;
        setState({ sidechainLevel: 0 });
        triggerSynthSidechain(t + 0.02);
        assert.equal(sidechain.gain.ramps.length, rampCount);
      } finally {
        setState(original);
      }
    });

    await context.test('el swing mueve charles y notas suaves y conserva el bombo fuerte', () => {
      const original = { ...getState() };
      setState({ bpm: 120, selectedDrums: [3], activeDrumSlot: 0 });
      try {
        assert.equal(getActiveDrumSwing(), 0.34);
        const { swing, kit } = DRUM_PATTERNS[3];
        const pattern = { swing, kit, tracks: { K: '.X', S: '.x', H: '.T' } };
        const origin = audio.currentTime + 0.05;
        const at = origin + swing * 0.125 * 0.55;
        const index = audio.nodes.length;
        triggerDrumPatternStep(pattern, 1, origin);
        const nodes = audio.nodes.slice(index);
        assert.equal(nodes.find(node => node.frequency?.value === 188).startTime, origin);
        assert.equal(nodes.find(node => node.frequency?.value === 235).startTime, at);
        const hats = nodes.filter(node => node.kind === 'bufferSource' && node.connections[0].frequency.value >= 9500);
        assert.deepEqual(hats.map(hat => hat.startTime), [at, at + 0.125 / 3, at + 0.125 * (2 / 3)]);
        assert.ok(hats[0].connections[0].frequency.value > hats[1].connections[0].frequency.value);
      } finally {
        setState(original);
      }
    });

    await context.test('el 808 y el Log Drum se afinan y cierran la voz grave anterior', () => {
      const output = audio.createGain();
      const first = oscillators().length;
      const t = audio.currentTime + 0.05;
      const pattern = { kit: 'drill', tracks: { 8: 'XG.', L: '..X' } };
      setKeyboard808Midi(null);
      setActiveHarmonicRootMidi(69);
      try {
        triggerDrumPatternStep(pattern, 0, t, output);
        triggerDrumPatternStep(pattern, 1, t + 0.125, output);
        triggerDrumPatternStep(pattern, 2, t + 0.25, output);
        const [sub, glide, log, hit] = oscillators().slice(first);
        assert.deepEqual(sub.frequency.ramps[0], { value: midiToFreq(33), time: t + 0.028 });
        assert.equal(glide.frequency.ramps.at(-1).value, midiToFreq(45));
        assert.equal(log.frequency.ramps[0].value, midiToFreq(45));
        assert.equal(hit.frequency.ramps[0].value, 45);
        assert.equal(sub.stopTimes.at(-1), t + 0.125 + 0.010);
        assert.equal(glide.stopTimes.at(-1), t + 0.25 + 0.010);
        stopActiveBassDrums(output);
        assert.equal(log.stopTimes.at(-1), audio.currentTime);
        assert.equal(hit.stopTimes.at(-1), audio.currentTime);
      } finally {
        setActiveHarmonicRootMidi(null);
      }
    });

    await context.test('la cola del 808 sigue las teclas y conserva la última nota al soltar', () => {
      const original = { ...getState() };
      const output = audio.createGain();
      const pattern = { kit: 'trap', tracks: { 8: 'X' } };
      const start = audio.currentTime + 0.02;
      try {
        setState({ rootSemitone: 0, scaleMode: 'M', playMode: 'chord', accompaniment: 0 });
        triggerDrumPatternStep(pattern, 0, start, output);
        const sub = oscillators().at(-1);
        assert.equal(sub.frequency.ramps[0].value, midiToFreq(36));

        audio.currentTime = start + 0.05;
        pressKey('keydown', 'KeyX'); // Mi
        assert.equal(sub.detune.targets.at(-1).value, -800);
        pressKey('keydown', 'KeyD'); // Fa
        assert.equal(sub.detune.targets.at(-1).value, -700);
        pressKey('keyup', 'KeyD');
        assert.equal(sub.detune.targets.at(-1).value, -800);
        const changes = sub.detune.targets.length;
        pressKey('keyup', 'KeyX');
        assert.equal(sub.detune.targets.length, changes);
        assert.equal(sub.stopTimes.length, 1);
        triggerDrumPatternStep(pattern, 0, audio.currentTime + 0.10, output);
        assert.equal(oscillators().at(-1).frequency.ramps[0].value, midiToFreq(28));
      } finally {
        pressKey('keyup', 'KeyD');
        pressKey('keyup', 'KeyX');
        stopActiveBassDrums(output);
        setKeyboard808Midi(null);
        setState(original);
      }
    });

    await context.test('el cuarto compás admite fills y la preescucha termina tras 16 pasos sin sidechain', previewTest => {
      const advanceAudioTo = mockAudioTimeouts(previewTest, audio);
      const original = { ...getState() };
      const [sidechain] = getSynthDestination().connections[0].connections[0].connections;
      try {
        const blank = { kit: 'trap', tracks: {} };
        const t = audio.currentTime + 0.015;
        const hits = (level, bar, step) => {
          setState({ fillLevel: level });
          const index = audio.nodes.length;
          triggerDrumPatternStep(blank, step, t, null, bar * 16 + step);
          return audio.nodes.slice(index);
        };
        assert.equal(hits(0, 3, 15).length, 0);
        assert.equal(hits(2, 2, 15).length, 0);
        assert.ok(hits(1, 3, 14).length > 0);
        assert.ok(hits(2, 3, 12).length > 0);
        assert.ok(hits(3, 3, 10).length > 0);
        assert.equal(hits(3, 3, 14).length, 0);

        setState({ bpm: 120, sidechainLevel: 2, fillLevel: 3 });
        const status = [];
        const nodeIndex = audio.nodes.length;
        const rampCount = sidechain.gain.ramps.length;
        const start = audio.currentTime + 0.015;
        playDrumPreviewOnce(17, (id, active) => status.push([id, active]));
        const hats = audio.nodes.slice(nodeIndex).filter(node =>
          node.kind === 'bufferSource' && node.connections[0].frequency.value === 7200);
        assert.deepEqual(hats.map(node => node.startTime), Array.from({ length: 16 }, (_, i) => start + i * 0.125));
        assert.equal(sidechain.gain.ramps.length, rampCount);
        assert.deepEqual(status, [[17, true]]);
        advanceAudioTo(start + 2.001);
        assert.deepEqual(status, [[17, true], [17, false]]);
      } finally {
        stopDrumPreview();
        setState(original);
      }
    });

    await context.test('la maqueta hace cuatro clics y relanza batería, looper y progresión en el mismo tiempo 1', async studio => {
      const advanceAudioTo = mockAudioTimeouts(studio, audio);
      setState({ accompaniment: 0, humanize: 0, selectedDrums: [0], activeDrumSlot: 0,
        progressionIndex: 13, progressionOctave: 0, metronomeEnabled: false, cameraEnabled: false });
      const loop = loopAt120();
      loop.events = [{ ...loop.events[0], offsetSec: 0, notes: [79], presetId: 22, humanize: 0 }];
      importLooperSnapshot(loop);
      audio.currentTime = 20;
      pressLooperPlayStop();
      assert.deepEqual(pitches(atTime(oscillators(), 20.01)), [midiToFreq(79)]);
      toggleDrumPlayback();
      toggleProgressionPlayback();
      advanceAudioTo(21.96);
      schedulerTick();
      advanceAudioTo(22.02);
      assert.deepEqual(pitches(atTime(oscillators(), 22.01)), [67, 71, 74].map(midiToFreq));
      assert.ok(atTime(oscillators(), 22.01).some(node => node.frequency.value === 148));
      const drumOutput = atTime(oscillators(), 22.01).find(node => node.frequency.value === 148)
        .connections[0].connections[0].connections[0];
      assert.deepEqual(drumOutput.connections, [getDrumDestination()]);

      const status = [];
      const before = oscillators().length;
      const t0 = audio.currentTime + 0.04;
      const downbeatTime = t0 + 2;
      await startDemoRecording(update => status.push(update));
      await startDemoRecording(() => assert.fail('La llamada duplicada cambió la devolución de estado'));
      assert.equal(isDemoCountIn(), true);
      assert.equal(isDemoRecording(), false);
      assert.equal(isDemoRecordingOrCountIn(), true);
      assert.equal(getDebugTelemetry().running, false);
      assert.equal(getState().drumPlaying, false);
      assert.equal(getState().progressionPlaying, false);
      assert.equal(getState().looperState, 'idle');
      assert.deepEqual(drumOutput.gain.ramps.at(-1), { value: 0, time: t0 - 0.04 + 0.01 });
      advanceAudioTo(t0 - 0.005);
      assert.deepEqual(drumOutput.connections, []);
      const clicks = oscillators().slice(before);
      assert.deepEqual(clicks.map(node => node.startTime), [0, 1, 2, 3].map(beat => t0 + beat * 0.5));
      assert.deepEqual(clicks.map(node => node.frequency.value), [1320, 880, 880, 880]);

      for (let beat = 0; beat < 4; beat++) {
        advanceAudioTo(t0 + beat * 0.5 + 0.005);
        assert.equal(getState().currentBeat, beat);
        const cue = status.at(-1);
        assert.equal(cue.countInBeat, beat);
        assert.equal(cue.countInRemaining, 4 - beat);
        assert.equal(cue.countingIn, true);
        assert.equal(cue.recording, false);
      }
      advanceAudioTo(downbeatTime - 0.01);
      assert.equal(isDemoRecording(), false);
      advanceAudioTo(downbeatTime + 0.005);
      assert.equal(isDemoCountIn(), false);
      assert.equal(isDemoRecording(), true);
      assert.equal(getState().currentBeat, 0);
      assert.equal(getState().drumPlaying, true);
      assert.equal(getState().progressionPlaying, true);
      assert.equal(getState().looperState, 'playing');
      assert.equal(getDebugTelemetry().running, true);
      const firstBeat = atTime(oscillators().slice(before + clicks.length), downbeatTime);
      assert.ok(firstBeat.some(node => node.frequency.value === 148));
      assert.deepEqual(pitches(firstBeat), [60, 64, 67, 79].map(midiToFreq));
      assert.equal(status.at(-1).recording, true);
      assert.equal(status.at(-1).elapsedSec, 0);
      setState({ performanceMode: 'eco' });
      assert.equal(schedulerInterval, 32);
      assert.equal(isDemoRecording(), true);
      assert.deepEqual(atTime(oscillators().slice(before + clicks.length), downbeatTime), firstBeat);
      advanceAudioTo(downbeatTime + 1.01);
      recordingTick();
      assert.ok(status.at(-1).elapsedSec >= 1);
      await stopDemoRecording();
      setState({ performanceMode: 'normal' });
    });

    await context.test('cancelar la precuenta corta los clics pendientes y libera el micrófono y la cámara', async studio => {
      const advanceAudioTo = mockAudioTimeouts(studio, audio);
      let micStops = 0;
      let cameraStops = 0;
      let cameraStarts = 0;
      let allowCamera;
      let cameraRequested;
      const cameraPermission = new Promise(resolve => { allowCamera = resolve; });
      const waitingForCamera = new Promise(resolve => { cameraRequested = resolve; });
      const micTrack = { stop: () => { micStops++; } };
      const cameraStream = { getTracks: () => [{ stop: () => { cameraStops++; } }] };
      replaceGlobal(studio, 'navigator', { mediaDevices: {
        async getUserMedia(options) {
          if (options.audio) return { getAudioTracks: () => [micTrack], getTracks: () => [micTrack] };
          cameraRequested(options.video);
          return cameraPermission;
        }
      } });
      replaceGlobal(studio, 'MediaRecorder', class extends EventTarget {
        start() { cameraStarts++; }
      });

      setState({ cameraEnabled: true });
      toggleDrumPlayback();
      const masterConnections = [...getMasterOutputNode().connections];
      const before = oscillators().length;
      const status = [];
      const starting = startDemoRecording(update => status.push(update));
      assert.equal((await waitingForCamera).facingMode, 'user');
      assert.equal(isDemoRecordingOrCountIn(), false);
      assert.equal(getState().drumPlaying, true);
      assert.equal(oscillators().length, before);
      allowCamera(cameraStream);
      await starting;
      const clicks = oscillators().slice(before);
      assert.equal(clicks.length, 4);
      advanceAudioTo(clicks[1].startTime + 0.005);
      assert.equal(status.at(-1).countInRemaining, 3);

      cancelDemoCountIn();
      assert.equal(isDemoRecordingOrCountIn(), false);
      assert.equal(getDebugTelemetry().running, false);
      assert.equal(getState().currentBeat, -1);
      assert.equal(micStops, 1);
      assert.equal(cameraStops, 1);
      assert.equal(cameraStarts, 0);
      assert.deepEqual(getMasterOutputNode().connections, masterConnections);
      assert.ok(clicks.slice(2).every(node => node.stopTimes.at(-1) === audio.currentTime &&
        node.connections[0].connections.length === 0));
      const statusCount = status.length;
      advanceAudioTo(audio.currentTime + 3);
      assert.equal(status.length, statusCount);
      assert.deepEqual(status.at(-1), { recording: false, countingIn: false, elapsedSec: 0 });
      assert.equal(getDebugTelemetry().running, false);

      setState({ cameraEnabled: false });
      toggleDrumPlayback();
      const downbeatTime = audio.currentTime + 0.04 + 2;
      await startDemoRecording();
      advanceAudioTo(downbeatTime - 0.01);
      const kick = atTime(oscillators(), downbeatTime).find(node => node.frequency.value === 148);
      assert.ok(kick);
      const pendingDrums = kick.connections[0].connections[0].connections[0];
      cancelDemoCountIn();
      assert.deepEqual(pendingDrums.gain.ramps.at(-1), { value: 0, time: downbeatTime });
      assert.equal(micStops, 2);
      advanceAudioTo(downbeatTime + 0.005);
      assert.equal(isDemoRecordingOrCountIn(), false);
      assert.equal(getDebugTelemetry().running, false);
      advanceAudioTo(downbeatTime + 0.025);
      assert.deepEqual(pendingDrums.connections, []);
    });

    await context.test('la grabación conserva la voz cruda y las dos pistas saltan con el desfase exacto', async studio => {
      const advanceAudioTo = mockAudioTimeouts(studio, audio);
      setState({ rootSemitone: 9, scaleMode: 'm', notation: 'solfege', micFilterLevel: 3,
        cameraEnabled: false, metronomeEnabled: true });
      let micOptions;
      let micStopped = false;
      const micTrack = { getSettings: () => ({}), stop: () => { micStopped = true; } };
      replaceGlobal(studio, 'navigator', { mediaDevices: {
        async getUserMedia(options) {
          micOptions = options;
          return { getAudioTracks: () => [micTrack], getTracks: () => [micTrack] };
        }
      } });
      const pip = { hidden: true };
      const live = {};
      replaceGlobal(studio, 'document', { getElementById: id =>
        ({ 'camera-live-video': live, 'camera-live-pip': pip })[id] ?? null });
      replaceGlobal(studio, 'requestAnimationFrame', () => 1);
      replaceGlobal(studio, 'cancelAnimationFrame', () => {});
      audio.audioWorklet = { async addModule() {} };
      let worklet;
      let startCommand;
      replaceGlobal(studio, 'AudioWorkletNode', class extends TestAudioNode {
        port = {
          postMessage: command => {
            if (command.type === 'start') startCommand = command;
            if (command.type === 'flush') queueMicrotask(() => {
              assert.ok(this.port.onmessage, 'el puerto sigue conectado mientras entrega la cola');
              const tail = new Float32Array(24).fill(1);
              tail.fill(0.005, 0, 17);
              this.port.onmessage({ data: { frame: command.frame - 17, mL: tail, mR: tail, vM: tail } });
              this.port.onmessage({ data: { type: 'flushed' } });
            });
          }
        };
        constructor() { super('worklet'); worklet = this; }
      });

      audio.currentTime = 30;
      const before = oscillators().length;
      const startAt = 30.04 + 2;
      await startDemoRecording();
      assert.deepEqual(micOptions, { audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      const micFilter = audio.nodes.filter(node => node.kind === 'mic').at(-1).connections[0];
      assert.equal(micFilter.type, 'highpass');
      assert.equal(micFilter.frequency.value, 40);
      const { startFrame: countStart, endFrame: countEnd } = startCommand.countIn;
      assert.ok(countEnd <= startCommand.frame);
      const countInVoice = new Float32Array(countEnd - countStart);
      for (const click of oscillators().slice(before)) {
        countInVoice[Math.ceil(click.startTime * audio.sampleRate) - countStart + 118] = 0.25;
      }
      worklet.port.onmessage({ data: { type: 'count-in-voice', frame: countStart, samples: countInVoice } });
      advanceAudioTo(startAt + 0.005);
      assert.equal(isDemoRecording(), true);
      assert.equal(getDebugTelemetry().running, false);
      assert.equal(getState().currentBeat, -1);
      assert.equal(oscillators().length - before, 4);
      const captured = new Float32Array(2000).fill(0.005);
      const startFrame = Math.ceil(startAt * audio.sampleRate);
      const precount = new Float32Array(128).fill(1);
      worklet.port.onmessage({ data: { frame: startFrame - 128, mL: precount, mR: precount, vM: precount } });
      const overlapping = new Float32Array(4 + captured.length - 17).fill(1);
      overlapping.set(captured.subarray(0, captured.length - 17), 4);
      worklet.port.onmessage({ data: { frame: startFrame - 4, mL: overlapping, mR: overlapping, vM: overlapping } });
      startHumanizedVoiceGroup([69, 72, 76], {
        when: startAt + 0.125, duration: 0.5, velocity: 0.8, humanize: 3, strumDirection: 'down'
      });
      startHumanizedVoiceGroup([71], { when: startAt + 3, duration: 0.5 });
      startHumanizedVoiceGroup([71], { when: startAt + 1, duration: 0.5 }).stop(null, true);
      advanceAudioTo(startAt + 2);
      const session = await stopDemoRecording();
      assert.ok(micStopped);
      assert.ok(session.countInCalibration.detected);
      assert.equal(session.autoMeasuredOffsetMs, session.countInCalibration.offsetMs);
      assert.ok(Math.abs(session.autoMeasuredOffsetMs + 118) <= 1);
      assert.equal(session.hasBackingTrack, false);
      assert.equal(session.backingBuffer, null);
      assert.equal(worklet.port.onmessage, null);
      assert.deepEqual(session.noteEvents, [{
        timeSec: 0.125, notes: [76, 72, 69], pitchClasses: [4, 0, 9],
        rootPc: 9, label: 'Lam', degreeIndex: 0, durationSec: 0.5, velocity: 0.8
      }]);
      assert.equal(session.keyboardDegrees.length, 7);
      assert.ok(getStudioVoicePeaks({ voiceFilter: 3, voiceOffsetMs: -125 })[100] < session.voicePeaks[100] * 0.1);
      assert.deepEqual(session.musicBuffer.getChannelData(0), captured);
      assert.deepEqual(session.voiceBuffer.getChannelData(0), captured);

      const settings = { voiceFilter: 3, voiceOffsetMs: -125, trimStartSec: 0.4, trimEndSec: 1.4 };
      let ended = 0;
      assert.ok(startDemoPreviewPlayback(settings, null, () => { ended++; }, 0.6));
      const [music, voice] = audio.nodes.filter(node => node.kind === 'bufferSource').slice(-2);
      assert.equal(music.offset, 0.6);
      assert.equal(voice.offset, 0.725);
      assert.equal(voice.startTime, music.startTime);
      assert.notEqual(voice.buffer, session.voiceBuffer);
      const highpasses = audio.nodes.filter(node => node.type === 'highpass' && node.frequency.value === 220);
      assert.equal(highpasses.length, 2);
      assert.equal(highpasses[0].connections[0], highpasses[1]);
      const [deMud] = highpasses[1].connections;
      assert.equal(deMud.frequency.value, 250);
      const [presence] = deMud.connections;
      assert.equal(presence.frequency.value, 3300);
      const [lowpass] = presence.connections;
      const [lowpass2] = lowpass.connections;
      const lowpasses = [lowpass, lowpass2];
      assert.ok(lowpasses.every(node => node.type === 'lowpass' && node.frequency.value === 2200));
      assert.deepEqual(lowpasses.map(node => node.Q.value), highpasses.map(node => node.Q.value));
      updateLivePreviewMix({ ...settings, voiceFilter: 2 });
      assert.ok(highpasses.every(node => node.frequency.targets.at(-1).value === 135));
      assert.ok(lowpasses.every(node => node.frequency.targets.at(-1).value === 4800));
      audio.currentTime = music.startTime + 0.25;
      assert.equal(getCurrentPreviewPositionSec(), 0.85);

      assert.ok(startDemoPreviewPlayback({ ...settings, voiceFilter: 0 }, null, null, 2));
      const [lastMusic, lastVoice] = audio.nodes.filter(node => node.kind === 'bufferSource').slice(-2);
      assert.equal(lastMusic.offset, settings.trimEndSec - 0.05);
      assert.equal(lastVoice.buffer, session.voiceBuffer);
      const [bypassEQ, bypassDirect] = lastVoice.connections[0].connections;
      assert.equal(bypassEQ.type, 'highpass');
      assert.equal(bypassDirect.gain.value, 1);
      assert.equal(ended, 0);
      stopDemoPreviewPlayback();
      assert.equal(getCurrentPreviewPositionSec(), null);

      const online = audio;
      let offline;
      window.OfflineAudioContext = class extends window.AudioContext {
        constructor(channels, frames, sampleRate) {
          super();
          offline = this;
          audio = online;
          this.currentTime = 0;
          this.rendered = this.createBuffer(channels, frames, sampleRate);
        }
        async startRendering() { return this.rendered; }
      };
      const mix = await renderFinalMixBuffer(settings);
      const [exportMusic, exportVoice] = offline.nodes.filter(node => node.kind === 'bufferSource');
      assert.equal(exportMusic.offset, 0.4);
      assert.equal(exportVoice.offset, 0.525);
      assert.equal(exportVoice.buffer, voice.buffer);
      assert.deepEqual(session.voiceBuffer.getChannelData(0), captured);

      setState({ bpm: 126 });
      assert.match((await renderFinalMixWav(settings)).filename, /^orbita-maqueta-T126-\d{8}-\d{4}\.wav$/);
      window.lamejs = { Mp3Encoder: class {
        encodeBuffer() { return Int8Array.of(1); }
        flush() { return new Int8Array(); }
      } };
      try {
        assert.match((await renderFinalMixWav(settings)).filename, /^orbita-maqueta-T126-\d{8}-\d{4}\.mp3$/);
      } finally {
        delete window.lamejs;
      }

      const drawing = {
        createLinearGradient: () => ({ addColorStop() {} }),
        beginPath() {}, roundRect() {}, fill() {}, fillRect() {}, fillText() {},
        moveTo() {}, lineTo() {}, stroke() {}
      };
      globalThis.document.createElement = () => ({
        getContext: () => drawing,
        captureStream: () => ({ addTrack() {}, getTracks: () => [] })
      });
      replaceGlobal(studio, 'MediaRecorder', class extends EventTarget {
        mimeType = 'video/webm';
        start() { this.state = 'recording'; }
        stop() {
          this.state = 'inactive';
          this.dispatchEvent(Object.assign(new Event('dataavailable'), { data: new Blob(['video']) }));
          this.dispatchEvent(new Event('stop'));
        }
      });
      studio.mock.method(audio, 'createBufferSource', () => {
        const source = audio.addNode('bufferSource');
        source.start = () => queueMicrotask(() => source.dispatchEvent(new Event('ended')));
        return source;
      });
      const signal = new AbortController().signal;
      const video = await encodeShortVideo(mix, null, () => {}, signal, session.videoMetadata);
      assert.equal(video.filename, `orbita-maqueta-T${session.videoMetadata.bpm}-9x16.webm`);
      const videoWithoutMetadata = await encodeShortVideo(mix, null, () => {}, signal);
      assert.equal(videoWithoutMetadata.filename, 'orbita-maqueta-T126-9x16.webm');
    });

    await context.test('la captura de respaldo separa la precuenta y la toma dentro de un bloque', async studio => {
      const advanceAudioTo = mockAudioTimeouts(studio, audio);
      const track = { getSettings: () => ({}), stop() {} };
      replaceGlobal(studio, 'navigator', { mediaDevices: {
        async getUserMedia() { return { getAudioTracks: () => [track], getTracks: () => [track] }; }
      } });
      const audioWorklet = audio.audioWorklet;
      audio.audioWorklet = null;
      let processor;
      audio.createScriptProcessor = (size, inputs) => {
        assert.equal(size, 1024);
        assert.equal(inputs, 4);
        processor = audio.addNode('scriptProcessor');
        return processor;
      };
      audio.createConstantSource = () => Object.assign(audio.addNode('constantSource', ['offset']), { start() {} });
      studio.after(() => {
        audio.audioWorklet = audioWorklet;
        delete audio.createScriptProcessor;
        delete audio.createConstantSource;
      });

      setState({ bpm: 220, metronomeEnabled: false, cameraEnabled: false });
      const before = oscillators().length;
      const rate = audio.sampleRate;
      const firstClick = audio.currentTime + 0.04;
      const recordTime = firstClick + 4 * (60 / 220);
      const start = Math.ceil(firstClick * rate);
      const recordFrame = Math.ceil(recordTime * rate);
      await startDemoRecording();

      const buffer = new TestAudioBuffer(4, 1024, rate);
      const [musicL, musicR, voice, timing] = buffer.channels;
      const firstFrame = start - 19;
      const mark = frame => 1 + (frame - start) / (recordFrame - start);
      // El marcador conserva la posición aunque falten las primeras muestras del bloque.
      for (let i = start - firstFrame + 3; i < timing.length; i++) timing[i] = mark(firstFrame + i);
      for (const click of oscillators().slice(before)) {
        const index = Math.ceil(click.startTime * rate) - firstFrame + 118;
        if (index < voice.length) voice[index] = 0.5;
      }
      const lastClickIndex = Math.ceil(oscillators().at(-1).startTime * rate) - firstFrame + 118;
      processor.onaudioprocess({ inputBuffer: buffer });

      const boundary = recordFrame - firstFrame - buffer.length;
      for (let i = 0; i < boundary; i++) timing[i] = mark(firstFrame + buffer.length + i);
      timing.fill(3, boundary);
      voice.fill(0);
      if (lastClickIndex >= buffer.length) voice[lastClickIndex - buffer.length] = 0.5;
      voice.fill(0.02, boundary);
      musicL.fill(0.075, boundary);
      musicR.fill(0.125, boundary);
      processor.onaudioprocess({ inputBuffer: buffer });
      advanceAudioTo(recordTime + 1);
      const session = await stopDemoRecording();
      assert.equal(session.musicBuffer.length, buffer.length - boundary);
      assert.ok(Math.abs(session.autoMeasuredOffsetMs + 118) <= 1);
      assert.ok(session.countInCalibration.bleedDetected);
      assert.ok(session.musicBuffer.getChannelData(0).every(sample => sample === Math.fround(0.075)));
      assert.ok(session.musicBuffer.getChannelData(1).every(sample => sample === 0.125));
      assert.ok(session.voiceBuffer.getChannelData(0).every(sample => sample === Math.fround(0.02)));
    });

    await context.test('la pista seca reproduce desde cero y se rearma en el tiempo 1 de la maqueta', async studio => {
      const advanceAudioTo = mockAudioTimeouts(studio, audio);
      const progress = { style: {}, classList: { toggle() {} } };
      replaceGlobal(studio, 'document', { getElementById: id => id === 'loop-progress-fill' ? progress : null });
      let frame;
      replaceGlobal(studio, 'requestAnimationFrame', callback => { frame = callback; return 1; });
      replaceGlobal(studio, 'cancelAnimationFrame', () => { frame = null; });
      const trackSources = buffer => audio.nodes.filter(node => node.kind === 'bufferSource' && node.buffer === buffer);
      const buffer = audio.createBuffer(2, audio.sampleRate * 8);
      buffer.getChannelData(1).fill(0.25);
      pressLooperClear();
      setState({ bpm: 92, metronomeEnabled: false, cameraEnabled: false });
      const filename = 'mi-tema-T128.mp3';
      assert.deepEqual(loadLooperAudioBuffer(buffer, filename), { ok: true, name: filename, duration: 8, detectedBpm: 128 });
      assert.equal(getState().bpm, 128);
      assert.equal(getState().loadedTrackName, filename);
      assert.equal(getState().loadedTrackDuration, 8);
      assert.equal(hasLoadedBackingTrack(), true);
      assert.equal(getLoadedBackingTrackBuffer(), buffer);

      const dryBus = getBackingTrackDestination();
      assert.equal(dryBus.gain.value, 0.90);
      assert.deepEqual(dryBus.connections, [audio.destination]);
      assert.notEqual(dryBus.connections[0], getMasterOutputNode());
      setBackingTrackVolume(2);
      assert.equal(dryBus.gain.targets.at(-1).value, 1.5);
      assert.equal(getState().backingTrackVol, 1.5);
      setBackingTrackVolume(0.65);
      assert.equal(dryBus.gain.targets.at(-1).value, 0.65);
      const beforePlay = oscillators().length;
      const playAt = audio.currentTime + 0.01;
      pressLooperPlayStop();
      const [firstPlay] = trackSources(buffer);
      assert.equal(firstPlay.startTime, playAt);
      assert.equal(firstPlay.offset, 0);
      assert.deepEqual(firstPlay.connections, [dryBus]);
      assert.equal(getState().backingTrackPlaying, true);
      assert.equal(getDebugTelemetry().running, false);
      advanceAudioTo(playAt + 2);
      frame();
      assert.equal(progress.style.width, '25.0%');
      assert.equal(oscillators().length, beforePlay);
      advanceAudioTo(playAt + 8);
      firstPlay.onended();
      assert.equal(getState().backingTrackPlaying, false);
      assert.equal(getDebugTelemetry().running, false);
      assert.equal(frame, null);
      assert.equal(progress.style.width, '0.0%');

      pressLooperPlayStop();
      const metronomeAt = trackSources(buffer).at(-1).startTime;
      setState({ metronomeEnabled: true });
      const [optionalClick] = atTime(oscillators(), metronomeAt);
      assert.equal(optionalClick.frequency.value, 1320);
      assert.equal(getDebugTelemetry().running, false);
      const backingBpm = getState().bpm;
      onBpmChanged(130);
      assert.notEqual(optionalClick.stopTimes.at(-1), audio.currentTime);
      const nextClickAt = metronomeAt + 60 / 130;
      advanceAudioTo(nextClickAt - 0.06);
      schedulerTick();
      const [nextClick] = atTime(oscillators(), nextClickAt);
      assert.equal(nextClick.frequency.value, 880);
      setState({ metronomeEnabled: false });
      assert.equal(nextClick.stopTimes.at(-1), audio.currentTime);
      onBpmChanged(backingBpm);
      assert.equal(schedulerTick, null);
      pressLooperPlayStop();
      advanceAudioTo(audio.currentTime + 1);

      const loop = loopAt120();
      loop.events = [{ ...loop.events[0], offsetSec: 0, notes: [79], presetId: 22, humanize: 0 }];
      importLooperSnapshot(loop);
      toggleDrumPlayback();
      const bothAt = audio.currentTime + 0.01;
      pressLooperPlayStop();
      assert.equal(trackSources(buffer).at(-1).startTime, bothAt);
      assert.deepEqual(pitches(atTime(oscillators(), bothAt)), [midiToFreq(79)]);
      pressLooperPlayStop();
      assert.equal(getState().looperState, 'idle');
      assert.equal(getState().backingTrackPlaying, false);
      toggleDrumPlayback();
      importLooperSnapshot(null);
      assert.equal(hasLoadedBackingTrack(), true);

      pressLooperPlayStop();
      const preCountSource = trackSources(buffer).at(-1);
      const beforeCount = oscillators().length;
      const t0 = audio.currentTime + 0.04;
      const downbeat = t0 + 4 * (60 / 128);
      let worklet;
      replaceGlobal(studio, 'AudioWorkletNode', class extends TestAudioNode {
        port = {};
        constructor(_ctx, _name, options) {
          super('worklet');
          assert.equal(options.channelCount, 3);
          worklet = this;
        }
      });
      await startDemoRecording();
      assert.ok(preCountSource.stopTimes.length > 0);
      assert.equal(getState().backingTrackPlaying, false);
      assert.equal(oscillators().length - beforeCount, 4);
      advanceAudioTo(t0 + 3 * (60 / 128) + 0.005);
      assert.equal(trackSources(buffer).at(-1), preCountSource);
      advanceAudioTo(downbeat - 0.01);
      const demoSource = trackSources(buffer).at(-1);
      assert.notEqual(demoSource, preCountSource);
      assert.equal(demoSource.startTime, downbeat);
      assert.equal(demoSource.offset, 0);
      assert.deepEqual(demoSource.connections, [dryBus]);
      advanceAudioTo(downbeat + 0.005);
      assert.equal(isDemoRecording(), true);
      assert.equal(getState().backingTrackPlaying, true);
      assert.equal(getDebugTelemetry().running, false);
      const frameStart = Math.ceil(downbeat * audio.sampleRate);
      const samples = new Float32Array(2000).fill(0.5);
      advanceAudioTo((frameStart + samples.length) / audio.sampleRate);
      worklet.port.onmessage({ data: { frame: frameStart, mL: samples, mR: samples, vM: samples } });
      const session = await stopDemoRecording();
      assert.equal(session.hasBackingTrack, true);
      assert.equal(session.backingBuffer, buffer);
      assert.equal(session.musicBuffer.numberOfChannels, 2);
      assert.deepEqual(session.musicBuffer.getChannelData(0), samples);
      assert.ok(session.backingPeaks.every(peak => peak === 0.25));
      assert.equal(session.backingCaptureVol, 0.65);
      const settings = { trimStartSec: 0.25, trimEndSec: 1.5, backingVol: 1.25, masterVol: 2 };
      let progressSample;
      assert.ok(startDemoPreviewPlayback(settings, (position, meterData) => {
        progressSample = { position, meterData };
      }, null, 0.5));
      const previewBacking = trackSources(buffer).at(-1);
      assert.equal(previewBacking.offset, 0.5 + session.backingStartSec);
      assert.equal(previewBacking.duration, 1);
      const [backingGain] = previewBacking.connections;
      assert.equal(backingGain.gain.value, 1.25);
      const [bus] = backingGain.connections;
      assert.equal(bus.gain.value, 2);
      const musicGain = audio.nodes.findLast(node => node.buffer === session.musicBuffer).connections[0];
      assert.deepEqual(musicGain.connections, [bus]);
      const [left, splitter, clean, gentle, firm, limiter] = bus.connections;
      const [right] = splitter.connections;
      const [gentleGain] = gentle.connections;
      const [firmGain] = firm.connections;
      const [clipInput] = limiter.connections;
      const [shaper] = clipInput.connections;
      const [clip] = shaper.connections;
      const masterPaths = [clean, gentleGain, firmGain, clip];
      assert.deepEqual(masterPaths.map(node => node.gain.value), [0, 1, 0, 0]);
      assert.ok(masterPaths.every(node => node.connections[0] === clean.connections[0]));
      for (const [index, compressor] of [gentle, firm, limiter].entries()) {
        assert.equal(compressor.kind, 'compressor');
        const { softClip: _softClip, ...params } = getMasterCompPreset(index + 1);
        assert.deepEqual(Object.fromEntries(Object.keys(params).map(key => [key, compressor[key].value])), params);
      }
      assert.equal(shaper.oversample, '2x');
      const clipAt = sample => shaper.curve[(1 + sample * clipInput.gain.value) * (shaper.curve.length - 1) / 2];
      assert.equal(clipAt(0.5), 0.5);
      const masterInput = 2;
      assert.ok(clipAt(1) < 1 && clipAt(masterInput) > clipAt(1));
      assert.ok(clipAt(masterInput) <= 1 && clipAt(masterInput) < masterInput);
      assert.equal(clipAt(-2), -clipAt(2));
      assert.equal(left.fftSize, 1024);
      assert.equal(right.fftSize, 1024);
      const sampleAt = channel => Math.fround((samples[0] * musicGain.gain.value +
        buffer.getChannelData(channel)[0] * backingGain.gain.value) * bus.gain.value);
      left.getFloatTimeDomainData = data => data.fill(sampleAt(0));
      right.getFloatTimeDomainData = data => data.fill(sampleAt(1));
      audio.currentTime = previewBacking.startTime + 0.25;
      frame();
      assert.equal(progressSample.position, 0.75);
      assert.ok(Math.abs(progressSample.meterData.peakDb - linearPeakToDb(sampleAt(1))) < 1e-8);
      assert.ok(Math.abs(progressSample.meterData.rmsDb -
        linearPeakToDb(Math.hypot(sampleAt(0), sampleAt(1)) / Math.SQRT2)) < 1e-8);
      assert.equal(progressSample.meterData.clipped, true);
      assert.deepEqual(readLiveMasterMeter(), progressSample.meterData);

      for (const [masterComp, masterVol] of [[0, 0], [1, 1], [2, 3], [3, 1.5], [0, 1.5]]) {
        updateLivePreviewMix({ ...settings, backingVol: 0, masterVol, masterComp });
        assert.deepEqual(bus.gain.targets.at(-1), {
          value: Math.min(2, masterVol), time: audio.currentTime, timeConstant: 0.015
        });
        assert.deepEqual(masterPaths.map(node => node.gain.targets.at(-1)),
          masterPaths.map((_, i) => ({ value: Number(masterComp === i), time: audio.currentTime, timeConstant: 0.015 })));
        assert.equal(trackSources(buffer).at(-1), previewBacking);
        assert.equal(previewBacking.stopTimes.length, 0);
      }
      assert.equal(backingGain.gain.targets.at(-1).value, 0);
      assert.ok(startDemoPreviewPlayback(settings, null, null, 0.75));
      assert.equal(previewBacking.stopTimes.length, 1);
      stopDemoPreviewPlayback();
      assert.deepEqual(readLiveMasterMeter(), { peakDb: -Infinity, rmsDb: -Infinity, clipped: false });

      const OfflineCtx = window.OfflineAudioContext;
      let offline;
      window.OfflineAudioContext = class extends OfflineCtx {
        constructor(...args) {
          super(...args);
          offline = this;
        }
      };
      try {
        await renderFinalMixBuffer({ ...settings, masterVol: 1.5, masterComp: 3 });
        const exportBacking = offline.nodes.find(node => node.buffer === buffer);
        assert.equal(exportBacking.offset, 0.25 + session.backingStartSec);
        assert.equal(exportBacking.duration, 1.25);
        assert.equal(exportBacking.connections[0].gain.value, 1.25);
        const [exportBus] = exportBacking.connections[0].connections;
        assert.equal(exportBus.gain.value, 1.5);
        assert.ok(!offline.nodes.some(node => node.kind === 'analyser'));
        assert.equal(exportBus.connections.length, 1);
        const [exportLimiter] = exportBus.connections;
        const [exportClipInput] = exportLimiter.connections;
        const [exportShaper] = exportClipInput.connections;
        const [exportClip] = exportShaper.connections;
        assert.equal(exportLimiter.ratio.value, limiter.ratio.value);
        assert.equal(exportClip.gain.value, 1);
        assert.equal(exportShaper.oversample, '2x');
        assert.deepEqual(exportShaper.curve, shaper.curve);

        await renderFinalMixBuffer({ ...settings, masterVol: 1.5, masterComp: 0 });
        const [exportLinearBus] = offline.nodes.find(node => node.buffer === buffer).connections[0].connections;
        const [exportLinear] = exportLinearBus.connections;
        assert.equal(exportLinear.kind, 'gain');
        assert.equal(exportLinear.gain.value, 1);
        assert.ok(!offline.nodes.some(node => ['compressor', 'waveshaper'].includes(node.kind)));
      } finally {
        window.OfflineAudioContext = OfflineCtx;
      }
      pressLooperPlayStop();
      const restarted = trackSources(buffer).at(-1);
      stopAllTransportForPlayback();
      assert.deepEqual(restarted.connections, []);
      assert.equal(getState().backingTrackPlaying, false);
      assert.equal(getState().loadedTrackName, filename);
      assert.equal(hasLoadedBackingTrack(), true);

      pressLooperPlayStop();
      const replaced = trackSources(buffer).at(-1);
      const bytes = new ArrayBuffer(8);
      audio.decodeAudioData = async data => {
        assert.equal(data, bytes);
        return buffer;
      };
      const file = { name: 'sin-tempo.wav', arrayBuffer: async () => bytes };
      assert.deepEqual(await loadLooperAudioFile(file), { ok: true, name: file.name, duration: 8, detectedBpm: null });
      assert.deepEqual(replaced.connections, []);
      assert.equal(getState().bpm, 128);
      await assert.rejects(loadLooperAudioFile({ ...file, arrayBuffer: async () => { throw new Error('Audio ilegible'); } }));
      assert.equal(getState().loadedTrackName, file.name);

      importLooperSnapshot(loop);
      pressLooperPlayStop();
      const lastPlay = trackSources(buffer).at(-1);
      const pendingLoad = loadLooperAudioFile(file);
      pressLooperClear();
      assert.deepEqual(await pendingLoad, { ok: false });
      assert.deepEqual(lastPlay.connections, []);
      assert.equal(getState().backingTrackPlaying, false);
      assert.equal(getState().loadedTrackName, '');
      assert.equal(getState().loadedTrackDuration, 0);
      assert.equal(getState().loopBars, 0);
      assert.equal(hasLoadedBackingTrack(), false);
      assert.equal(getLoadedBackingTrackBuffer(), null);
      assert.equal(session.backingBuffer, buffer);
      assert.equal(getDebugTelemetry().running, false);
      setBackingTrackVolume(0.90);
    });

    await context.test('el teclado y el looper usan la nota de cada pulsación con el armonizador ON y OFF', playing => {
      resetMusicAfter(playing);
      setState({ rootSemitone: 9, scaleMode: 'custom', customScale: andalusian.degrees, octaveOffset: 0,
        progressionOctave: 0, progressionIndex: 2, bpm: 120, accompaniment: 0, playMode: 'melody', autoHarmonizer: true,
        humanize: 0, selectedSounds: [22], activeSoundSlot: 0 });
      importLooperSnapshot(loopAt120());
      const origin = audio.currentTime;
      startArmedTransportAt(origin, { progressionPlaying: true, looperPlaying: true });
      assert.deepEqual(getActiveChordContext(), [69, 72, 76]);
      audio.currentTime = origin + 6.01;
      schedulerTick();
      assert.deepEqual(getActiveChordContext(), [76, 80, 83]);
      pressLooperRec();
      assert.equal(getState().looperState, 'recording');

      const customScale = getState().customScale;
      for (const [autoHarmonizer, expectedMidi] of [[true, 80], [false, 79]]) {
        setState({ autoHarmonizer });
        const before = oscillators().length;
        pressKey('keydown', 'KeyV');
        audio.currentTime += 0.1;
        pressKey('keyup', 'KeyV');
        assert.deepEqual(pitches(oscillators().slice(before)), [midiToFreq(expectedMidi)]);
        assert.deepEqual(getDegreeTriggerNotes(6, getState()), [79]);
        assert.equal(getState().customScale, customScale);
      }
      pressLooperRec();
      assert.deepEqual(exportLooperSnapshot().events.slice(1).map(event => event.notes), [[80], [79]]);
      toggleProgressionPlayback();
      assert.equal(getActiveChordContext(), null);
    });
  } finally {
    cancelDemoCountIn();
    if (isDemoRecording()) await stopDemoRecording();
    setProgressionVisualCallback(null);
    stopAllTransportForPlayback();
  }
});
