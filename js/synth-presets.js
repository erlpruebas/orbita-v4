/** Banco de 50 presets Web Audio, síntesis 2026, humanización y preescucha. */

import { ensureAudioUnlocked, getAudioContext, getSynthDestination, safeParam } from './audio-core.js';
import { getState, subscribe } from './state.js';
import { midiToFreq, getDiatonicDegrees } from './theory.js';

// Ganancias calibradas con notas y tríadas en los registros de octava 0 y +1.
export const SYNTH_PRESETS = [
  // Banco principal 2026
  {
    id: 0, name: 'Dark Trap Bell', category: 'Trap · Campana FM', engine: 'darkBell',
    attack: 0.006, decay: 0.74, sustain: 0.21, release: 0.62,
    cutoff: 1850, q: 0.85, fmRatio: 2, gain: 0.33, attackAir: [9500, 0.20, 0.036]
  },
  {
    id: 1, name: 'Tape Rhodes', category: 'Soul · Piano eléctrico de cinta', engine: 'tapeRhodes',
    attack: 0.006, decay: 0.9, sustain: 0.30, release: 0.38,
    cutoff: 3950, q: 0.7, fmRatio: 7, gain: 0.287, ecoGain: 0.313, attackAir: [8500, 0.19, 0.035]
  },
  {
    id: 2, name: 'Pluggnb Cloud', category: 'Pluggnb · Tecla atmosférica', engine: 'pluggCloud',
    attack: 0.034, decay: 0.69, sustain: 0.64, release: 0.52,
    cutoff: 2350, q: 0.9, gain: 0.225, ecoGain: 0.235, attackAir: [10000, 0.28, 0.071]
  },
  {
    id: 3, name: 'Indie Chorus Guitar', category: 'Indie · Guitarra limpia', engine: 'indieChorusGuitar',
    attack: 0.005, decay: 0.57, sustain: 0.22, release: 0.39,
    cutoff: 2900, q: 0.85, gain: 0.31, ecoGain: 0.33, attackAir: [8100, 0.21, 0.027]
  },
  {
    id: 4, name: 'Afro Nylon Pluck', category: 'Afro · Nylon y madera', engine: 'afroPluck',
    attack: 0.004, decay: 0.37, sustain: 0.15, release: 0.34,
    cutoff: 1750, q: 0.95, gain: 0.368, attackAir: [8600, 0.21, 0.027]
  },
  {
    id: 5, name: 'Velvet Sub-Keys', category: 'UKG / House · Teclas analógicas', engine: 'velvetKeys',
    attack: 0.013, decay: 0.42, sustain: 0.59, release: 0.39,
    cutoff: 1300, q: 3.3, gain: 0.315, ecoGain: 0.345
  },
  {
    id: 6, name: 'Vocal Chop Lead', category: 'Pop · Lead formántico', engine: 'vocalChop',
    attack: 0.008, decay: 0.29, sustain: 0.63, release: 0.36,
    cutoff: 6400, q: 0.8, gain: 0.368
  },
  {
    id: 7, name: 'Lo-Fi Felt Piano', category: 'Lo-fi · Piano de fieltro', engine: 'feltPiano',
    attack: 0.008, decay: 0.81, sustain: 0.18, release: 0.43,
    cutoff: 1100, q: 0.65, gain: 0.321, attackAir: [7800, 0.18, 0.035]
  },
  {
    id: 8, name: 'Bruma Neon v3', category: 'ÓRBITA · Pad y cristal FM', engine: 'brumaNeon',
    attack: 0.027, decay: 0.83, sustain: 0.62, release: 0.56,
    cutoff: 3300, q: 0.9, gain: 0.284, ecoGain: 0.306, attackAir: [9800, 0.28, 0.068]
  },

  // Clásicos y boutique
  {
    id: 9, name: 'CS-80 Vangelis', category: 'Analógico · Blade Runner',
    engine: 'analogPoly', osc1: 'sawtooth', osc2: 'triangle', subGain: 0.2,
    attack: 0.06, decay: 0.8, sustain: 0.78, release: 0.5,
    cutoff: 1800, envMod: 3200, q: 1.5, detune: 16, gain: 0.224
  },
  {
    id: 10, name: 'Kalimba Cristal', category: 'Percusión Melódica · África',
    engine: 'malletWood', attack: 0.003, decay: 0.48, sustain: 0.03, release: 0.25,
    cutoff: 5600, q: 1.4, harmonicRatio: 6.2, harmonicAmt: 0.55, gain: 0.276
  },
  {
    id: 11, name: 'Vibráfono Jazz', category: 'Percusión Melódica · Metal',
    engine: 'malletWood', attack: 0.005, decay: 1.25, sustain: 0.12, release: 0.45,
    cutoff: 6200, q: 1.0, harmonicRatio: 3.0, harmonicAmt: 0.38, gain: 0.181
  },
  {
    id: 12, name: 'Mellotron Flauta', category: 'Cinta Vintage · Strawberry',
    engine: 'reedWind', osc1: 'triangle', breathAmt: 0.12, vibratoHz: 5.2, vibratoDepth: 4,
    attack: 0.055, decay: 0.4, sustain: 0.82, release: 0.25,
    cutoff: 2400, q: 1.1, gain: 0.176
  },
  {
    id: 13, name: 'Mellotron Cuerdas', category: 'Cinta Vintage · Orquesta Lo-Fi',
    engine: 'stringEnsemble', attack: 0.08, decay: 0.6, sustain: 0.85, release: 0.42,
    cutoff: 2300, q: 1.2, detune: 18, gain: 0.263
  },
  {
    id: 14, name: 'Cello Solista', category: 'Cuerda Frotada · Expresivo',
    engine: 'stringEnsemble', attack: 0.065, decay: 0.5, sustain: 0.82, release: 0.36,
    cutoff: 1650, q: 1.9, detune: 7, gain: 0.271
  },
  {
    id: 15, name: 'Arpa Celta', category: 'Cuerda Pulsada · Acústica',
    engine: 'pluckString', osc1: 'triangle', osc2: 'sine',
    attack: 0.004, decay: 0.85, sustain: 0.06, release: 0.42,
    cutoff: 1600, envMod: 4200, q: 1.2, detune: 5, gain: 0.267
  },
  {
    id: 16, name: 'Bruma Clásica', category: 'Original v01 · Pad + Campana FM',
    engine: 'brumaFlagship', attack: 0.025, decay: 0.9, sustain: 0.62, release: 0.45,
    cutoff: 2600, q: 1.3, fmRatio: 2, fmIndex: 1.35, detune: 8, gain: 0.203, ecoGain: 0.239
  },
  {
    id: 17, name: 'Juno', category: 'Original v01 · Polysynth Analógico 80s',
    engine: 'analogPoly', osc1: 'sawtooth', osc2: 'square', subGain: 0.25,
    attack: 0.015, decay: 0.45, sustain: 0.65, release: 0.32,
    cutoff: 2400, envMod: 2200, q: 1.8, detune: 11, gain: 0.195
  },
  {
    id: 18, name: 'Bajo Moog Sub', category: 'Bajo Analógico · Gordo',
    engine: 'analogPoly', osc1: 'sawtooth', osc2: 'square', subGain: 0.65,
    attack: 0.005, decay: 0.32, sustain: 0.35, release: 0.16,
    cutoff: 650, envMod: 2100, q: 2.8, detune: 6, gain: 0.235, ecoGain: 0.301
  },
  {
    id: 19, name: 'Bajo Fretless', category: 'Bajo · Jaco Smooth',
    engine: 'pluckString', osc1: 'sawtooth', osc2: 'triangle',
    attack: 0.014, decay: 0.5, sustain: 0.3, release: 0.20,
    cutoff: 750, envMod: 1800, q: 3.1, detune: 4, gain: 0.286
  },
  {
    id: 20, name: 'DX7 E-Piano 1', category: 'FM Clásico · 80s Hit',
    engine: 'electricPiano', attack: 0.004, decay: 1.3, sustain: 0.22, release: 0.36,
    cutoff: 7500, q: 0.9, fmRatio: 14.0, fmIndex: 1.45, detune: 7, gain: 0.171, ecoGain: 0.185
  },
  {
    id: 21, name: 'Campana Tubular', category: 'FM Metálico · Catedral',
    engine: 'malletWood', attack: 0.004, decay: 1.5, sustain: 0.08, release: 0.6,
    cutoff: 7800, q: 1.1, harmonicRatio: 2.76, harmonicAmt: 0.75, gain: 0.176
  },
  {
    id: 22, name: 'Marimba', category: 'Original v01 · Madera Percusiva',
    engine: 'malletWood', attack: 0.004, decay: 0.34, sustain: 0.10, release: 0.32,
    cutoff: 4200, q: 1.2, harmonicRatio: 4, harmonicAmt: 0.48, gain: 0.326
  },
  {
    id: 23, name: 'Acordeón París', category: 'Lengüeta Libre · Musette',
    engine: 'stringEnsemble', attack: 0.03, decay: 0.3, sustain: 0.88, release: 0.18,
    cutoff: 3200, q: 1.7, detune: 22, gain: 0.255
  },
  {
    id: 24, name: 'Armónica Blues', category: 'Lengüeta · Expresiva',
    engine: 'reedWind', osc1: 'sawtooth', breathAmt: 0.06, vibratoHz: 5.8, vibratoDepth: 7,
    attack: 0.035, decay: 0.3, sustain: 0.85, release: 0.20,
    cutoff: 2700, q: 2.4, gain: 0.194
  },
  {
    id: 25, name: 'Clarinete Madera', category: 'Viento Madera · Armónicos Impares',
    engine: 'reedWind', osc1: 'square', breathAmt: 0.08, vibratoHz: 4.5, vibratoDepth: 3,
    attack: 0.04, decay: 0.35, sustain: 0.82, release: 0.20,
    cutoff: 1950, q: 1.5, gain: 0.118
  },
  {
    id: 26, name: 'Órgano', category: 'Original v01 · Drawbars Cálido',
    engine: 'drawbarOrgan', drawbars: [0.5, 1, 0.72, 0.35, 0.22, 0.12], clickAmt: 0.18,
    attack: 0.01, decay: 0.15, sustain: 0.88, release: 0.32,
    cutoff: 4800, q: 0.8, gain: 0.195
  },
  {
    id: 27, name: 'Trompeta Mute', category: 'Viento Metal · Miles',
    engine: 'analogPoly', osc1: 'sawtooth', osc2: 'sawtooth', subGain: 0.0,
    attack: 0.025, decay: 0.35, sustain: 0.7, release: 0.18,
    cutoff: 900, envMod: 4200, q: 3.6, detune: 5, gain: 0.256
  },
  {
    id: 28, name: 'Pluck', category: 'Original v01 · Cuerda Pulsada Limpia',
    engine: 'pluckString', osc1: 'sawtooth', osc2: 'triangle',
    attack: 0.004, decay: 0.38, sustain: 0.12, release: 0.32,
    cutoff: 950, envMod: 4600, q: 2.1, detune: 6, gain: 0.398
  },
  {
    id: 29, name: 'Coro Sintético', category: 'Vocal Pad · Formante',
    engine: 'stringEnsemble', attack: 0.09, decay: 0.7, sustain: 0.86, release: 0.45,
    cutoff: 1550, q: 3.2, detune: 15, gain: 0.249
  },
  {
    id: 30, name: 'Solina String Ensemble', category: 'Vintage 70s · Disco Strings',
    engine: 'stringEnsemble', attack: 0.07, decay: 0.5, sustain: 0.88, release: 0.42,
    cutoff: 3600, q: 1.1, detune: 20, gain: 0.268
  },
  {
    id: 31, name: 'Oberheim OB-Xa', category: 'Analógico · Jump Polysynth',
    engine: 'analogPoly', osc1: 'sawtooth', osc2: 'square', subGain: 0.18,
    attack: 0.012, decay: 0.42, sustain: 0.68, release: 0.28,
    cutoff: 1700, envMod: 3900, q: 2.4, detune: 15, gain: 0.194
  },
  {
    id: 32, name: 'ARP Odyssey Lead', category: 'Analógico · Duofónico',
    engine: 'analogPoly', osc1: 'square', osc2: 'sawtooth', subGain: 0.3,
    attack: 0.006, decay: 0.35, sustain: 0.6, release: 0.20,
    cutoff: 1500, envMod: 4500, q: 3.0, detune: 9, gain: 0.189
  },
  {
    id: 33, name: 'Minimoog Quinta', category: 'Analógico · Intervalo +7st',
    engine: 'malletWood', attack: 0.008, decay: 0.55, sustain: 0.5, release: 0.24,
    cutoff: 2800, q: 2.1, harmonicRatio: 1.498, harmonicAmt: 0.65, gain: 0.138
  },
  {
    id: 34, name: 'Supersaw Trance', category: 'Analógico · Himno Masivo',
    engine: 'stringEnsemble', attack: 0.015, decay: 0.5, sustain: 0.78, release: 0.34,
    cutoff: 5200, q: 1.4, detune: 26, gain: 0.263
  },
  {
    id: 35, name: 'Chiptune NES 8-Bit', category: 'Arcade · Pulso Cuadrado',
    engine: 'pluckString', osc1: 'square', osc2: 'square',
    attack: 0.003, decay: 0.25, sustain: 0.25, release: 0.10,
    cutoff: 6500, envMod: 2000, q: 0.9, detune: 2, gain: 0.224
  },
  {
    id: 36, name: 'Wurlitzer 200A', category: 'Teclado Vintage · Lengüeta',
    engine: 'electricPiano', attack: 0.005, decay: 0.9, sustain: 0.32, release: 0.32,
    cutoff: 3100, q: 1.6, fmRatio: 3, fmIndex: 1.6, detune: 3, gain: 0.157, ecoGain: 0.187
  },
  {
    id: 37, name: 'Koto Japonés', category: 'Étnico · Cuerda Oriental',
    engine: 'pluckString', osc1: 'sawtooth', osc2: 'triangle',
    attack: 0.003, decay: 0.36, sustain: 0.03, release: 0.20,
    cutoff: 2100, envMod: 5800, q: 2.6, detune: 4, gain: 0.405
  },
  {
    id: 38, name: 'Clavinet Funk D6', category: 'Teclado Vintage · Funk',
    engine: 'pluckString', osc1: 'sawtooth', osc2: 'square',
    attack: 0.003, decay: 0.26, sustain: 0.15, release: 0.32,
    cutoff: 1400, envMod: 5400, q: 3.2, detune: 4, gain: 0.339
  },
  {
    id: 39, name: 'Steel Drum Caribe', category: 'Percusión Melódica · Trinidad',
    engine: 'malletWood', attack: 0.004, decay: 0.42, sustain: 0.04, release: 0.22,
    cutoff: 5400, q: 2.2, harmonicRatio: 2.0, harmonicAmt: 0.72, gain: 0.294
  },
  {
    id: 40, name: 'Prophet Brass', category: 'Analógico · Metales Synth',
    engine: 'analogPoly', osc1: 'sawtooth', osc2: 'sawtooth', subGain: 0.12,
    attack: 0.045, decay: 0.5, sustain: 0.72, release: 0.32,
    cutoff: 1200, envMod: 3800, q: 2.2, detune: 14, gain: 0.251
  },
  {
    id: 41, name: 'Reese Bass', category: 'Club · Bajo de sierras desafinadas',
    engine: 'analogPoly', osc1: 'sawtooth', osc2: 'sawtooth', subGain: 0.35, subWave: 'sine',
    attack: 0.013, decay: 0.45, sustain: 0.65, release: 0.34,
    cutoff: 880, envMod: 1350, q: 2.4, detune: 23, gain: 0.249
  },
  {
    id: 42, name: 'Farfisa Compact', category: 'Órgano Combo · 60s Garage',
    engine: 'drawbarOrgan', drawbars: [0.2, 1.0, 0.9, 0.65, 0.55, 0.4],
    attack: 0.006, decay: 0.1, sustain: 0.9, release: 0.10,
    cutoff: 5800, q: 1.4, clickAmt: 0.25, gain: 0.226
  },
  {
    id: 43, name: 'Órgano de Catedral', category: 'Órgano de Tubos · Litúrgico',
    engine: 'drawbarOrgan', drawbars: [0.85, 1.0, 0.8, 0.5, 0.4, 0.35],
    attack: 0.045, decay: 0.3, sustain: 0.92, release: 0.34,
    cutoff: 4200, q: 0.9, clickAmt: 0.05, gain: 0.189
  },
  {
    id: 44, name: 'Pad Boreal', category: 'Atmosférico · Aurora',
    engine: 'brumaFlagship', attack: 0.075, decay: 1.2, sustain: 0.75, release: 0.55,
    cutoff: 2100, q: 1.5, fmRatio: 3.0, fmIndex: 0.85, detune: 14, gain: 0.199, ecoGain: 0.233
  },
  {
    id: 45, name: 'Pad Polvo Estelar', category: 'Atmosférico · Quinta Cristalina',
    engine: 'brumaFlagship', attack: 0.06, decay: 1.1, sustain: 0.72, release: 0.50,
    cutoff: 3200, q: 1.2, fmRatio: 1.5, fmIndex: 1.1, detune: 16, gain: 0.2, ecoGain: 0.237
  },
  {
    id: 46, name: 'Synth Bass 303', category: 'Ácido · Resonante TB',
    engine: 'pluckString', osc1: 'sawtooth', osc2: 'square',
    attack: 0.004, decay: 0.28, sustain: 0.16, release: 0.14,
    cutoff: 420, envMod: 4800, q: 6.5, detune: 2, gain: 0.316
  },
  {
    id: 47, name: 'Slap Bass FM', category: 'Bajo Funk · Percusivo',
    engine: 'electricPiano', attack: 0.004, decay: 0.38, sustain: 0.16, release: 0.16,
    cutoff: 3600, q: 2.1, fmRatio: 3.0, fmIndex: 2.2, detune: 3, gain: 0.252, ecoGain: 0.307
  },
  {
    id: 48, name: 'Theremin Órbita', category: 'Ondas Martenot · Sci-Fi',
    engine: 'reedWind', osc1: 'sine', breathAmt: 0.02, vibratoHz: 6.0, vibratoDepth: 8,
    attack: 0.05, decay: 0.4, sustain: 0.9, release: 0.30,
    cutoff: 3800, q: 1.2, gain: 0.138
  },
  {
    id: 49, name: 'Synthwave Pad', category: 'Synthwave · Polysynth estéreo',
    engine: 'analogPoly', osc1: 'sawtooth', osc2: 'triangle', subGain: 0.14, chorus: true,
    attack: 0.052, decay: 0.8, sustain: 0.76, release: 0.54,
    cutoff: 2800, envMod: 1600, q: 1.25, detune: 16, gain: 0.226
  }
];

export function getPresetById(presetId) {
  const idx = Math.max(0, Math.min(SYNTH_PRESETS.length - 1, Math.trunc(Number(presetId) || 0)));
  return SYNTH_PRESETS[idx];
}

export function getActivePreset() {
  const st = getState();
  const slot = Math.max(0, Math.min(st.selectedSounds.length - 1, st.activeSoundSlot || 0));
  const presetId = st.selectedSounds[slot] ?? 0;
  return getPresetById(presetId);
}

const VOICE_LIMITS = { eco: 12, normal: 22, studio: 32 };
const STEAL_FADE_SEC = 0.018;
const SILENCE = 0.00001;
const voicesInFlight = new Set();

const DRIVE_CURVES = {
  warm: makeDriveCurve(1.55, 0.06),
  tape: makeDriveCurve(1.38, 0.22)
};
const transientNoise = new WeakMap();
const organWaves = new WeakMap();
const DEFAULT_DRAWBARS = [0.5, 1, 0.72, 0.35, 0.22, 0.12];

function makeDriveCurve(drive, bias) {
  const zero = Math.tanh(bias);
  return Float32Array.from({ length: 2049 }, (_, i) =>
    (Math.tanh(drive * (i / 1024 - 1) + bias) - zero) / (drive * (1 - zero ** 2))
  );
}

function getNoiseBuffer(ctx) {
  let buffer = transientNoise.get(ctx);
  if (!buffer) {
    buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.08), ctx.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = 2 * Math.random() - 1;
    transientNoise.set(ctx, buffer);
  }
  return buffer;
}

function getOrganWave(ctx, drawbars) {
  let waves = organWaves.get(ctx);
  if (!waves) organWaves.set(ctx, waves = new WeakMap());
  let wave = waves.get(drawbars);
  if (!wave) {
    const harmonics = new Float32Array(13);
    [1, 2, 4, 6, 8, 12].forEach((harmonic, i) => { harmonics[harmonic] = drawbars[i]; });
    wave = ctx.createPeriodicWave(new Float32Array(harmonics.length), harmonics);
    waves.set(drawbars, wave);
  }
  return wave;
}

function createVoiceGraph(ctx, t, mode) {
  const nodes = [];
  const sources = [];
  const extraLayers = [];
  let shaper;

  function track(node) {
    nodes.push(node);
    return node;
  }

  function gain(value) {
    const node = track(ctx.createGain());
    node.gain.value = value;
    return node;
  }

  function filter(type, hz, q) {
    const node = track(ctx.createBiquadFilter());
    node.type = type;
    node.frequency.setValueAtTime(hz, t);
    node.Q.setValueAtTime(q, t);
    return node;
  }

  function addSource(node, duration = Infinity) {
    const source = { node: track(node), duration, endAt: t + duration, ended: false };
    sources.push(source);
    return source;
  }

  function stopSource(source, at) {
    if (source.ended || at >= source.endAt) return;
    source.endAt = at;
    source.node.stop(at);
  }

  function addExtraLayer(source, param, levelAt, onFade) {
    extraLayers.push(when => {
      if (source.ended || source.endAt <= when) return;
      if (when >= t) {
        param.cancelScheduledValues(when);
        param.setValueAtTime(levelAt(when), when);
        param.linearRampToValueAtTime(0, when + STEAL_FADE_SEC);
        onFade?.(when);
      }
      stopSource(source, when >= t ? when + STEAL_FADE_SEC : when);
    });
  }

  function oscillator(hz, type, cents = 0) {
    const source = addSource(ctx.createOscillator());
    source.node.type = type;
    source.node.frequency.setValueAtTime(safeParam(hz, 0.01, 20000), t);
    if (cents !== 0) source.node.detune.setValueAtTime(cents, t);
    return source;
  }

  function layer(output, hz, type, { amp = 1, cents = 0, decay = 0, tail = 0.003, extra = false } = {}) {
    const source = oscillator(hz, type, cents);
    if (amp === 1 && !decay && !extra) {
      source.node.connect(output);
      return source.node;
    }
    const mix = gain(amp);
    source.node.connect(mix);
    mix.connect(output);
    source.onEnd = () => mix.disconnect();
    if (decay) {
      mix.gain.setValueAtTime(amp, t);
      mix.gain.exponentialRampToValueAtTime(tail, t + decay);
    }
    if (extra) {
      addExtraLayer(source, mix.gain, when => decay
        ? amp * (tail / amp) ** Math.min(1, (when - t) / decay)
        : amp);
    }
    return source.node;
  }

  function noiseBurst(output, hz, q, amp, duration) {
    const source = addSource(ctx.createBufferSource(), duration);
    source.node.buffer = getNoiseBuffer(ctx);
    const band = filter('bandpass', hz, q);
    const env = gain(0);
    env.gain.setValueAtTime(SILENCE, t);
    env.gain.linearRampToValueAtTime(amp, t + 0.002);
    env.gain.exponentialRampToValueAtTime(SILENCE, t + duration);
    source.node.connect(band);
    band.connect(env);
    env.connect(output);
    source.onEnd = () => {
      band.disconnect();
      env.disconnect();
    };
  }

  function lfo(hz, depth, params, { type = 'sine', onFade, onEnd } = {}) {
    const source = oscillator(hz, type);
    const mod = gain(depth);
    source.node.connect(mod);
    for (const param of params) mod.connect(param);
    source.onEnd = () => {
      mod.disconnect();
      onEnd?.();
    };
    addExtraLayer(source, mod.gain, () => depth, onFade);
  }

  function drive(input, type) {
    shaper = track(ctx.createWaveShaper());
    shaper.curve = DRIVE_CURVES[type];
    shaper.oversample = mode === 'studio' ? '2x' : 'none';
    input.connect(shaper);
    return shaper;
  }

  function chorus(input, output, mixAmount, rate = 1.3) {
    input.connect(output);
    if (mode === 'eco') return;

    const delay = track(ctx.createDelay(0.04));
    delay.delayTime.value = 0.015;
    const wet = gain(mixAmount);
    input.connect(delay);
    delay.connect(wet);
    let wetOutput = wet;
    if (mode === 'studio') {
      const stereo = track(ctx.createStereoPanner());
      stereo.pan.value = 0.62;
      wet.connect(stereo);
      wetOutput = stereo;
    }
    wetOutput.connect(output);
    lfo(rate, 0.003, [delay.delayTime], {
      onFade(when) {
        wet.gain.setValueAtTime(mixAmount, when);
        wet.gain.linearRampToValueAtTime(0, when + STEAL_FADE_SEC);
      },
      onEnd() {
        input.disconnect(delay);
        delay.disconnect();
        wet.disconnect();
        wetOutput.disconnect();
      }
    });
  }

  return {
    filter, gain, layer, noiseBurst, lfo, drive, chorus,
    setPerformanceMode(nextMode, now) {
      if (shaper) shaper.oversample = nextMode === 'studio' ? '2x' : 'none';
      if (nextMode === 'eco') {
        for (const fade of extraLayers) fade(now);
        extraLayers.length = 0;
      }
    },
    start(onEnd) {
      let pending = sources.length;
      for (const source of sources) {
        source.node.onended = () => {
          source.ended = true;
          source.node.onended = null;
          source.node.disconnect();
          source.onEnd?.();
          if (--pending === 0) {
            for (const node of nodes) node.disconnect();
            onEnd();
          }
        };
        if (source.duration === Infinity) source.node.start(t);
        else source.node.start(t, 0, source.duration);
      }
    },
    stop(at) {
      for (const source of sources) stopSource(source, at);
    }
  };
}

function sweepCutoff(filter, t, initial, points) {
  filter.frequency.cancelScheduledValues(t);
  filter.frequency.setValueAtTime(initial, t);
  for (const [offset, hz] of points) filter.frequency.exponentialRampToValueAtTime(hz, t + offset);
}

function buildVoice(graph, tone, output, preset, freq, t, mode) {
  const { layer, filter, noiseBurst, lfo, drive, chorus } = graph;
  const eco = mode === 'eco';
  const studio = mode === 'studio';
  const detune = preset.detune ?? 7;
  let signal = tone;
  let chorusMix = 0;

  function fm(carrier, ratio, index, decay, extra = false) {
    const depth = safeParam(freq * index, 1, 9000);
    layer(carrier.frequency, freq * ratio, 'sine', { amp: depth, decay, tail: depth * 0.02, extra });
  }

  switch (preset.engine) {
    case 'darkBell': {
      const carrier = layer(tone, freq, 'sine', { amp: 0.92, cents: -2 });
      fm(carrier, preset.fmRatio, 2.4, 0.32);
      if (!eco) layer(tone, freq * 3.01, 'sine', { amp: 0.32, cents: 3, decay: 0.43, extra: true });
      sweepCutoff(tone, t, 6800, [[0.29, preset.cutoff]]);
      signal = drive(tone, 'warm');
      break;
    }
    case 'tapeRhodes': {
      const carrier = layer(tone, freq, 'triangle', { amp: 0.84 });
      fm(carrier, preset.fmRatio, 1.9, 0.09);
      if (!eco) {
        const body = layer(tone, freq, 'sine', { amp: 0.24, cents: 3, extra: true });
        lfo(4.6, 2.7, [carrier.detune, body.detune]);
        if (studio) lfo(0.74, 2.1, [carrier.detune, body.detune]);
      }
      signal = drive(tone, 'tape');
      break;
    }
    case 'pluggCloud':
      layer(tone, freq, 'triangle', { amp: 0.78, cents: -6 });
      layer(tone, freq * 2, 'sine', { amp: 0.18, decay: 0.65, tail: 0.08 });
      if (!eco) layer(tone, freq, 'sawtooth', { amp: 0.28, cents: 10, extra: true });
      sweepCutoff(tone, t, 1250, [[0.13, 4850], [0.71, preset.cutoff]]);
      if (studio) chorusMix = 0.20;
      break;
    case 'indieChorusGuitar':
      layer(tone, freq, 'triangle', { amp: 0.72, cents: -3 });
      layer(tone, freq, 'triangle', { amp: 0.36, cents: 6 });
      noiseBurst(tone, 2650, 1.8, 0.32, 0.027);
      sweepCutoff(tone, t, 6300, [[0.12, preset.cutoff]]);
      chorusMix = studio ? 0.35 : 0.28;
      break;
    case 'afroPluck': {
      const body = filter('highpass', 105, 0.72);
      layer(body, freq, 'triangle', { amp: 0.90 });
      layer(body, freq * 3.96, 'sine', { amp: 0.42, decay: 0.075 });
      noiseBurst(body, 1390, 2.8, 0.30, 0.018);
      body.connect(tone);
      sweepCutoff(tone, t, 5100, [[0.12, preset.cutoff]]);
      break;
    }
    case 'velvetKeys':
      layer(tone, freq, 'sawtooth', { amp: 0.82, cents: -8 });
      layer(tone, freq * 0.5, 'sine', { amp: 0.33 });
      if (!eco) layer(tone, freq, 'sawtooth', { amp: 0.49, cents: 9, extra: true });
      sweepCutoff(tone, t, 650, [[0.042, 2800], [0.31, preset.cutoff]]);
      signal = drive(tone, 'warm');
      break;
    case 'vocalChop': {
      const throat = graph.gain(1);
      const source = layer(throat, freq, 'sawtooth', { cents: -32 });
      const body = layer(tone, freq, 'triangle', { amp: 0.21, cents: -32 });
      for (const osc of [source, body]) osc.detune.linearRampToValueAtTime(0, t + 0.036);
      for (const [hz, amp] of [[700, 1.65], [1650, 1.25]]) {
        const formant = filter('bandpass', hz, 4);
        const mix = graph.gain(amp);
        throat.connect(formant);
        formant.connect(mix);
        mix.connect(tone);
      }
      noiseBurst(tone, 4830, 0.85, 0.12, 0.064);
      break;
    }
    case 'feltPiano': {
      const body = layer(tone, freq, 'triangle', { amp: 0.91 });
      const octave = layer(tone, 2 * freq, 'sine', { amp: 0.24, cents: 2, decay: 0.33, tail: 0.04 });
      noiseBurst(tone, 1250, 1.5, 0.17, 0.023);
      sweepCutoff(tone, t, 2200, [[0.26, preset.cutoff]]);
      signal = drive(tone, 'tape');
      if (studio) lfo(0.92, 2.2, [body.detune, octave.detune]);
      break;
    }
    case 'brumaNeon': {
      const clean = filter('highpass', 96, 0.7);
      const pad = layer(clean, freq, 'triangle', { amp: 0.78, cents: -4 });
      if (!eco) layer(clean, freq, 'sawtooth', { amp: 0.32, cents: 9, extra: true });
      const glass = layer(clean, freq * 2, 'sine', { amp: 0.32, decay: 0.59, tail: 0.075 });
      if (!eco) fm(glass, 2.008, 0.88, 0.31, true);
      clean.connect(tone);
      sweepCutoff(tone, t, 4900, [[0.52, preset.cutoff]]);
      signal = drive(tone, 'warm');
      if (studio) {
        lfo(0.82, 2.6, [pad.detune]);
        chorusMix = 0.23;
      }
      break;
    }
    case 'brumaFlagship': {
      layer(tone, freq, 'triangle', { amp: 0.65, cents: detune });
      if (!eco) layer(tone, freq, 'sawtooth', { amp: 0.55, cents: -detune, extra: true });
      const bell = layer(tone, freq * 2, 'sine', { amp: 0.45, decay: 0.75, tail: 0.04 });
      if (!eco) fm(bell, 2 * (preset.fmRatio ?? 2), preset.fmIndex ?? 1.3, 0.65, true);
      break;
    }
    case 'electricPiano': {
      const carrier = layer(tone, freq, 'sine', { amp: 0.88 });
      fm(carrier, preset.fmRatio ?? 7, preset.fmIndex ?? 1.15, 0.28);
      if (!eco) layer(tone, freq, 'triangle', { amp: 0.32, cents: detune, extra: true });
      break;
    }
    case 'malletWood': {
      const ratio = preset.harmonicRatio ?? 4;
      layer(tone, freq, 'sine');
      layer(tone, freq * ratio, 'triangle', { amp: preset.harmonicAmt ?? 0.45, decay: ratio < 2 ? 0 : 0.09 });
      break;
    }
    case 'drawbarOrgan': {
      const organ = layer(tone, freq * 0.5, 'sine', { amp: 0.92 });
      organ.setPeriodicWave(getOrganWave(tone.context, preset.drawbars ?? DEFAULT_DRAWBARS));
      if (!eco) noiseBurst(tone, 2200, 1.2, preset.clickAmt ?? 0.16, 0.018);
      break;
    }
    case 'stringEnsemble':
      layer(tone, freq, 'sawtooth', { amp: 0.51, cents: -detune });
      layer(tone, freq, 'sawtooth', { amp: 0.49, cents: detune });
      if (!eco) layer(tone, freq, 'sawtooth', { amp: 0.30, extra: true });
      if (studio) chorusMix = 0.26;
      break;
    case 'reedWind': {
      const reed = layer(tone, freq, preset.osc1 ?? 'triangle');
      if (!eco) {
        lfo(preset.vibratoHz ?? 5, preset.vibratoDepth ?? 4, [reed.detune]);
        if (preset.breathAmt) noiseBurst(tone, 3100, 1, preset.breathAmt, 0.065);
      }
      break;
    }
    default: {
      const sub = preset.subGain ?? 0;
      const keepSubInEco = sub >= 0.5;
      layer(tone, freq, preset.osc1 ?? 'sawtooth', { amp: 0.63, cents: -detune });
      if (!eco || !keepSubInEco) {
        layer(tone, freq, preset.osc2 ?? 'triangle', { amp: 0.52, cents: detune, extra: keepSubInEco });
      }
      if (sub > 0 && (!eco || keepSubInEco)) {
        layer(tone, freq * 0.5, preset.subWave ?? 'square', { amp: sub * 0.53, extra: !keepSubInEco });
      }
      if (studio && preset.chorus) chorusMix = 0.25;
    }
  }

  if (chorusMix) chorus(signal, output, chorusMix);
  else signal.connect(output);
}

// Las notas programadas ocupan sitio desde su inicio, incluida su cola de release.
// Se comprueban también los inicios ya programados cuando llega una nota en directo.
function enforceVoiceLimit(mode, from, until = Infinity) {
  const limit = VOICE_LIMITS[mode];
  if (voicesInFlight.size <= limit) return;
  const voices = [...voicesInFlight].sort((a, b) => a.startsAt - b.startsAt);
  const boundaries = new Set([from]);
  for (const { startsAt } of voices) {
    if (startsAt > from && startsAt < until) boundaries.add(startsAt);
  }
  for (const when of boundaries) {
    const overlapping = voices.filter(voice => voice.startsAt <= when && when < voice.budgetEndsAt);
    for (let i = 0; i < overlapping.length - limit; i++) overlapping[i].fade(when);
  }
}

function pruneVoices(now) {
  for (const voice of voicesInFlight) {
    if (voice.endsAt !== null && voice.endsAt <= now) voicesInFlight.delete(voice);
  }
}

subscribe((state, keys) => {
  if (!keys.includes('performanceMode') || voicesInFlight.size === 0) return;
  const now = getAudioContext().currentTime;
  pruneVoices(now);
  enforceVoiceLimit(state.performanceMode, now);
  for (const voice of voicesInFlight) voice.applyMode(state.performanceMode);
});

/**
 * Sintetiza una nota MIDI. La envolvente de ataque y caída sigue su curso
 * en envGain, mientras releaseGain aplica una cola independiente al soltar.
 */
export function spawnSingleNoteVoice(midiNote, preset, startTime, velocity = 1.0, destination = null, fixedDuration = null) {
  const ctx = ensureAudioUnlocked();
  const dest = destination || getSynthDestination();
  const now = ctx.currentTime;
  const t = Math.max(now, startTime || now);
  const mode = getState().performanceMode;
  const freq = safeParam(midiToFreq(midiNote), 20, 18000);
  const gain = (mode === 'eco' ? preset.ecoGain : undefined) ?? preset.gain ?? 0.24;
  const peak = safeParam(gain * velocity, 0.001, 0.95);
  const graph = createVoiceGraph(ctx, t, mode);

  const envGain = graph.gain(SILENCE);
  const releaseGain = graph.gain(1);
  const cutoff = safeParam(preset.cutoff ?? 2800, 120, 16000);
  const tone = graph.filter('lowpass', cutoff, preset.q ?? 1.2);
  if (preset.envMod > 0) {
    sweepCutoff(tone, t, safeParam(cutoff + preset.envMod, 150, 16000), [[Math.max(0.04, preset.decay ?? 0.4), cutoff]]);
  }

  const attackEnd = t + Math.max(0.004, preset.attack ?? 0.012);
  const sustain = Math.max(SILENCE, peak * Math.max(0.10, preset.sustain ?? 0.5));
  envGain.gain.setValueAtTime(SILENCE, t);
  envGain.gain.linearRampToValueAtTime(peak, attackEnd);
  envGain.gain.exponentialRampToValueAtTime(sustain, attackEnd + Math.max(0.04, preset.decay ?? 0.4));
  envGain.connect(releaseGain);
  releaseGain.connect(dest);
  buildVoice(graph, tone, envGain, preset, freq, t, mode);
  if (preset.attackAir) {
    // Transitorio en paralelo para conservar el color del filtro tonal.
    const [hz, amount, duration] = preset.attackAir;
    graph.noiseBurst(envGain, hz, 1.8, amount, duration);
  }

  const hasFixedDuration = Number.isFinite(fixedDuration) && fixedDuration > 0;
  const releaseDuration = Math.max(0.32, (preset.release ?? 0.32) * 1.25);
  const releaseConstant = releaseDuration / 5;
  let releaseStart = Infinity;
  let fadeStart = Infinity;
  let endAt = null;

  function releaseAt(when) {
    const plannedFade = fadeStart;
    fadeStart = Infinity;
    releaseStart = when;
    releaseGain.gain.cancelScheduledValues(when);
    releaseGain.gain.setValueAtTime(1, when);
    releaseGain.gain.setTargetAtTime(SILENCE, when, releaseConstant);
    endAt = when + releaseDuration + 0.14;
    graph.stop(endAt);
    if (plannedFade < endAt) fadeAt(plannedFade);
  }

  function fadeAt(when) {
    if (when >= fadeStart || (endAt !== null && when >= endAt)) return;
    const gain = releaseGain.gain;
    fadeStart = when;
    gain.cancelScheduledValues(when);
    if (when < t) {
      gain.setValueAtTime(0, when);
      endAt = when + 0.005;
    } else {
      const level = SILENCE + (1 - SILENCE) * Math.exp(-Math.max(0, when - releaseStart) / releaseConstant);
      gain.setValueAtTime(level, when);
      endAt = Math.min(endAt ?? Infinity, when + STEAL_FADE_SEC);
      gain.linearRampToValueAtTime(0, endAt);
    }
    graph.stop(endAt);
  }

  const voice = {
    startsAt: t,
    get endsAt() { return endAt; },
    get budgetEndsAt() { return Math.min(fadeStart, endAt ?? Infinity); },
    fade: fadeAt,
    applyMode(nextMode) { graph.setPerformanceMode(nextMode, ctx.currentTime); }
  };

  graph.start(() => voicesInFlight.delete(voice));
  if (hasFixedDuration) releaseAt(t + Math.max(0.04, fixedDuration));
  pruneVoices(now);
  voicesInFlight.add(voice);
  enforceVoiceLimit(mode, t, endAt ?? Infinity);

  return {
    get endsAt() { return endAt; },
    stop(when = null, forceImmediate = false) {
      if (forceImmediate) fadeAt(ctx.currentTime);
      else if (!hasFixedDuration && releaseStart === Infinity) {
        const at = Math.max(ctx.currentTime, t + 0.018, when ?? 0);
        if (at < fadeStart) releaseAt(at);
      }
    }
  };
}

let noteEventObserver = null;

export function setNoteEventObserver(fn) {
  noteEventObserver = typeof fn === 'function' ? fn : null;
}

/**
 * Dispara un conjunto de notas MIDI aplicando el Humanizador (0 a 3 LEDs cian)
 * Devuelve un handle { stop(when) } para liberar todas las voces al soltar la tecla.
 */
export function startHumanizedVoiceGroup(midiNotes, options = {}) {
  const ctx = ensureAudioUnlocked();
  const st = getState();
  const preset = options.preset || getActivePreset();
  const humanize = options.humanize ?? st.humanize ?? 0;
  const baseTime = options.when !== undefined && options.when !== null
    ? Math.max(ctx.currentTime, options.when)
    : ctx.currentTime;
  const baseVel = options.velocity ?? 1.0;
  const destination = options.destination || null;

  let notes = [...midiNotes];
  if (notes.length > 1 && humanize >= 2 && options.strumDirection === 'down') {
    notes.reverse();
  } else if (notes.length > 1 && humanize === 2 && Math.random() < 0.25 && !options.strumDirection) {
    const copy = [...notes];
    const tmp = copy[1];
    copy[1] = copy[copy.length - 1];
    copy[copy.length - 1] = tmp;
    notes = copy;
  }

  // Si hay override explícito de spreadSec (ej. desde patrones rítmicos de acompañamiento), usarlo
  const spreadSec = options.customSpreadSec !== undefined
    ? options.customSpreadSec
    : ([0, 0.018, 0.036, 0.062][humanize] || 0);
  const jitterSec = options.customSpreadSec !== undefined
    ? 0.002
    : ([0, 0.003, 0.007, 0.012][humanize] || 0);

  const polyScale = notes.length > 1 ? (1 / Math.pow(notes.length, 0.38)) : 1.0;
  const fixedDur = (typeof options.duration === 'number' && options.duration > 0) ? options.duration : null;

  const voices = notes.map((midi, idx) => {
    const jitter = idx === 0 ? 0 : (Math.random() * 2 - 1) * jitterSec;
    const noteStart = Math.max(ctx.currentTime, baseTime + idx * spreadSec + jitter);
    const velJitter = humanize === 0 ? 1.0 : (0.92 + Math.random() * 0.16);
    const noteVel = Math.max(0.25, Math.min(1.2, baseVel * polyScale * velJitter));
    return spawnSingleNoteVoice(midi, preset, noteStart, noteVel, destination, fixedDur);
  });

  let cancelNoteEvent;
  if (notes.length && noteEventObserver) {
    try {
      cancelNoteEvent = noteEventObserver({ notes: [...notes], when: baseTime, duration: fixedDur || 0.45, velocity: baseVel });
    } catch (_) {
      // Mantener la reproducción aunque falle un consumidor de eventos.
    }
  }

  return {
    get endsAt() { return fixedDur === null ? null : Math.max(baseTime, ...voices.map(voice => voice.endsAt)); },
    stop(when = null, forceImmediate = false) {
      voices.forEach(v => v.stop(when, forceImmediate));
      if (forceImmediate && ctx.currentTime < baseTime && typeof cancelNoteEvent === 'function') {
        try { cancelNoteEvent(); } catch (_) {}
        cancelNoteEvent = null;
      }
    }
  };
}

/**
 * Reproduce un toque de referencia inmediato de la tónica actual (al cambiar Octava o Sonido — SPEC.md §4)
 */
let refVoiceHandle = null;
export function playTonicReferencePreview() {
  const st = getState();
  const degrees = getDiatonicDegrees(st.rootSemitone, st.scaleMode, st.octaveOffset, st.customScale, st.notation);
  const tonicDeg = degrees[0];
  const notes = st.playMode === 'melody' ? [tonicDeg.rootMidi] : tonicDeg.triadMidi;

  if (refVoiceHandle) {
    refVoiceHandle.stop(null, true);
    refVoiceHandle = null;
  }

  refVoiceHandle = startHumanizedVoiceGroup(notes, {
    duration: 0.34,
    velocity: 0.9
  });
}

/**
 * Preescucha del modal Configuración (50→9):
 * Suena UNA SOLA VEZ (la frase melódica seguida de los acordes) y se calla automáticamente.
 */
let activePreviewTimer = null;
let activePreviewVoices = [];
let activePreviewPresetId = null;
let activePreviewCallback = null;

export function stopPresetPreview() {
  if (activePreviewTimer) {
    clearTimeout(activePreviewTimer);
    activePreviewTimer = null;
  }
  activePreviewVoices.forEach(v => {
    try { v.stop(null, true); } catch (_) {}
  });
  activePreviewVoices = [];
  const prevId = activePreviewPresetId;
  activePreviewPresetId = null;
  if (activePreviewCallback) {
    const cb = activePreviewCallback;
    activePreviewCallback = null;
    cb(prevId, false);
  }
}

export function playPresetPreviewOnce(presetId, onStatusChange) {
  stopPresetPreview();
  const ctx = ensureAudioUnlocked();
  const preset = getPresetById(presetId);
  const st = getState();
  const degrees = getDiatonicDegrees(st.rootSemitone, st.scaleMode, st.octaveOffset, st.customScale, st.notation);

  activePreviewPresetId = presetId;
  activePreviewCallback = onStatusChange;
  if (onStatusChange) onStatusChange(presetId, true);

  // Frase: 4 notas melódicas (I - III - V - VI) + 4 acordes diatónicos (I - IV - V - I) — 1 sola vuelta
  const stepSec = 0.25;
  const sequence = [
    // Parte 1: Frase melódica (1 nota)
    { notes: [degrees[0].rootMidi + 12], offset: 0.0, dur: 0.21, humanize: 0 },
    { notes: [degrees[2].rootMidi + 12], offset: stepSec * 1, dur: 0.21, humanize: 0 },
    { notes: [degrees[4].rootMidi + 12], offset: stepSec * 2, dur: 0.21, humanize: 0 },
    { notes: [degrees[5].rootMidi + 12], offset: stepSec * 3, dur: 0.32, humanize: 0 },
    // Parte 2: Acordes completos (3 notas)
    { notes: degrees[0].triadMidi, offset: stepSec * 4.5, dur: 0.40, humanize: 1 },
    { notes: degrees[3].triadMidi, offset: stepSec * 6.3, dur: 0.40, humanize: 1 },
    { notes: degrees[4].triadMidi, offset: stepSec * 8.1, dur: 0.40, humanize: 1 },
    { notes: degrees[0].triadMidi, offset: stepSec * 9.9, dur: 0.58, humanize: 1 }
  ];

  const startAt = ctx.currentTime + 0.025;

  for (const item of sequence) {
    const v = startHumanizedVoiceGroup(item.notes, {
      preset,
      when: startAt + item.offset,
      duration: item.dur,
      humanize: item.humanize,
      velocity: 0.92
    });
    activePreviewVoices.push(v);
  }

  const endsAt = Math.max(...activePreviewVoices.map(voice => voice.endsAt));
  activePreviewTimer = setTimeout(stopPresetPreview, Math.ceil((endsAt - ctx.currentTime) * 1000) + 30);

  return true;
}
