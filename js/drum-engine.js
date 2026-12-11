/**
 * Batería seca sintetizada por kit. Cada patrón contiene 16 semicorcheas.
 */
import { ensureAudioUnlocked, getDrumDestination, triggerSynthSidechain } from './audio-core.js';
import { getState } from './state.js';
import { midiToFreq } from './theory.js';

const SILENCE = 0.0001;
const CHOKE_TIME = 0.010;

// Por voz: afinación, forma del ataque, duración y color de cada kit.
const KITS = {
  // kick: frecuencia inicial/final, caída, duración, clic
  // snare: cuerpo, corte de bordona, transitorio, cola, realce de bordona opcional
  // clap: banda, cola y realce opcional | hats: corte y cola abierta | rim: tono y resonancia
  // perc: shaker/tom, frecuencia y cola | bass: cola 808 y Log Drum
  trap: {
    kick: [148, 47, 0.038, 0.18, 0.11], snare: [205, 1350, 3400, 0.14],
    clap: [2650, 0.15], hats: [9100, 0.21], rim: [480, 1750],
    perc: ['tom', 236, 0.10], bass: [0.72, 0.33]
  },
  dembow: {
    kick: [178, 54, 0.031, 0.15, 0.16], snare: [224, 1480, 3650, 0.105],
    clap: [2960, 0.11], hats: [8200, 0.16], rim: [610, 2440],
    perc: ['shaker', 5800, 0.074], bass: [0.39, 0.26]
  },
  afro: {
    kick: [130, 51, 0.034, 0.16, 0.083], snare: [188, 1200, 2850, 0.12],
    clap: [2340, 0.12, 1.20], hats: [7900, 0.23], rim: [390, 1460],
    perc: ['shaker', 5200, 0.099], bass: [0.44, 0.42]
  },
  ukg: {
    kick: [188, 53, 0.026, 0.13, 0.14], snare: [235, 1550, 3800, 0.10],
    clap: [3250, 0.10], hats: [10400, 0.18], rim: [520, 2140],
    perc: ['shaker', 6200, 0.057], bass: [0.35, 0.22]
  },
  indie: {
    kick: [124, 58, 0.044, 0.16, 0.063], snare: [165, 950, 2510, 0.19],
    clap: [1920, 0.17], hats: [7200, 0.25], rim: [335, 1330],
    perc: ['tom', 158, 0.19], bass: [0.38, 0.31]
  },
  drill: {
    kick: [166, 49, 0.034, 0.15, 0.14], snare: [229, 1600, 3700, 0.13, 1.72],
    clap: [3040, 0.115], hats: [11100, 0.19], rim: [555, 2190],
    perc: ['tom', 208, 0.095], bass: [0.81, 0.35]
  },
  pluggnb: {
    kick: [142, 52, 0.031, 0.13, 0.076], snare: [198, 1430, 3550, 0.11],
    clap: [3400, 0.18], hats: [9800, 0.26], rim: [450, 1980],
    perc: ['shaker', 6600, 0.078], bass: [0.56, 0.27]
  },
  boombap: {
    kick: [118, 55, 0.052, 0.21, 0.090], snare: [182, 1050, 2650, 0.20],
    clap: [2080, 0.14], hats: [7000, 0.20], rim: [365, 1500],
    perc: ['tom', 170, 0.16], bass: [0.39, 0.28]
  },
  house: {
    kick: [156, 48, 0.045, 0.23, 0.104], snare: [200, 1240, 3050, 0.15],
    clap: [2620, 0.17], hats: [8700, 0.28], rim: [438, 1670],
    perc: ['shaker', 5500, 0.085], bass: [0.42, 0.31]
  },
  analog: {
    kick: [152, 45, 0.055, 0.23, 0.088], snare: [190, 1120, 3200, 0.18],
    clap: [2240, 0.20], hats: [8400, 0.28], rim: [545, 1870],
    perc: ['tom', 256, 0.15], bass: [0.52, 0.32]
  },
  latin: {
    kick: [134, 60, 0.042, 0.14, 0.079], snare: [213, 1220, 2920, 0.11],
    clap: [2480, 0.13], hats: [7200, 0.19], rim: [420, 1840],
    perc: ['shaker', 4800, 0.089], bass: [0.31, 0.26]
  },
  live: {
    kick: [116, 61, 0.048, 0.17, 0.12], snare: [175, 980, 2420, 0.22],
    clap: [2140, 0.16], hats: [7600, 0.29], rim: [352, 1360],
    perc: ['tom', 142, 0.22], bass: [0.36, 0.30]
  }
};

function pat(id, name, category, kit, swing, tracks) {
  return { id, name, category, kit, swing, tracks };
}

export const DRUM_PATTERNS = [
  pat(0, 'Trap 808', 'Hip-Hop · Sub y redobles', 'trap', 0, {
    K: 'X.....X...X..x..',
    8: 'X.....X...x..X..',
    S: '....X.......X...',
    H: 'X.x.x.R.X.x.Tx..',
    O: '.......x.......x'
  }),
  pat(1, 'Reggaeton Dark', 'Urbano · Dembow oscuro', 'dembow', 0.04, {
    K: 'X...X...X...X...',
    8: 'X.....x.X.....x.',
    C: '...X..x....X..x.',
    R: '...x..X....x..X.',
    H: 'x.x.x.x.x.x.x.x.',
    P: '..x....x..x....x'
  }),
  pat(2, 'Afro Amapiano', 'Amapiano · Log Drum', 'afro', 0.26, {
    K: 'X...X...X...X...',
    L: '..X..x.X..x.X..X',
    C: '....X.......X...',
    H: '..x..x....x..x..',
    P: 'x.Xx.xX.x.Xx.xX.',
    R: '...x..X....x.X..'
  }),
  pat(3, 'UK Garage 2-Step', 'UK Garage · Bombo quebrado', 'ukg', 0.34, {
    K: 'X.........X.....',
    S: '....X..x....X...',
    H: '.xX.x.R.x.X.x.Rx',
    O: '..x.....x.....x.',
    R: '.......x.....x..'
  }),
  pat(4, 'Indie Electro', 'Indie · Caja y tom cálidos', 'indie', 0.18, {
    K: 'X..x..X.X..x....',
    8: 'x.......x.......',
    S: '....X..x....X...',
    H: 'X.x.x.x.X.x.x.x.',
    O: '..............x.',
    P: '.......x..x....x'
  }),
  pat(5, 'Drill Bounce', 'Drill · Glide de octava', 'drill', 0.08, {
    K: 'X.....X..x.X..X.',
    8: 'X.....G..x.X..G.',
    S: '............X...',
    H: 'X..x.T.xX..x.T.x',
    O: '....x.....x.....'
  }),
  pat(6, 'Pluggnb Cloud', 'Pluggnb · Palmas brillantes', 'pluggnb', 0.10, {
    K: 'X.....x.X..X....',
    8: 'X..x..X.X..X..x.',
    C: '....X.......X...',
    H: 'x.x.R.x.x.x.x.Rx',
    R: '.......x.......x'
  }),
  pat(7, 'Boom Bap MPC', 'Hip-Hop · Caja y notas fantasma', 'boombap', 0.32, {
    K: 'X..x...xX.X.....',
    S: '....X..x.x..X..x',
    H: 'X.x.X.x.X.x.X.xx',
    P: '...x......x.....'
  }),
  pat(8, 'Afro / Soft House', 'House · Bombo a negras', 'house', 0.16, {
    K: 'X...X...X...X...',
    8: '.x...x...x...x..',
    C: '....X.......X...',
    H: 'x..xx..xx..xx..x',
    O: '..X...X...X...X.',
    P: '.x.x.x.x.x.x.x.x'
  }),
  pat(9, 'Afrobeat Lagos', 'África · Polirritmia', 'afro', 0.24, {
    K: 'X..x..X...x...X.',
    L: '...x....X..x....',
    R: 'x.x..x.x..x.x...',
    H: 'x.xxx.xxx.xxx.xx',
    P: '....X..x....X..x'
  }),
  pat(10, 'Synthwave 80s', 'Retro · Linndrum Drive', 'analog', 0.06, {
    K: 'X...x...X.x.....',
    S: '....X.......X...',
    C: '....x.......x...',
    H: 'x.x.x.x.x.x.x.x.',
    P: '..............xx'
  }),
  pat(11, 'Disco 70s', 'Studio 54 · Hi-Hat Abierto', 'house', 0.12, {
    K: 'X...X...X...X...',
    S: '....X.......X...',
    C: '....X.......X...',
    H: 'X.x.X.x.X.x.X.x.',
    O: '..X...X...X...X.'
  }),
  pat(12, 'Neo-Soul Swing', 'Dilla · Pocket Groove', 'boombap', 0.36, {
    K: 'X..x....X..x....',
    S: '....X..x....X...',
    R: '.......x.......x',
    H: 'x.x.x.x.x.x.x.x.'
  }),
  pat(13, 'Trap Hi-Hats', '808 · Redobles Rápidos', 'trap', 0.02, {
    K: 'X.....X...x...X.',
    8: 'X.....X...x...G.',
    C: '........X.......',
    H: 'XxxRX.x.XxxTXxRx',
    O: '....x.......x...'
  }),
  pat(14, 'Drum & Bass', 'Breakbeat · Amen Ligero', 'ukg', 0.16, {
    K: 'X.........X.....',
    S: '....X..x....X..x',
    H: 'X.x.X.x.X.x.X.x.'
  }),
  pat(15, 'Techno Minimal', 'Berlín · Hipnótico', 'analog', 0.08, {
    K: 'X...X...X...X...',
    R: '..x...x...x..xx.',
    H: '..X...X...X...X.',
    P: '...x...x...x...x'
  }),
  pat(16, 'Garage Shuffle', 'Londres · Shuffle Skippy', 'ukg', 0.3, {
    K: 'X.....x...X.....',
    S: '....X.......X...',
    H: 'x.X.x.x.x.X.x.xx',
    R: '.......x.......x'
  }),
  pat(17, 'Samba Ligera', 'Brasil · Surdo y Tamborim', 'latin', 0, {
    K: 'X..XX..XX..XX..X',
    R: 'x.x..x.x.x..x.x.',
    H: 'xxxxxxxxxxxxxxxx',
    P: '..X...X...X...X.'
  }),
  pat(18, 'Bolero Clásico', 'Latino · Cálido Nocturno', 'latin', 0.12, {
    K: 'X.....x.X.....x.',
    R: 'X..x..x.X..x..x.',
    H: 'x.x.x.x.x.x.x.x.',
    P: '....X..x....X..x'
  }),
  pat(19, 'Motown Soul', 'Detroit · Caja en los 4 Tiempos', 'live', 0.14, {
    K: 'X..x....X..x....',
    S: 'X...X...X...X...',
    H: 'x.x.x.x.x.x.x.x.',
    C: '....X.......X...'
  }),
  pat(20, 'Indie Rock', 'Garaje · Directo', 'indie', 0.1, {
    K: 'X.x.....X.x...x.',
    S: '....X..x....X...',
    H: 'X.x.X.x.X.x.X.x.',
    O: '..............X.'
  }),
  pat(21, 'Motorik Kraut', 'Neu! · Autopista 4/4', 'live', 0.02, {
    K: 'X.x.X.x.X.x.X.x.',
    S: '....X.......X...',
    H: 'xxxxxxxxxxxxxxxx',
    O: '..............X.'
  }),
  pat(22, 'Electro 808', 'Kraftwerk · Robótico', 'analog', 0.08, {
    K: 'X..x..X.....X...',
    8: 'X.....x.....X...',
    S: '....X.......X...',
    C: '....X..x....X...',
    H: 'x.x.x.x.x.x.x.x.',
    P: '...x......xx....'
  }),
  pat(23, 'Breakbeat Funky', 'Block Party · B-Boy', 'ukg', 0.24, {
    K: 'X.x...X...x.....',
    S: '....X..x.x..X..x',
    H: 'X.x.X.x.X.x.X.x.',
    P: '.......x......x.'
  }),
  pat(24, 'Hip-Hop Jazz', 'A Tribe · Suave', 'boombap', 0.29, {
    K: 'X..x......X.x...',
    R: '....X.......X...',
    H: 'x.X.x.X.x.X.x.X.',
    P: '.......x........'
  }),
  pat(25, 'R&B Slow Jam', 'Balada Soul · Sedoso', 'pluggnb', 0.17, {
    K: 'X..x......x.X...',
    C: '....X.......X...',
    R: '....X..x....X...',
    H: 'x.x.x.x.x.x.x.xx'
  }),
  pat(26, 'Cumbia Digital', 'Andes · Güiro y Conga', 'dembow', 0.08, {
    K: 'X...X...X...X...',
    H: 'x..xx..xx..xx..x',
    P: '..X...x...X...x.',
    R: '....X.......X...'
  }),
  pat(27, 'Salsa Clave 2-3', 'Caribe · Son Montuno', 'latin', 0.04, {
    K: '...x..X....x..X.',
    R: '..X.X...X..x.x..',
    H: 'x.x.x.x.x.x.x.x.',
    P: 'X..x..X.X..x..X.'
  }),
  pat(28, 'Tango Electrónico', 'Buenos Aires · Marcato', 'analog', 0.03, {
    K: 'X...X...X...X..x',
    S: '....X.......X.x.',
    R: 'X..x..X.X..x..X.',
    H: 'x.x.x.x.x.x.x.x.'
  }),
  pat(29, 'Rumba Pop', 'Mediterráneo · Palmas', 'latin', 0.1, {
    K: 'X..x..X...x.X...',
    C: '..x.X..x..x.X.x.',
    H: 'x.x.x.x.x.x.x.x.',
    P: '...x..X....x..X.'
  }),
  pat(30, 'Shuffle Blues', 'Chicago · Atresillado', 'live', 0.4, {
    K: 'X..x..X...x.....',
    S: '....X..x....X..x',
    H: 'X..xX..xX..xX..x'
  }),
  pat(31, 'Country Train', 'Nashville · Locomotora', 'live', 0.12, {
    K: 'X...X...X...X...',
    S: '..x.X.x...x.X.xx',
    H: 'x.x.x.x.x.x.x.x.'
  }),
  pat(32, 'Gospel Groove', 'Iglesia · Palmas a Contratiempo', 'indie', 0.2, {
    K: 'X.x...X.X.x.....',
    S: '....X.......X...',
    C: '..X...X...X...X.',
    H: 'X.x.X.x.X.x.X.x.'
  }),
  pat(33, 'Ambient Pulse', 'Espacial · Minimalista', 'pluggnb', 0.1, {
    K: 'X.......x.......',
    R: '............x...',
    H: 'x...x...x...x...',
    P: '......x.......x.'
  }),
  pat(34, 'IDM Microbeat', 'Warp · Glitch Elegante', 'ukg', 0.28, {
    K: 'X..x....x.X.....',
    R: '....X.xx....X..x',
    H: 'xx.xx.x.xxx.x.xx',
    P: '..x.......x.....'
  }),
  pat(35, 'Dubstep Half-Time', 'Subgrave · Caja en el 3', 'drill', 0.05, {
    K: 'X.....x.........',
    8: 'X.....x.....G...',
    S: '........X.......',
    H: 'x.x.x.x.x.x.x.x.',
    O: '......X.......X.'
  }),
  pat(36, 'Miami Bass', 'Electro · Boom 808', 'trap', 0.06, {
    K: 'X..x..X...x.X...',
    8: 'X..x..X...x.X...',
    C: '....X.......X...',
    H: 'xxxxxxxxxxxxxxxx',
    O: '..x...x...x...x.'
  }),
  pat(37, 'Italo Disco', 'Milán 1983 · Arpeggio Beat', 'analog', 0.08, {
    K: 'X...X...X...X...',
    S: '....X.......X...',
    C: '....X.......X...',
    H: 'x.X.x.X.x.X.x.X.',
    P: '...........x..xx'
  }),
  pat(38, 'French Touch', 'París · Filtro Funk', 'house', 0.16, {
    K: 'X...X...X...X..x',
    C: '....X.......X...',
    H: 'x.X.x.X.x.X.x.X.',
    O: '..X.......X.....'
  }),
  pat(39, 'Deep House', 'Nocturno · Percusivo', 'house', 0.2, {
    K: 'X...X...X...X...',
    R: '....X.......X...',
    H: '..X...X...X..xX.',
    P: '...x..x....x..x.'
  }),
  pat(40, 'Tribal Perc', 'Selva · Tambores', 'afro', 0.24, {
    K: 'X..x..X.X..x..X.',
    L: '..x.....X...x...',
    P: '.x.X.x...x.X.x.X',
    R: 'X..x..x.X..x..x.',
    H: 'x.x.x.x.x.x.x.x.'
  }),
  pat(41, 'Cha-Cha-Chá', 'Habana · Ritmo Salón', 'latin', 0.11, {
    K: 'X...x...X...x...',
    R: '..X...X...X.X.X.',
    H: 'x.x.x.x.x.x.x.x.',
    P: '....X..x....X.X.'
  }),
  pat(42, 'Mambo Beat', 'Pérez Prado · Big Band', 'latin', 0.08, {
    K: 'X..x..X...x.X...',
    R: 'X..x..x...x.x...',
    H: 'X.x.X.x.X.x.X.x.',
    P: '..X.X..x..X.X..x'
  }),
  pat(43, 'Dancehall Kingston', 'Riddim · Rebote', 'dembow', 0.06, {
    K: 'X..x..X.X..x..X.',
    R: '...X..X....X..X.',
    H: 'x.x.x.x.x.x.x.x.'
  }),
  pat(44, 'Ska Upbeat', '2-Tone · Contratiempo', 'live', 0.15, {
    K: 'X.......X.......',
    S: '....X.......X..x',
    H: '..X...X...X...X.',
    R: '..x...x...x...x.'
  }),
  pat(45, 'Punk Fast', 'D-Beat · Energía Alta', 'live', 0, {
    K: 'X.X...X.X.X...X.',
    S: '..X...X...X...X.',
    H: 'X.X.X.X.X.X.X.X.',
    O: '..............X.'
  }),
  pat(46, 'Ballad Rimshot', 'Íntimo · Balada Acústica', 'indie', 0.1, {
    K: 'X.........x.....',
    R: '....X.......X...',
    H: 'x.x.x.x.x.x.x.x.'
  }),
  pat(47, 'Chillhop Dust', 'Estudio · Vinilo Suave', 'boombap', 0.31, {
    K: 'X..x......X.....',
    R: '....X..x........',
    S: '............X...',
    H: 'x.x.x.x.x.x.x.xx'
  }),
  pat(48, 'Vaporwave Slow', 'Mallsoft · Eco 80s', 'analog', 0.16, {
    K: 'X.....X...X.....',
    S: '....X.......X...',
    C: '............X...',
    H: 'x.x.x.x.x.x.x.x.',
    P: '......x.......xx'
  }),
  pat(49, 'Estadio Rock', 'We Will · Himno Arena', 'live', 0.04, {
    K: 'X.X.....X.X.....',
    C: '....X.......X...',
    S: '....X.......X...',
    H: 'x.x.x.x.x.x.x.x.'
  })
];

let manualRootMidi = null;
let progressionRootMidi = null;
let keyboard808Midi = null;

export function setActiveHarmonicRootMidi(midiNote, source = 'manual') {
  const note = Number.isInteger(midiNote) ? midiNote : null;
  if (source === 'progression') progressionRootMidi = note;
  else manualRootMidi = note;
}

function foldIntoOctave(midi, octaveStart) {
  return midi - 12 * Math.floor((midi - octaveStart) / 12);
}

export function getActiveHarmonicRootMidi() {
  return manualRootMidi ?? progressionRootMidi ?? foldIntoOctave(getState().rootSemitone, 25);
}

export function setKeyboard808Midi(midiNote) {
  const note = Number.isInteger(midiNote) ? foldIntoOctave(midiNote, 25) : null;
  if (keyboard808Midi === note) return;
  keyboard808Midi = note;
  if (activeBass.size === 0) return;
  const target = note ?? foldIntoOctave(getActiveHarmonicRootMidi(), 25);
  const now = ensureAudioUnlocked().currentTime;
  for (const group of activeBass) {
    if (group.detune && group.endsAt > now) {
      group.detune.setTargetAtTime((target - group.baseMidi) * 100, now, 0.008);
    }
  }
}

export function getDrumPatternById(patternId) {
  const id = Math.trunc(Number(patternId) || 0);
  return DRUM_PATTERNS[Math.max(0, Math.min(DRUM_PATTERNS.length - 1, id))];
}

export function getActiveDrumPattern() {
  const { activeDrumSlot, selectedDrums } = getState();
  const slot = Math.max(0, Math.min(selectedDrums.length - 1, activeDrumSlot || 0));
  return getDrumPatternById(selectedDrums[slot]);
}

export function getActiveDrumSwing() {
  return getActiveDrumPattern().swing;
}

export function getDrumSwingDelay(step, stepDur, swing = 0) {
  return step % 2 === 1 ? swing * stepDur * 0.55 : 0;
}

let noiseBuffer = null;

function noiseSource(ctx) {
  if (!noiseBuffer || noiseBuffer.sampleRate !== ctx.sampleRate) {
    noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const samples = noiseBuffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  }
  const source = ctx.createBufferSource();
  source.buffer = noiseBuffer;
  return source;
}

function filter(ctx, type, hz, q, t, gainDb = 0) {
  const node = ctx.createBiquadFilter();
  node.type = type;
  node.frequency.setValueAtTime(hz, t);
  node.Q.setValueAtTime(q, t);
  if (type === 'peaking') node.gain.setValueAtTime(gainDb, t);
  return node;
}

function sweptOscillator(ctx, type, from, to, sweep, t) {
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(from, t);
  if (sweep > 0) osc.frequency.exponentialRampToValueAtTime(to, t + sweep);
  return osc;
}

function clipCurve(drive, bias = 0) {
  return Float32Array.from({ length: 2049 }, (_, i) => {
    const x = i / 1024 - 1;
    return (Math.tanh(drive * x + bias) - Math.tanh(bias)) / drive;
  });
}

const KICK_CURVE = clipCurve(1.42, 0.06);
const SUB_CURVE = clipCurve(3.05, 0.28);
const LOG_CURVE = clipCurve(2.0, 0.38);

function saturator(ctx, curve) {
  const node = ctx.createWaveShaper();
  node.curve = curve;
  node.oversample = getState().performanceMode === 'studio' ? '2x' : 'none';
  return node;
}

function playLayer(ctx, source, filters, dest, t, peak, decay, attack = 0.002, sustain = 0) {
  const env = ctx.createGain();
  const end = t + decay;
  env.gain.setValueAtTime(SILENCE, t);
  env.gain.linearRampToValueAtTime(peak, t + attack);
  if (sustain > 0) env.gain.exponentialRampToValueAtTime(peak * sustain, t + decay * 0.78);
  env.gain.exponentialRampToValueAtTime(SILENCE, end);
  env.gain.linearRampToValueAtTime(0, end + 0.002);

  let previous = source;
  for (const node of filters) {
    previous.connect(node);
    previous = node;
  }
  previous.connect(env);
  env.connect(dest);
  source.addEventListener('ended', () => {
    source.disconnect();
    for (const node of filters) node.disconnect();
    env.disconnect();
  }, { once: true });
  source.start(t);
  source.stop(end + 0.002);
  return { source, endsAt: end + 0.002 };
}

function playKick(ctx, kit, dest, t, vel) {
  const [start, body, sweep, decay, click] = kit.kick;
  const osc = sweptOscillator(ctx, 'sine', start, body, sweep, t);
  osc.frequency.exponentialRampToValueAtTime(body * 0.86, t + decay * 0.88);
  playLayer(ctx, osc, [saturator(ctx, KICK_CURVE)], dest, t, vel * 1.07, decay, 0.002, 0.052);

  const edge = filter(ctx, 'bandpass', start * 16, 0.95, t);
  playLayer(ctx, noiseSource(ctx), [edge], dest, t, vel * click, 0.017, 0.001);
  if (getState().performanceMode !== 'eco') {
    const tick = filter(ctx, 'highpass', start * 29, 0.7, t);
    playLayer(ctx, noiseSource(ctx), [tick], dest, t, vel * click * 0.38, 0.009, 0.001);
  }
}

function playSnare(ctx, kit, dest, t, vel) {
  const [body, cutoff, snap, decay, wireBoost = 1] = kit.snare;
  const shell = sweptOscillator(ctx, 'triangle', body, body * 0.68, 0.049, t);
  playLayer(ctx, shell, [], dest, t, vel * 0.27, decay * 0.67, 0.0015);
  const noiseFilters = [
    filter(ctx, 'highpass', cutoff, 0.7, t),
    filter(ctx, 'bandpass', snap * 0.84, 0.72, t)
  ];
  playLayer(ctx, noiseSource(ctx), noiseFilters, dest, t, vel * 0.75 * wireBoost, decay, 0.002, 0.083);
  if (getState().performanceMode !== 'eco') {
    const transient = filter(ctx, 'bandpass', snap, 1.3, t);
    playLayer(ctx, noiseSource(ctx), [transient], dest, t, vel * 0.33 * wireBoost, 0.023, 0.001);
  }
}

function playClap(ctx, kit, dest, t, vel) {
  const [band, decay, accent = 1] = kit.clap;
  const level = vel * accent;
  const burstCount = getState().performanceMode === 'eco' ? 1 : 3;
  for (let i = 0; i < burstCount; i++) {
    const at = t + i * 0.009;
    const burst = filter(ctx, 'bandpass', band * (1.06 - i * 0.055), 1.2, at);
    playLayer(ctx, noiseSource(ctx), [burst], dest, at, level * (0.31 + i * 0.049), 0.016, 0.001);
  }
  const tailTime = t + 0.018;
  const tail = [
    filter(ctx, 'highpass', 1800, 0.65, tailTime),
    filter(ctx, 'lowpass', 4500, 0.65, tailTime)
  ];
  playLayer(ctx, noiseSource(ctx), tail, dest, tailTime, level * 0.49, decay, 0.004, 0.089);
}

function playRim(ctx, kit, dest, t, vel) {
  const [pitch, resonant] = kit.rim;
  const wood = sweptOscillator(ctx, 'triangle', pitch, pitch * 0.71, 0.024, t);
  const ring = filter(ctx, 'bandpass', resonant, 2.6, t);
  playLayer(ctx, wood, [ring], dest, t, vel * 0.57, 0.061, 0.001);
  const knock = filter(ctx, 'bandpass', resonant, 1.8, t);
  playLayer(ctx, noiseSource(ctx), [knock], dest, t, vel * 0.17, 0.023, 0.001);
}

function playPercussion(ctx, kit, dest, t, vel) {
  const [type, pitch, decay] = kit.perc;
  if (type === 'shaker') {
    const band = filter(ctx, 'bandpass', pitch, 0.85, t);
    playLayer(ctx, noiseSource(ctx), [band], dest, t, vel * 0.30, decay, 0.005, 0.06);
    return;
  }
  const tom = sweptOscillator(ctx, 'triangle', pitch * 1.44, pitch, 0.062, t);
  playLayer(ctx, tom, [], dest, t, vel * 0.35, decay, 0.002, 0.075);
  const skin = filter(ctx, 'bandpass', pitch * 5, 0.9, t);
  playLayer(ctx, noiseSource(ctx), [skin], dest, t, vel * 0.16, decay * 0.45);
}

const activeBass = new Set();
const latestBass = new WeakMap();
const openHats = new WeakMap();

function startChokeGroup(ctx, dest, t) {
  const output = ctx.createGain();
  output.connect(dest);
  return { output, dest, startsAt: t, layers: [], endsAt: 0, fade: null };
}

function trackChokeGroup(group, groups, primaryLayer) {
  group.endsAt = Math.max(...group.layers.map(layer => layer.endsAt));
  groups.set(group.dest, group);
  primaryLayer.source.onended = () => {
    if (groups.get(group.dest) === group) groups.delete(group.dest);
    activeBass.delete(group);
    group.output.disconnect();
  };
}

function choke(group, t) {
  if (!group || t >= group.endsAt) return;
  const gain = group.output.gain;
  const end = Math.min(t + CHOKE_TIME, group.endsAt);
  gain.cancelScheduledValues(t);
  if (t <= group.startsAt) {
    gain.setValueAtTime(0, t);
    group.endsAt = t;
  } else {
    let value = 1;
    if (group.fade && t > group.fade.start) {
      value = group.fade.value * (group.endsAt - t) / (group.endsAt - group.fade.start);
      gain.linearRampToValueAtTime(value, t);
    } else {
      gain.setValueAtTime(value, t);
    }
    group.fade = { start: t, value };
    group.endsAt = end;
    gain.linearRampToValueAtTime(0, end);
  }
  for (const layer of group.layers) {
    if (group.endsAt < layer.endsAt) layer.source.stop(group.endsAt);
  }
}

function playHat(ctx, kit, dest, t, vel, open, pitch = 1) {
  const [bright, decay] = kit.hats;
  choke(openHats.get(dest), t);
  const cut = bright * pitch * (open ? 0.80 : 1);
  const air = [
    filter(ctx, 'highpass', cut, 0.65, t),
    filter(ctx, 'lowpass', Math.min(13700, bright * 1.45 * pitch), 0.7, t)
  ];
  if (!open) {
    playLayer(ctx, noiseSource(ctx), air, dest, t, vel * 0.45, decay * 0.21, 0.0015);
    return;
  }
  const group = startChokeGroup(ctx, dest, t);
  const tail = playLayer(ctx, noiseSource(ctx), air, group.output, t, vel * 0.35, decay, 0.003, 0.065);
  group.layers.push(tail);
  trackChokeGroup(group, openHats, tail);
}

function playBass(ctx, kit, dest, t, vel, log, glide) {
  choke(latestBass.get(dest), t);
  const group = startChokeGroup(ctx, dest, t);
  const root = getActiveHarmonicRootMidi();
  const midi = log ? foldIntoOctave(root, 36) : keyboard808Midi ?? foldIntoOctave(root, 25);
  const hz = midiToFreq(midi);
  const osc = sweptOscillator(ctx, 'sine', hz * (log ? 2.6 : 2.3), hz, log ? 0.038 : 0.028, t);
  if (!log) {
    group.baseMidi = midi;
    group.detune = osc.detune;
  }
  const decay = kit.bass[log ? 1 : 0];
  if (glide) {
    osc.frequency.setValueAtTime(hz, t + 0.055);
    osc.frequency.exponentialRampToValueAtTime(hz * 2, t + Math.min(0.20, decay * 0.62));
  }
  const shaping = [
    saturator(ctx, log ? LOG_CURVE : SUB_CURVE),
    filter(ctx, 'peaking', log ? hz * 2 : 155, 0.8, t, log ? 3.2 : 4.2)
  ];
  const body = playLayer(ctx, osc, shaping, group.output, t, vel * (log ? 0.89 : 1.18), decay, 0.003, 0.17);
  group.layers.push(body);
  if (log) {
    const hit = sweptOscillator(ctx, 'triangle', 820, 45, 0.015, t);
    const knock = [saturator(ctx, LOG_CURVE), filter(ctx, 'peaking', 1400, 0.9, t, 3)];
    group.layers.push(playLayer(ctx, hit, knock, group.output, t, vel * 0.40, 0.036, 0.0015));
  }
  activeBass.add(group);
  trackChokeGroup(group, latestBass, body);
}

export function stopActiveBassDrums(dest = null) {
  if (activeBass.size === 0) return;
  const now = ensureAudioUnlocked().currentTime;
  for (const group of activeBass) {
    if (!dest || group.dest === dest) choke(group, now);
  }
}

export function fadeDrumOutput(output) {
  const now = ensureAudioUnlocked().currentTime;
  output.gain.setValueAtTime(1, now);
  output.gain.linearRampToValueAtTime(0, now + CHOKE_TIME);
  setTimeout(() => output.disconnect(), CHOKE_TIME * 1000 + 20);
}

const VOICES = {
  K: playKick,
  8: (ctx, kit, dest, t, vel, mark) => playBass(ctx, kit, dest, t, vel, false, mark === 'G'),
  L: (ctx, kit, dest, t, vel) => playBass(ctx, kit, dest, t, vel, true, false),
  S: playSnare,
  C: playClap,
  H: (ctx, kit, dest, t, vel) => playHat(ctx, kit, dest, t, vel, false),
  O: (ctx, kit, dest, t, vel) => playHat(ctx, kit, dest, t, vel, true),
  R: playRim,
  P: playPercussion
};

export function triggerDrumVoice(voiceType, when = null, velocity = 1.0, customDest = null) {
  if (!Object.hasOwn(VOICES, voiceType)) return;
  const ctx = ensureAudioUnlocked();
  const t = Number.isFinite(when) ? Math.max(ctx.currentTime, when) : ctx.currentTime;
  const vel = Number.isFinite(velocity) ? Math.max(0.15, Math.min(1.3, velocity)) : 1;
  VOICES[voiceType](ctx, KITS[getActiveDrumPattern().kit], customDest ?? getDrumDestination(), t, vel);
}

const ROLLS = {
  R: [{ offset: 0, vel: 0.87, pitch: 1 }, { offset: 0.5, vel: 0.55, pitch: 0.975 }],
  T: [
    { offset: 0, vel: 0.87, pitch: 1 },
    { offset: 1 / 3, vel: 0.64, pitch: 0.96 },
    { offset: 2 / 3, vel: 0.42, pitch: 0.92 }
  ]
};
const SWUNG_VOICES = new Set(['H', 'O', 'P', 'R']);
const VOICE_ORDER = ['K', '8', 'L', 'S', 'C', 'H', 'O', 'R', 'P'];

const FILLS = [
  {},
  { 14: { R: 'x' }, 15: { H: 'R' } },
  { 12: { S: 'X', C: '.' }, 13: { P: 'X' }, 14: { S: 'x', H: 'R' }, 15: { K: 'x', R: 'X', H: 'T' } },
  {
    10: { P: 'X', H: 'R' }, 11: { S: 'x', H: 'T' }, 12: { S: 'X', C: '.', P: 'x' },
    13: { S: 'x', R: 'X', H: 'R' }, 14: null,
    15: { K: 'X', S: 'X', C: '.', H: '.', O: 'X', 8: '.', L: '.' }
  }
];

function getStepDuration() {
  return 15 / (getState().bpm || 92);
}

export function triggerDrumPatternStep(pattern, step16, stepTime = null, destOverride = null, absStepIndex = null) {
  if (!pattern?.tracks || !Number.isInteger(step16)) return;
  const ctx = ensureAudioUnlocked();
  const dest = destOverride ?? getDrumDestination();
  const step = ((step16 % 16) + 16) % 16;
  const inTransport = absStepIndex !== null;
  const fill = inTransport && Math.floor(absStepIndex / 16) % 4 === 3
    ? FILLS[getState().fillLevel]?.[step]
    : undefined;
  const t = Number.isFinite(stepTime) ? Math.max(ctx.currentTime, stepTime) : ctx.currentTime;
  if (fill === null) {
    choke(latestBass.get(dest), t);
    choke(openHats.get(dest), t);
    return;
  }

  const kit = KITS[pattern.kit] ?? KITS.trap;
  const stepDur = getStepDuration();
  const swingDelay = getDrumSwingDelay(step, stepDur, pattern.swing);
  let rollTail = null;
  for (const voice of VOICE_ORDER) {
    const mark = fill?.[voice] ?? pattern.tracks[voice]?.[step];
    if (!mark || mark === '.') continue;
    const when = t + (SWUNG_VOICES.has(voice) || mark === 'x' ? swingDelay : 0);
    if (voice === 'H' && Object.hasOwn(ROLLS, mark)) {
      const [first, ...tail] = ROLLS[mark];
      playHat(ctx, kit, dest, when, first.vel, false, first.pitch);
      rollTail = { when, tail };
    } else if (mark === 'X' || mark === 'x' || (voice === '8' && mark === 'G')) {
      VOICES[voice](ctx, kit, dest, when, mark === 'x' ? 0.58 : 1, mark);
      if (voice === 'K' && mark === 'X' && inTransport) triggerSynthSidechain(t, 1);
    }
  }
  // El primer charles cierra la cola anterior y los repiques cierran un abierto simultáneo.
  if (rollTail) {
    for (const hit of rollTail.tail) {
      playHat(ctx, kit, dest, rollTail.when + hit.offset * stepDur, hit.vel, false, hit.pitch);
    }
  }
}

let preview = null;

export function stopDrumPreview() {
  if (!preview) return;
  const { output, timer, id, onStatusChange } = preview;
  preview = null;
  clearTimeout(timer);
  stopActiveBassDrums(output);
  fadeDrumOutput(output);
  onStatusChange?.(id, false);
}

export function playDrumPreviewOnce(patternId, onStatusChange) {
  stopDrumPreview();
  const ctx = ensureAudioUnlocked();
  const pattern = getDrumPatternById(patternId);
  const stepDur = getStepDuration();
  const output = ctx.createGain();
  output.connect(getDrumDestination());

  const start = ctx.currentTime + 0.015;
  for (let step = 0; step < 16; step++) {
    triggerDrumPatternStep(pattern, step, start + step * stepDur, output);
  }
  // El final de la escucha sigue al reloj de audio, incluso si se suspende la pestaña.
  const end = start + stepDur * 16;
  const finish = () => {
    if (preview?.output !== output) return;
    const remaining = end - ctx.currentTime;
    if (remaining > 0.002) preview.timer = setTimeout(finish, remaining * 1000);
    else stopDrumPreview();
  };
  preview = { output, timer: setTimeout(finish, (end - ctx.currentTime) * 1000), id: patternId, onStatusChange };
  onStatusChange?.(patternId, true);
  return true;
}
