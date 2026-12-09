/** Recetas del laboratorio espectral y selección del Dado Mágico. */

import { ACCOMPANIMENT_PATTERNS } from './accompaniment.js';
import { startOrRestartBeatTransport } from './clock-looper.js';
import { DRUM_PATTERNS } from './drum-engine.js';
import { POPULAR_PROGRESSIONS } from './progressions.js';
import { getState, setState } from './state.js';
import { SYNTH_PRESETS } from './synth-presets.js';
import { getNoteNameUpper } from './theory.js';
import { showSessionToast } from './ui-modals.js';

export const BEAT_DICE_RECIPES = Object.freeze([
  { id: 'melodic-trap', styles: [{
    es: 'Trap Melódico', en: 'Melodic Trap', bpm: [80, 96],
    drumSlot: 0, drums: [0, 13], accompaniments: [2, 3, 8], sounds: [0, 2, 8],
    harmony: [[1, 'm'], [7, 'm'], [9, 'm']], humanize: [0, 1]
  }] },
  { id: 'dark-trap', styles: [{
    es: 'Trap Oscuro', en: 'Dark Trap', bpm: [80, 94],
    drumSlot: 0, drums: [0, 13], accompaniments: [0, 3], sounds: [0, 5, 8],
    harmony: [[0, 'm'], [1, 'm'], [4, 'm']], humanize: [0, 1]
  }] },
  { id: 'dark-reggaeton', styles: [{
    es: 'Reggaeton Dark', en: 'Dark Reggaeton', bpm: [88, 98],
    drumSlot: 1, drums: [1], accompaniments: [0, 1], sounds: [0, 5, 6],
    harmony: [[1, 'm'], [2, 'm'], [5, 'm']], humanize: [0, 1]
  }] },
  { id: 'sad-perreo', styles: [{
    es: 'Perreo Melancólico', en: 'Melancholic Perreo', bpm: [90, 102],
    drumSlot: 1, drums: [1], accompaniments: [1, 3], sounds: [2, 6, 7],
    harmony: [[3, 'M'], [5, 'm'], [15, 'm']], humanize: [0, 1, 2]
  }] },
  { id: 'afro', styles: [
    {
      es: 'Afro Amapiano', en: 'Afro Amapiano', bpm: [104, 114],
      drumSlot: 2, drums: [2], accompaniments: [3, 4], sounds: [1, 4, 5],
      harmony: [[5, 'm'], [12, 'm']], humanize: [1, 2]
    },
    {
      es: 'Afro Sunset', en: 'Afro Sunset', bpm: [96, 110],
      drumSlot: 2, drums: [9, 2], accompaniments: [4, 8], sounds: [3, 4, 6],
      harmony: [[6, 'm'], [12, 'M'], [14, 'M']], humanize: [1, 2]
    }
  ] },
  { id: 'ukg', styles: [{
    es: 'UK Garage 2-Step', en: 'UK Garage 2-Step', bpm: [110, 120],
    drumSlot: 3, drums: [3, 16], accompaniments: [5, 8], sounds: [1, 5, 6],
    harmony: [[11, 'M'], [15, 'm']], humanize: [0, 1]
  }] },
  { id: 'bedroom-pop', styles: [{
    es: 'Indie Bedroom Pop', en: 'Indie Bedroom Pop', bpm: [80, 98],
    drumSlot: 4, drums: [4, 20], accompaniments: [3, 6], sounds: [1, 3, 7],
    harmony: [[9, 'm'], [10, 'M']], humanize: [1, 2]
  }] },
  { id: 'indie-electro', styles: [{
    es: 'Indie Electro', en: 'Indie Electro', bpm: [100, 116],
    drumSlot: 4, drums: [4, 20], accompaniments: [6, 8], sounds: [3, 6, 8],
    harmony: [[9, 'M'], [14, 'M'], [15, 'm']], humanize: [1, 2]
  }] },
  { id: 'drill', styles: [{
    es: 'Drill Bounce', en: 'Drill Bounce', bpm: [82, 96],
    drumSlot: 5, drums: [5], accompaniments: [0, 1], sounds: [0, 5, 7],
    harmony: [[2, 'm'], [4, 'm'], [13, 'm']], humanize: [0, 1]
  }] },
  { id: 'pluggnb', styles: [{
    es: 'Pluggnb Cloud', en: 'Pluggnb Cloud', bpm: [82, 98],
    drumSlot: 6, drums: [6], accompaniments: [2, 3], sounds: [1, 2, 8],
    harmony: [[7, 'M'], [8, 'm'], [10, 'M']], humanize: [1, 2]
  }] },
  { id: 'boom-bap', styles: [{
    es: 'Boom Bap Freestyle', en: 'Boom Bap Freestyle', bpm: [82, 96],
    drumSlot: 7, drums: [7, 24], accompaniments: [0, 3], sounds: [1, 5, 7],
    harmony: [[5, 'm'], [10, 'M'], [13, 'm']], humanize: [1, 2]
  }] },
  { id: 'afro-house', styles: [{
    es: 'Soft Afro House', en: 'Soft Afro House', bpm: [112, 120],
    drumSlot: 8, drums: [8], accompaniments: [4, 7, 8], sounds: [4, 5, 8],
    harmony: [[6, 'm'], [11, 'M'], [15, 'm']], humanize: [0, 1, 2]
  }] }
]);

const DICE_SLOT = 8;

function randomInt(min, max) {
  return min + Math.floor(Math.random() * (max - min + 1));
}

function rollBank(bank, catalog) {
  const candidates = catalog.filter(({ id }) => id !== bank[DICE_SLOT]);
  const { id } = candidates[randomInt(0, candidates.length - 1)];
  const updated = bank.slice(0, DICE_SLOT);
  if (updated.length < DICE_SLOT) {
    const freeItems = catalog.filter(item => item.id !== id && !updated.includes(item.id));
    updated.push(...freeItems.slice(0, DICE_SLOT - updated.length).map(item => item.id));
  }
  updated.push(id);
  return updated;
}

export function rollSingleBankSlot9(bankType) {
  const banks = {
    sounds: { selection: 'selectedSounds', active: 'activeSoundSlot', slot: DICE_SLOT, catalog: SYNTH_PRESETS },
    accomp: { selection: 'selectedAccompaniments', active: 'accompaniment', slot: DICE_SLOT + 1, catalog: ACCOMPANIMENT_PATTERNS },
    drums: { selection: 'selectedDrums', active: 'activeDrumSlot', slot: DICE_SLOT, catalog: DRUM_PATTERNS }
  };
  const { selection, active, slot, catalog } = banks[bankType];
  const updated = rollBank(getState()[selection], catalog);
  const id = updated[DICE_SLOT];
  setState({ [selection]: updated, [active]: slot });
  return { bankType, id, name: catalog[id].name };
}

export function rollBeatDice() {
  const st = getState();
  const selectedSounds = rollBank(st.selectedSounds, SYNTH_PRESETS);
  const selectedDrums = rollBank(st.selectedDrums, DRUM_PATTERNS);
  const selectedAccompaniments = rollBank(st.selectedAccompaniments, ACCOMPANIMENT_PATTERNS);
  const bpm = randomInt(80, 120);
  const rootSemitone = randomInt(0, 11);
  const scaleMode = Math.random() < 0.5 ? 'M' : 'm';
  const progressionIndex = randomInt(0, POPULAR_PROGRESSIONS.length - 1);
  const humanize = randomInt(0, 2);
  const label = DRUM_PATTERNS[selectedDrums[DICE_SLOT]].name;
  const key = getNoteNameUpper(rootSemitone, st.notation) + (scaleMode === 'm' ? 'm' : '');

  startOrRestartBeatTransport({
    bpm, rootSemitone, scaleMode, progressionIndex, humanize,
    activeSoundSlot: DICE_SLOT, selectedSounds,
    activeDrumSlot: DICE_SLOT, selectedDrums,
    accompaniment: DICE_SLOT + 1, selectedAccompaniments,
    playMode: 'melody'
  });
  showSessionToast('dice.rolled', { label, bpm, key });
  return { label, bpm, rootSemitone, scaleMode };
}
