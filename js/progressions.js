/**
 * progressions.js — Catálogo de progresiones y reproducción a compás.
 */

import { ensureAudioUnlocked } from './audio-core.js';
import { setProgressionAccompanimentDegree } from './accompaniment.js';
import { toggleProgressionPlayback } from './clock-looper.js';
import { setActiveHarmonicRootMidi } from './drum-engine.js';
import { getState, setState } from './state.js';
import { startHumanizedVoiceGroup } from './synth-presets.js';
import { getDiatonicDegrees, ROMAN_DEGREES, setActiveChordContext } from './theory.js';

export const POPULAR_PROGRESSIONS = Object.freeze([
  ['trap_dark', 'Trap Oscuro', 'Dark Trap', [0, 5], 'Trap', 'Trap'],
  ['dark_descent', 'Descenso Urbano', 'Dark Descent', [0, 5, 2, 6], 'Trap / Urbano', 'Trap / Urban'],
  ['andalusian', 'Cadencia Andaluza', 'Andalusian Cadence', [0, 6, 5, 4], 'Flamenco Urbano', 'Urban Flamenco'],
  ['reggaeton', 'Urbano / Reggaeton', 'Urban / Reggaeton', [5, 3, 0, 4], 'Reggaeton', 'Reggaeton'],
  ['trap_tension', 'Tensión Trap', 'Trap Tension', [0, 3, 5, 4], 'Drill / Trap', 'Drill / Trap'],
  ['minor_circle', 'Círculo Menor', 'Minor Circle', [0, 3, 6, 2], 'Reggaeton / Afro', 'Reggaeton / Afro'],
  ['afro_sunset', 'Afro Sunset', 'Afro Sunset', [3, 6, 2, 5], 'Afrobeats', 'Afrobeats'],
  ['pluggnb_dream', 'Pluggnb Dream', 'Pluggnb Dream', [0, 5, 3, 4], 'Pluggnb / R&B', 'Pluggnb / R&B'],
  ['pluggnb_night', 'Pluggnb Nocturno', 'Midnight Pluggnb', [0, 3, 6, 5], 'Pluggnb', 'Pluggnb'],
  ['indie_bittersweet', 'Indie Melancólico', 'Indie Bittersweet', [0, 2, 5, 3], 'Indie Pop', 'Indie Pop'],
  ['bedroom_jazz', 'Bedroom Jazz-Pop', 'Bedroom Jazz-Pop', [0, 5, 1, 4], 'Bedroom Pop', 'Bedroom Pop'],
  ['ukg_club', 'UKG / Soft Club', 'UKG / Soft Club', [5, 4, 3, 4], 'UK Garage', 'UK Garage'],
  ['afro_vamp', 'Afro Vamp 2 Acordes', 'Afro 2-Chord Vamp', [0, 3], 'Afrobeats', 'Afrobeats'],
  ['hiphop_loop', 'Hip-Hop Freestyle', 'Hip-Hop Freestyle', [0, 4], 'Hip-Hop', 'Hip-Hop'],
  ['indie_emotive', 'Pop Indie Emotivo', 'Emotive Indie Pop', [3, 4, 2, 5], 'Indie Electrónico', 'Electronic Indie'],
  ['urban_anthem', 'Estribillo Urbano', 'Urban Anthem', [5, 6, 0, 0], 'Urbano / Club', 'Urban / Club'],
  ['universal_pop', 'Pop Universal', 'Universal Pop', [0, 4, 5, 3], 'Pop', 'Pop'],
  ['indie_anthem', 'Himno Indie', 'Indie Anthem', [3, 0, 4, 5], 'Indie Pop', 'Indie Pop'],
  ['neo_soul_walk', 'Neo-Soul Descendente', 'Descending Neo-Soul', [3, 2, 1, 0], 'Neo-Soul', 'Neo-Soul'],
  ['urban_bounce', 'Rebote Urbano', 'Urban Bounce', [0, 6, 5, 6], 'Urbano / Trap', 'Urban / Trap'],
  ['latin_flow', 'Flow Latino', 'Latin Flow', [0, 4, 5, 2], 'Reggaeton / Pop', 'Reggaeton / Pop'],
  ['dark_vamp', 'Vampiro Oscuro', 'Dark Vamp', [0, 6], 'Trap / Drill', 'Trap / Drill'],
  ['dream_pop', 'Dream Pop', 'Dream Pop', [3, 4, 0, 5], 'Indie / Dream Pop', 'Indie / Dream Pop'],
  ['emotional_rnb', 'R&B Emotivo', 'Emotional R&B', [1, 4, 0, 5], 'R&B / Soul', 'R&B / Soul'],
  ['afro_groove', 'Groove Afro', 'Afro Groove', [0, 3, 4, 3], 'Afrobeats', 'Afrobeats'],
  ['house_lift', 'Subida House', 'House Lift', [5, 3, 4, 2], 'House / Club', 'House / Club'],
  ['nostalgic_rise', 'Ascenso Nostálgico', 'Nostalgic Rise', [0, 2, 3, 4], 'Balada / Indie', 'Ballad / Indie'],
  ['trap_climb', 'Escalera Trap', 'Trap Climb', [0, 5, 3, 6], 'Trap Melódico', 'Melodic Trap'],
  ['chill_loop', 'Loop Chill 2 Acordes', 'Chill 2-Chord Loop', [3, 0], 'Lo-Fi / Indie', 'Lo-Fi / Indie'],
  ['urban_minor_cadence', 'Cadencia Nocturna', 'Midnight Cadence', [0, 6, 3, 4], 'Urbano / R&B', 'Urban / R&B'],
  ['synth_drive', 'Pulso Synthwave', 'Synthwave Drive', [5, 6, 0, 4], 'Electrónica', 'Electronic'],
  ['pachelbel', 'Canon Clásico', 'Classic Canon', [0, 4, 5, 2, 3, 0, 3, 4], 'Clásica / Pop', 'Classical / Pop']
].map(([id, nameEs, nameEn, degrees, genreEs, genreEn]) => Object.freeze({
  id, nameEs, nameEn, roman: degrees.map(degree => ROMAN_DEGREES[degree]).join(' - '),
  degrees: Object.freeze(degrees), genreEs, genreEn
})));

const activeVoices = new Set();
let visualCallback = null;
let chordChangeTimer = null;

export function setProgressionVisualCallback(fn) {
  visualCallback = typeof fn === 'function' ? fn : null;
}

export function onProgressionClockStep(absStepIndex, stepTime) {
  const st = getState();
  if (!st.progressionPlaying || absStepIndex % 16 !== 0) return;

  const prog = POPULAR_PROGRESSIONS[st.progressionIndex];
  if (!prog) return;
  const barIndex = Math.floor(absStepIndex / 16);
  const degreeIndex = prog.degrees[barIndex % prog.degrees.length];
  const now = ensureAudioUnlocked().currentTime;

  for (const voice of activeVoices) {
    if (voice.endsAt <= now) activeVoices.delete(voice);
  }

  setProgressionAccompanimentDegree(degreeIndex, stepTime);
  const degree = getDiatonicDegrees(st.rootSemitone, st.scaleMode, st.progressionOctave, st.customScale, st.notation)[degreeIndex];
  setActiveHarmonicRootMidi(degree.rootMidi, 'progression');
  if (st.accompaniment === 0) {
    const barDur = (60 / st.bpm) * 4;
    const voice = startHumanizedVoiceGroup(degree.triadMidi, {
      when: stepTime,
      duration: barDur * 0.96,
      velocity: 0.78,
      humanize: st.humanize
    });
    activeVoices.add(voice);
  }

  // El reloj programa el audio por adelantado. El teclado sigue el compás que ya está sonando.
  const applyChordChange = () => {
    chordChangeTimer = null;
    setActiveChordContext(degree.triadMidi, 'progression');
    visualCallback?.(degreeIndex);
  };
  clearTimeout(chordChangeTimer);
  if (stepTime <= now) {
    applyChordChange();
  } else {
    chordChangeTimer = setTimeout(applyChordChange, (stepTime - now) * 1000);
  }
}

export function stopProgressionPlaybackEngine() {
  setActiveHarmonicRootMidi(null, 'progression');
  setActiveChordContext(null, 'progression');
  setProgressionAccompanimentDegree(null);
  for (const voice of activeVoices) voice.stop(null, true);
  activeVoices.clear();
  clearTimeout(chordChangeTimer);
  chordChangeTimer = null;
  visualCallback?.(null);
}

export function selectProgression(deltaOrIndex, isAbsolute = false) {
  const st = getState();
  if (!Number.isInteger(deltaOrIndex)) return st.progressionIndex;

  const count = POPULAR_PROGRESSIONS.length + 1;
  const position = st.progressionIndex + 1 + deltaOrIndex;
  const index = isAbsolute
    ? Math.max(-1, Math.min(count - 2, deltaOrIndex))
    : ((position % count + count) % count) - 1;
  if (index === -1 && st.progressionPlaying) toggleProgressionPlayback();
  setState({ progressionIndex: index });
  return index;
}
