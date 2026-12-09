/**
 * accompaniment.js — Catálogo de 50 Patrones de Acompañamiento Automático (Banco 50 → 9)
 * con Enganche Instantáneo (Late-Press Catch-Up — REGLAS_NO_ROMPER.md #3),
 * preescucha de 1 solo compás (Play-once) y soporte ⚡ Key-Strike / Pure Gate.
 */

import { ensureAudioUnlocked } from './audio-core.js';
import { getState, subscribe } from './state.js';
import { getDiatonicDegrees, setActiveChordContext } from './theory.js';
import { startHumanizedVoiceGroup, getActivePreset } from './synth-presets.js';
import { getActiveDrumSwing, getDrumSwingDelay, setActiveHarmonicRootMidi } from './drum-engine.js';

export const ACCOMPANIMENT_PATTERNS = [
  // === LOS 9 PATRONES BASE POR DEFECTO (HUECOS 1..9) ===
  { id: 0,  name: 'Trap Minimal Dark', category: 'Trap · Grave sostenido' },
  { id: 1,  name: 'Dembow Bounce', category: 'Reggaeton · Stabs sincopados' },
  { id: 2,  name: 'Pluggnb Dream', category: 'Pluggnb · Acordes soñadores' },
  { id: 3,  name: 'R&B Slow Swell', category: 'R&B · Voicing abierto' },
  { id: 4,  name: 'Afro Pluck Groove', category: 'Afrobeats · Síncopa 3+3+2' },
  { id: 5,  name: 'UKG Chop Stabs', category: 'UK Garage · Contratiempo 2-step' },
  { id: 6,  name: 'Indie Chorus Band', category: 'Indie · Corcheas con bajo' },
  { id: 7,  name: 'Club Sidechain Pulse', category: 'House · Pulso a negras' },
  { id: 8,  name: 'Full Beat Arreglo', category: 'Arreglo · Bajo, acordes y respuesta' },

  // === 10..50: CATÁLOGO AMPLIADO DE ACOMPAÑAMIENTOS (41 PATRONES) ===
  { id: 9,  name: 'Arpegio Ascendente (1-3-5-8)',  category: 'Arpegio · Subida a la Octava' },
  { id: 10, name: 'Arpegio Descendente (8-5-3-1)', category: 'Arpegio · Cascada Inversa' },
  { id: 11, name: 'Arpegio Semicorcheas Synth',    category: 'Arpegio · 1/16 Electrónico' },
  { id: 12, name: 'Bajo Alberti Mozart (1-5-3-5)', category: 'Clásico · Mano Izquierda Piano' },
  { id: 13, name: 'Arpegio Abierto Décimas',       category: 'Arpegio · Cinematográfico' },
  { id: 14, name: 'Arpegio Cristal',               category: 'Arpegio · Tríada abierta' },
  { id: 15, name: 'Arpegio Pedal Tónica',          category: 'Arpegio · Tónica Constante' },
  { id: 16, name: 'Arpegio Quintas Synthwave',     category: 'Arpegio · Poder Analógico' },
  { id: 17, name: 'Bajo Octavado Disco 70s',       category: 'Bajo · Octavas Saltarinas' },
  { id: 18, name: 'Bajo Synthwave 8 Corcheas',     category: 'Bajo · Motor 80s Constante' },
  { id: 19, name: 'Bajo Funk Slap Sincopado',      category: 'Bajo · Groove 16th' },
  { id: 20, name: 'Bajo Reggae Dub Profundo',      category: 'Bajo · Jamaica Subgrave' },
  { id: 21, name: 'Bajo Motown Soul',              category: 'Bajo · Detroit Melódico' },
  { id: 22, name: 'Bajo Tango Marcato',            category: 'Bajo · 4 Tiempos Porteños' },
  { id: 23, name: 'Bajo Cumbia Sabrosa',           category: 'Bajo · Tríada Tropical' },
  { id: 24, name: 'Piano Pop Elton',               category: 'Piano · Bajo y Acorde Rítmico' },
  { id: 25, name: 'Piano Gospel Iglesia',          category: 'Piano · Soul Comping' },
  { id: 26, name: 'Piano House 90s',               category: 'Piano · Acordes Club' },
  { id: 27, name: 'Piano Salsa Montuno',           category: 'Piano · Tumbao Caribeño' },
  { id: 28, name: 'Piano Bolero Nocturno',         category: 'Piano · Balada Romántica' },
  { id: 29, name: 'Piano Cha-Cha-Chá',             category: 'Piano · Salón Habana' },
  { id: 30, name: 'Piano Jazz Swing Comp',         category: 'Piano · Blue Note' },
  { id: 31, name: 'Guitarra Folk Fingerpicking',   category: 'Guitarra · Travis Picking' },
  { id: 32, name: 'Guitarra Reggae Skank',         category: 'Guitarra · Golpe en 2 y 4' },
  { id: 33, name: 'Guitarra Ska Upbeat',           category: 'Guitarra · Contratiempo Rápido' },
  { id: 34, name: 'Guitarra Funk Chic',            category: 'Guitarra · Rasgueo Rítmico' },
  { id: 35, name: 'Guitarra Rumba Palmas',         category: 'Guitarra · Ventilador Mediterráneo' },
  { id: 36, name: 'Guitarra Country Boom-Chick',   category: 'Guitarra · Bajo Alterno + Acorde' },
  { id: 37, name: 'Acordes Lo-Fi Chillhop',        category: 'Urbano · Tríadas cálidas' },
  { id: 38, name: 'Acordes Reggaeton Dembow',      category: 'Urbano · Sincopa Latina' },
  { id: 39, name: 'Acordes Afrobeat Lagos',        category: 'Urbano · Polirritmia Cálida' },
  { id: 40, name: 'Acordes UK Garage 2-Step',      category: 'Electrónica · Shuffle Londinense' },
  { id: 41, name: 'Acordes R&B Slow Jam',          category: 'Urbano · Sedoso Nocturno' },
  { id: 42, name: 'Acordes Staccato Italo',        category: 'Electrónica · Pulsos Cortos' },
  { id: 43, name: 'Pad Pulsante Sidechain',        category: 'Electrónica · Bombeo en 4/4' },
  { id: 44, name: 'Trance Gate Semicorcheas',      category: 'Electrónica · Puerta Rítmica' },
  { id: 45, name: 'Marcha Indie Motorik',          category: 'Rock · Pulso Continuo' },
  { id: 46, name: 'Samba Bossa Ligera',            category: 'Latino · Acordes Rápidos' },
  { id: 47, name: 'Polirritmia 3 contra 4',        category: 'Experimental · Ciclo Cruzado' },
  { id: 48, name: 'Vals Binario Cinemático',       category: 'Orquestal · Tresillo Amplio' },
  { id: 49, name: 'Gran Orquesta Órbita',          category: 'Orquestal · Bajo + Acorde + Arpegio' }
];

export function getAccompanimentPatternById(patternId) {
  const idx = Math.max(0, Math.min(ACCOMPANIMENT_PATTERNS.length - 1, Number(patternId) || 0));
  return ACCOMPANIMENT_PATTERNS[idx];
}

/**
 * Devuelve el patrón activo según el selector 0..9 del panel y los 9 huecos configurados
 */
export function getActiveAccompanimentPattern() {
  const st = getState();
  if (!st.accompaniment || st.accompaniment <= 0) return null;
  const slotIdx = Math.max(0, Math.min(st.selectedAccompaniments.length - 1, st.accompaniment - 1));
  const patternId = st.selectedAccompaniments[slotIdx] ?? slotIdx;
  return getAccompanimentPatternById(patternId);
}

function snapToScale(midi, scalePitchClasses) {
  if (!scalePitchClasses?.length) return midi;

  const pitchClass = ((midi % 12) + 12) % 12;
  if (scalePitchClasses.includes(pitchClass)) return midi;

  for (let distance = 1; distance <= 6; distance++) {
    if (scalePitchClasses.includes((pitchClass + 12 - distance) % 12)) return midi - distance;
    if (scalePitchClasses.includes((pitchClass + distance) % 12)) return midi + distance;
  }
  return midi;
}

/**
 * Construye la rejilla de 16 pasos (compás 4/4) para cualquiera de los 50 patrones (`patternId` 0..49)
 */
export function buildPatternGrid(patternId, deg, barInCycle = 0) {
  const pid = Number(patternId) || 0;
  const [n1, n3, n5, n7] = deg.triadMidi;
  const bass1 = n1 - 12;
  const bass3 = n3 - 12;
  const bass5 = n5 - 12;
  const high1 = n1 + 12;
  const high3 = n3 + 12;
  const high5 = n5 + 12;
  const triad = [n1, n3, n5];
  const openTriad = [n1, n5, high1, high3];

  const grid = new Array(16).fill(null);
  const isResponseBar = barInCycle === 1 || barInCycle === 3;
  const add = (step, notes, durSteps, vel, spreadSec = 0) => {
    grid[step] = { notes, durSteps, vel, spreadSec };
  };
  const addMelody = (step, note, durSteps, vel) => {
    add(step, [snapToScale(note, deg.scalePitchClasses)], durSteps, vel);
  };

  switch (pid) {
    case 0: // Trap Minimal Dark
      add(0, [bass1], 11.3, 0.95);
      add(6, triad, 1.35, 0.68);
      if (isResponseBar) {
        addMelody(13, barInCycle === 1 ? high3 : high5, 0.85, 0.60);
        addMelody(15, high1, 0.65, 0.55);
      }
      break;

    case 1: // Dembow Bounce
      add(0, [bass1], 2.5, 0.95);
      add(3, [n3, n5, high1], 0.8, 0.76);
      add(6, [bass5], 1.6, 0.86);
      add(8, [bass1], 2.3, 0.90);
      add(11, triad, 0.85, 0.72);
      add(14, [bass1], 0.9, 0.82);
      if (barInCycle === 3) addMelody(15, high3, 0.6, 0.60);
      break;

    case 2: // Pluggnb Dream
      add(0, [bass1, ...openTriad], 6.8, 0.82, 0.012);
      add(8, [bass5, ...triad], 5.3, 0.75, 0.010);
      if (barInCycle === 3) {
        addMelody(12, high1, 1.0, 0.60);
        addMelody(14, high5, 0.8, 0.62);
        addMelody(15, high3, 0.62, 0.55);
      }
      break;

    case 3: // R&B Slow Swell
      add(0, [bass1, ...openTriad], 8.8, 0.76, 0.015);
      add(9, [bass5, ...triad], 4.8, 0.68, 0.012);
      if (isResponseBar) {
        addMelody(11, high5, 1.2, 0.57);
        addMelody(13, high3, 1.0, 0.58);
        addMelody(15, high1, 0.65, 0.53);
      }
      break;

    case 4: // Afro Pluck Groove
      for (const step of [0, 3, 6, 8, 11, 14]) {
        add(step, step % 8 === 0 ? [bass1, n3, n5] : [n3, n5, high1], 0.95,
          step % 8 === 0 ? 0.90 : 0.73, 0.004);
      }
      add(5, [bass5], 0.85, 0.78);
      addMelody(10, high1, 0.85, 0.63);
      addMelody(13, isResponseBar ? high5 : high3, 0.75, 0.64);
      if (barInCycle === 3) addMelody(15, high1, 0.6, 0.57);
      break;

    case 5: // UKG Chop Stabs
      add(0, [bass1], 1.9, 0.94);
      add(2, triad, 0.8, 0.76, 0.005);
      add(3, [n1], 0.8, 0.85);
      add(7, [n3, n5, high1], 0.8, 0.73, 0.005);
      add(8, [bass1], 1.8, 0.90);
      add(10, [n1], 1.0, 0.84);
      add(11, [n1, n3, n5, high1], 0.8, 0.75, 0.005);
      add(14, [bass5], 0.8, 0.79);
      if (isResponseBar) addMelody(15, barInCycle === 1 ? high3 : high1, 0.62, 0.63);
      break;

    case 6: // Indie Chorus Band
      for (let step = 0; step < 16; step += 2) {
        const onBeat = step % 4 === 0;
        const bass = step === 4 || step === 12 ? bass5 : bass1;
        add(step, onBeat ? [bass, ...triad] : [n3, n5, high1], onBeat ? 1.7 : 1.35,
          onBeat ? 0.85 : 0.69, 0.007);
      }
      if (isResponseBar) {
        addMelody(11, high1, 1.1, 0.64);
        addMelody(13, high3, 0.9, 0.62);
        addMelody(15, barInCycle === 1 ? high5 : high1, 0.65, 0.60);
      }
      break;

    case 7: // Club Sidechain Pulse
      for (const step of [0, 4, 8, 12]) {
        add(step, [step === 12 ? bass5 : bass1, ...triad], 2.75, 0.83, 0.004);
      }
      addMelody(6, high1, 1.15, 0.65);
      addMelody(10, high5, 1.25, 0.67);
      addMelody(14, isResponseBar ? high3 : high1, 1.1, 0.61);
      if (barInCycle === 3) addMelody(15, high1, 0.6, 0.57);
      break;

    case 8: { // Full Beat Arreglo
      add(0, [bass1, ...triad], 2.6, 0.87, 0.006);
      add(3, [bass5], 1.2, 0.82);
      add(5, openTriad, 1.9, 0.75, 0.009);
      add(8, [bass1, n1, n3, n5, high1], 2.7, 0.81, 0.007);
      add(11, [bass1], 1.3, 0.78);
      const phrase = [
        [high1, high3, high5],
        [high5, high3, high1],
        [high3, high5, high3],
        [high5, high3, high1]
      ][barInCycle] ?? [high1, high3, high5];
      addMelody(7, phrase[0], 0.75, 0.62);
      addMelody(barInCycle === 3 ? 12 : 13, phrase[1], 0.9, 0.64);
      addMelody(15, phrase[2], 0.65, 0.61);
      break;
    }

    case 9: // 10: Arpegio Ascendente (1-3-5-8)
      [n1, n3, n5, high1, n1, n3, n5, high1].forEach((note, i) => {
        addMelody(i * 2, note, 1.75, i % 4 === 0 ? 0.95 : 0.84);
      });
      break;

    case 10: // 11: Arpegio Descendente (8-5-3-1)
      [high1, n5, n3, n1, high1, n5, n3, n1].forEach((note, i) => {
        addMelody(i * 2, note, 1.75, i % 4 === 0 ? 0.95 : 0.84);
      });
      break;

    case 11: // 12: Arpegio Semicorcheas Synth
      for (let s = 0; s < 16; s++) {
        const seq = [n1, n3, n5, high1];
        addMelody(s, seq[s % 4], 0.9, s % 4 === 0 ? 0.95 : 0.78);
      }
      break;

    case 12: // 13: Bajo Alberti Mozart (1-5-3-5)
      for (let base of [0, 8]) {
        addMelody(base, n1, 1.75, 0.94);
        addMelody(base + 2, n5, 1.75, 0.82);
        addMelody(base + 4, n3, 1.75, 0.88);
        addMelody(base + 6, n5, 1.75, 0.82);
      }
      break;

    case 13: // 14: Arpegio Abierto Décimas (1 - 5 - 10ª - 5)
      for (let base of [0, 8]) {
        addMelody(base, bass1, 1.8, 0.96);
        addMelody(base + 2, bass5, 1.8, 0.84);
        addMelody(base + 4, n3, 1.8, 0.92);
        addMelody(base + 6, bass5, 1.8, 0.82);
      }
      break;

    case 14: // 15: Arpegio Cristal
      [n1, n3, n5, high1, high3, high1, n5, n3].forEach((note, i) => {
        addMelody(i * 2, note, 1.8, i === 0 ? 0.95 : 0.84);
      });
      break;

    case 15: // 16: Arpegio Pedal Tónica
      [n1, n3, n1, n5, n1, high1, n1, n5].forEach((note, i) => {
        addMelody(i * 2, note, 1.75, i % 2 === 0 ? 0.82 : 0.94);
      });
      break;

    case 16: // 17: Arpegio Quintas Synthwave
      [bass1, bass5, n1, n5, bass1, bass5, n1, n5].forEach((note, i) => {
        addMelody(i * 2, note, 1.75, 0.90);
      });
      break;

    case 17: // 18: Bajo Octavado Disco 70s
      for (let s = 0; s < 16; s += 2) {
        const isDown = (s % 4) === 0;
        grid[s] = { notes: [isDown ? bass1 : n1], durSteps: 1.7, vel: isDown ? 0.96 : 0.86, spreadSec: 0 };
      }
      break;

    case 18: // 19: Bajo Synthwave 8 Corcheas
      for (let s = 0; s < 16; s += 2) {
        grid[s] = { notes: [bass1], durSteps: 1.65, vel: (s % 4 === 0) ? 0.96 : 0.82, spreadSec: 0 };
      }
      break;

    case 19: // 20: Bajo Funk Slap Sincopado
      grid[0]  = { notes: [bass1], durSteps: 1.8, vel: 0.98, spreadSec: 0 };
      grid[3]  = { notes: [n1],    durSteps: 0.9, vel: 0.88, spreadSec: 0 };
      grid[6]  = { notes: [bass5], durSteps: 1.8, vel: 0.90, spreadSec: 0 };
      grid[8]  = { notes: [bass1], durSteps: 2.5, vel: 0.95, spreadSec: 0 };
      grid[11] = { notes: [bass3], durSteps: 1.7, vel: 0.86, spreadSec: 0 };
      grid[14] = { notes: [n1],    durSteps: 1.7, vel: 0.90, spreadSec: 0 };
      break;

    case 20: // 21: Bajo Reggae Dub Profundo
      grid[0]  = { notes: [bass1], durSteps: 2.8, vel: 0.98, spreadSec: 0 };
      grid[6]  = { notes: [bass5], durSteps: 1.8, vel: 0.88, spreadSec: 0 };
      grid[8]  = { notes: [bass1], durSteps: 3.4, vel: 0.94, spreadSec: 0 };
      grid[14] = { notes: [bass3], durSteps: 1.7, vel: 0.84, spreadSec: 0 };
      break;

    case 21: // 22: Bajo Motown Soul
      grid[0]  = { notes: [bass1], durSteps: 2.8, vel: 0.96, spreadSec: 0 };
      grid[3]  = { notes: [bass3], durSteps: 0.9, vel: 0.82, spreadSec: 0 };
      grid[4]  = { notes: [bass5], durSteps: 3.5, vel: 0.90, spreadSec: 0 };
      grid[8]  = { notes: [n1],    durSteps: 2.8, vel: 0.92, spreadSec: 0 };
      grid[12] = { notes: [bass5], durSteps: 3.5, vel: 0.88, spreadSec: 0 };
      break;

    case 22: // 23: Bajo Tango Marcato
      grid[0]  = { notes: [bass1, n1], durSteps: 2.4, vel: 0.98, spreadSec: 0 };
      grid[4]  = { notes: [bass3, n3], durSteps: 2.4, vel: 0.88, spreadSec: 0 };
      grid[8]  = { notes: [bass5, n5], durSteps: 2.4, vel: 0.94, spreadSec: 0 };
      grid[12] = { notes: [bass1, n1], durSteps: 1.8, vel: 0.90, spreadSec: 0 };
      grid[15] = { notes: [bass5],     durSteps: 0.8, vel: 0.84, spreadSec: 0 };
      break;

    case 23: // 24: Bajo Cumbia Sabrosa
      grid[0]  = { notes: [bass1], durSteps: 3.4, vel: 0.98, spreadSec: 0 };
      grid[4]  = { notes: [bass3], durSteps: 1.8, vel: 0.88, spreadSec: 0 };
      grid[6]  = { notes: [bass5], durSteps: 1.8, vel: 0.92, spreadSec: 0 };
      grid[8]  = { notes: [bass1], durSteps: 3.4, vel: 0.96, spreadSec: 0 };
      grid[12] = { notes: [bass3], durSteps: 1.8, vel: 0.88, spreadSec: 0 };
      grid[14] = { notes: [bass5], durSteps: 1.8, vel: 0.92, spreadSec: 0 };
      break;

    case 24: // 25: Piano Pop Elton
      grid[0]  = { notes: [bass1, n1, n3, n5], durSteps: 1.8, vel: 0.95, spreadSec: 0 };
      grid[2]  = { notes: [bass1],             durSteps: 1.7, vel: 0.78, spreadSec: 0 };
      grid[4]  = { notes: [n1, n3, n5],        durSteps: 1.8, vel: 0.90, spreadSec: 0 };
      grid[6]  = { notes: [bass5],             durSteps: 1.7, vel: 0.80, spreadSec: 0 };
      grid[8]  = { notes: [bass1, n1, n3, n5], durSteps: 1.8, vel: 0.94, spreadSec: 0 };
      grid[10] = { notes: [bass1],             durSteps: 1.7, vel: 0.78, spreadSec: 0 };
      grid[12] = { notes: [n1, n3, n5],        durSteps: 1.8, vel: 0.90, spreadSec: 0 };
      grid[14] = { notes: [n3, n5],            durSteps: 1.7, vel: 0.82, spreadSec: 0 };
      break;

    case 25: // 26: Piano Gospel Iglesia
      grid[0]  = { notes: [bass1, n1, n3, n5], durSteps: 2.6, vel: 0.96, spreadSec: 0.008 };
      grid[3]  = { notes: [n3, n5, high1],     durSteps: 1.8, vel: 0.88, spreadSec: 0.006 };
      grid[6]  = { notes: [bass3, n1, n3, n5], durSteps: 1.8, vel: 0.90, spreadSec: 0.008 };
      grid[8]  = { notes: [bass5, n1, n3, n5], durSteps: 3.4, vel: 0.94, spreadSec: 0.008 };
      grid[12] = { notes: [n1, n3, n5, high1], durSteps: 3.4, vel: 0.92, spreadSec: 0.008 };
      break;

    case 26: // 27: Piano House 90s
      grid[0]  = { notes: [bass1, n1, n3, n5], durSteps: 1.8, vel: 0.96, spreadSec: 0 };
      grid[3]  = { notes: [n1, n3, n5],        durSteps: 1.8, vel: 0.90, spreadSec: 0 };
      grid[6]  = { notes: [n1, n3, n5, high1], durSteps: 1.8, vel: 0.94, spreadSec: 0 };
      grid[10] = { notes: [n1, n3, n5],        durSteps: 1.8, vel: 0.88, spreadSec: 0 };
      grid[12] = { notes: [bass5, n1, n3, n5], durSteps: 1.8, vel: 0.92, spreadSec: 0 };
      grid[14] = { notes: [n1, n3, n5],        durSteps: 1.7, vel: 0.86, spreadSec: 0 };
      break;

    case 27: // 28: Piano Salsa Montuno
      grid[0]  = { notes: [bass1, n1],  durSteps: 1.8, vel: 0.94, spreadSec: 0 };
      grid[2]  = { notes: [n3, n5],     durSteps: 1.8, vel: 0.86, spreadSec: 0 };
      addMelody(4, high1, 1.8, 0.90);
      grid[7]  = { notes: [bass5, n1],  durSteps: 1.8, vel: 0.92, spreadSec: 0 };
      grid[9]  = { notes: [n3, n5],     durSteps: 1.8, vel: 0.86, spreadSec: 0 };
      addMelody(11, high1, 1.8, 0.90);
      grid[13] = { notes: [n3, n5],     durSteps: 1.8, vel: 0.86, spreadSec: 0 };
      grid[15] = { notes: [n1],         durSteps: 0.9, vel: 0.88, spreadSec: 0 };
      break;

    case 28: // 29: Piano Bolero Nocturno
      grid[0]  = { notes: [bass1],          durSteps: 3.6, vel: 0.95, spreadSec: 0 };
      grid[4]  = { notes: [n1, n3, n5],     durSteps: 1.8, vel: 0.84, spreadSec: 0.010 };
      grid[6]  = { notes: [n1, n3, n5],     durSteps: 1.8, vel: 0.80, spreadSec: 0.010 };
      grid[8]  = { notes: [bass5],          durSteps: 3.6, vel: 0.90, spreadSec: 0 };
      grid[12] = { notes: [n1, n3, n5, high1], durSteps: 3.4, vel: 0.86, spreadSec: 0.012 };
      break;

    case 29: // 30: Piano Cha-Cha-Chá
      grid[0]  = { notes: [bass1, n1, n3, n5], durSteps: 3.2, vel: 0.94, spreadSec: 0 };
      grid[4]  = { notes: [bass3, n1, n3, n5], durSteps: 3.2, vel: 0.88, spreadSec: 0 };
      grid[8]  = { notes: [bass5],             durSteps: 3.2, vel: 0.90, spreadSec: 0 };
      grid[12] = { notes: [n1, n3, n5],        durSteps: 1.7, vel: 0.90, spreadSec: 0 };
      grid[14] = { notes: [n1, n3, n5],        durSteps: 1.7, vel: 0.92, spreadSec: 0 };
      break;

    case 30: // 31: Piano Jazz Swing Comp
      grid[0]  = { notes: [bass1, n1, n3, n5], durSteps: 2.5, vel: 0.92, spreadSec: 0.008 };
      grid[4]  = { notes: [bass3],             durSteps: 3.2, vel: 0.86, spreadSec: 0 };
      grid[7]  = { notes: [n3, n5, high1],     durSteps: 2.2, vel: 0.85, spreadSec: 0.006 };
      grid[12] = { notes: [bass5, n1, n3, n5], durSteps: 2.5, vel: 0.90, spreadSec: 0.008 };
      grid[15] = { notes: [n3, n5],            durSteps: 0.9, vel: 0.78, spreadSec: 0 };
      break;

    case 31: // 32: Guitarra Folk Fingerpicking
      addMelody(0, bass1, 1.8, 0.96);
      addMelody(2, n3, 1.8, 0.82);
      addMelody(4, bass5, 1.8, 0.90);
      addMelody(6, n5, 1.8, 0.84);
      addMelody(8, bass1, 1.8, 0.94);
      addMelody(10, high1, 1.8, 0.86);
      addMelody(12, bass5, 1.8, 0.88);
      addMelody(14, n3, 1.8, 0.82);
      break;

    case 32: // 33: Guitarra Reggae Skank (Golpe en 2 y 4)
      grid[0]  = { notes: [bass1],      durSteps: 3.4, vel: 0.94, spreadSec: 0 };
      grid[4]  = { notes: [n1, n3, n5], durSteps: 1.2, vel: 0.96, spreadSec: 0.008, strumDirection: 'down' };
      grid[8]  = { notes: [bass5],      durSteps: 3.4, vel: 0.90, spreadSec: 0 };
      grid[12] = { notes: [n1, n3, n5], durSteps: 1.2, vel: 0.96, spreadSec: 0.008, strumDirection: 'down' };
      break;

    case 33: // 34: Guitarra Ska Upbeat (Contratiempos)
      for (let b = 0; b < 4; b++) {
        grid[b * 4]     = { notes: [b % 2 === 0 ? bass1 : bass5], durSteps: 1.6, vel: 0.90, spreadSec: 0 };
        grid[b * 4 + 2] = { notes: [n1, n3, n5], durSteps: 1.2, vel: 0.94, spreadSec: 0.007, strumDirection: 'down' };
      }
      break;

    case 34: // 35: Guitarra Funk Chic
      grid[0]  = { notes: [bass1, n1, n3, n5], durSteps: 1.5, vel: 0.96, spreadSec: 0.008, strumDirection: 'up' };
      grid[3]  = { notes: [n1, n3, n5],        durSteps: 1.1, vel: 0.84, spreadSec: 0.007, strumDirection: 'down' };
      grid[6]  = { notes: [n1, n3, n5],        durSteps: 1.4, vel: 0.88, spreadSec: 0.008, strumDirection: 'up' };
      grid[9]  = { notes: [n1, n3, n5],        durSteps: 1.1, vel: 0.82, spreadSec: 0.007, strumDirection: 'down' };
      grid[12] = { notes: [bass5, n1, n3, n5], durSteps: 1.6, vel: 0.92, spreadSec: 0.008, strumDirection: 'up' };
      grid[15] = { notes: [n1, n3, n5],        durSteps: 0.85, vel: 0.80, spreadSec: 0.007, strumDirection: 'down' };
      break;

    case 35: // 36: Guitarra Rumba Palmas
      grid[0]  = { notes: [bass1, n1, n3, n5], durSteps: 2.4, vel: 0.96, spreadSec: 0.012, strumDirection: 'up' };
      grid[3]  = { notes: [n1, n3, n5],        durSteps: 1.8, vel: 0.84, spreadSec: 0.010, strumDirection: 'down' };
      grid[6]  = { notes: [n1, n3, n5],        durSteps: 1.7, vel: 0.92, spreadSec: 0.010, strumDirection: 'up' };
      grid[8]  = { notes: [bass5],             durSteps: 1.7, vel: 0.88, spreadSec: 0 };
      grid[10] = { notes: [n1, n3, n5],        durSteps: 1.8, vel: 0.84, spreadSec: 0.010, strumDirection: 'down' };
      grid[12] = { notes: [bass1, n1, n3, n5], durSteps: 1.8, vel: 0.92, spreadSec: 0.011, strumDirection: 'up' };
      grid[14] = { notes: [n1, n3, n5],        durSteps: 1.7, vel: 0.82, spreadSec: 0.010, strumDirection: 'down' };
      break;

    case 36: // 37: Guitarra Country Boom-Chick
      grid[0]  = { notes: [bass1],      durSteps: 3.4, vel: 0.96, spreadSec: 0 };
      grid[4]  = { notes: [n1, n3, n5], durSteps: 2.2, vel: 0.88, spreadSec: 0.010, strumDirection: 'up' };
      grid[8]  = { notes: [bass5],      durSteps: 3.4, vel: 0.94, spreadSec: 0 };
      grid[12] = { notes: [n1, n3, n5], durSteps: 2.2, vel: 0.88, spreadSec: 0.010, strumDirection: 'up' };
      break;

    case 37: // 38: Acordes Lo-Fi Chillhop
      grid[0]  = { notes: [bass1, n1, n3, n5, high1], durSteps: 5.5, vel: 0.90, spreadSec: 0.015 };
      grid[7]  = { notes: openTriad,                 durSteps: 2.8, vel: 0.78, spreadSec: 0.012 };
      grid[12] = { notes: [bass5, n1, n3, n5],        durSteps: 3.5, vel: 0.84, spreadSec: 0.014 };
      break;

    case 38: // 39: Acordes Reggaeton Dembow
      grid[0]  = { notes: [bass1, n1, n3, n5], durSteps: 2.4, vel: 0.96, spreadSec: 0 };
      grid[3]  = { notes: [n1, n3, n5],        durSteps: 2.2, vel: 0.88, spreadSec: 0 };
      grid[6]  = { notes: [bass5],             durSteps: 1.7, vel: 0.90, spreadSec: 0 };
      grid[8]  = { notes: [bass1, n1, n3, n5], durSteps: 2.4, vel: 0.94, spreadSec: 0 };
      grid[11] = { notes: [n1, n3, n5],        durSteps: 2.2, vel: 0.88, spreadSec: 0 };
      grid[14] = { notes: [bass5],             durSteps: 1.7, vel: 0.88, spreadSec: 0 };
      break;

    case 39: // 40: Acordes Afrobeat Lagos
      grid[0]  = { notes: [bass1, n1, n3, n5], durSteps: 2.2, vel: 0.94, spreadSec: 0 };
      grid[3]  = { notes: [n1, n3, n5],        durSteps: 1.8, vel: 0.84, spreadSec: 0 };
      grid[6]  = { notes: [bass5, n3, n5],     durSteps: 2.2, vel: 0.88, spreadSec: 0 };
      grid[10] = { notes: [n1, n3, n5],        durSteps: 1.8, vel: 0.86, spreadSec: 0 };
      grid[12] = { notes: [bass1],             durSteps: 1.8, vel: 0.92, spreadSec: 0 };
      grid[14] = { notes: [n1, n3, n5],        durSteps: 1.7, vel: 0.84, spreadSec: 0 };
      break;

    case 40: // 41: Acordes UK Garage 2-Step
      grid[0]  = { notes: [bass1, n1, n3, n5], durSteps: 2.2, vel: 0.95, spreadSec: 0 };
      grid[4]  = { notes: [n1, n3, n5],        durSteps: 1.6, vel: 0.86, spreadSec: 0 };
      grid[7]  = { notes: [n1, n3, n5],        durSteps: 1.6, vel: 0.88, spreadSec: 0 };
      grid[10] = { notes: [bass5, n1, n3, n5], durSteps: 2.2, vel: 0.90, spreadSec: 0 };
      grid[14] = { notes: [n3, n5, high1],     durSteps: 1.6, vel: 0.84, spreadSec: 0 };
      break;

    case 41: // 42: Acordes R&B Slow Jam
      grid[0]  = { notes: [bass1, n1, n3, n5], durSteps: 3.6, vel: 0.94, spreadSec: 0.012 };
      grid[4]  = { notes: [n3, n5, high1],     durSteps: 3.4, vel: 0.82, spreadSec: 0.010 };
      grid[8]  = { notes: [bass1, ...openTriad], durSteps: 3.6, vel: 0.90, spreadSec: 0.012 };
      grid[12] = { notes: [bass5, n1, n3, n5], durSteps: 3.4, vel: 0.86, spreadSec: 0.010 };
      break;

    case 42: // 43: Acordes Staccato Italo
      for (let s = 0; s < 16; s += 2) {
        grid[s] = { notes: [n1, n3, n5], durSteps: 1.1, vel: (s % 4 === 0) ? 0.94 : 0.82, spreadSec: 0 };
      }
      break;

    case 43: // 44: Pad Pulsante Sidechain
      for (let b = 0; b < 4; b++) {
        grid[b * 4]     = { notes: [bass1], durSteps: 1.6, vel: 0.96, spreadSec: 0 };
        grid[b * 4 + 2] = { notes: [n1, n3, n5, high1], durSteps: 2.2, vel: 0.92, spreadSec: 0 };
      }
      break;

    case 44: // 45: Trance Gate Semicorcheas
      [0, 1, 2, 4, 6, 7, 8, 10, 12, 13, 14].forEach((s) => {
        grid[s] = { notes: [n1, n3, n5], durSteps: 0.85, vel: (s % 4 === 0) ? 0.95 : 0.82, spreadSec: 0 };
      });
      break;

    case 45: // 46: Marcha Indie Motorik
      for (let s = 0; s < 16; s += 2) {
        grid[s] = { notes: [bass1, n1, n5], durSteps: 1.7, vel: (s % 4 === 0) ? 0.95 : 0.84, spreadSec: 0 };
      }
      break;

    case 46: // 47: Samba Bossa Ligera
      grid[0]  = { notes: [bass1, n1, n3, n5], durSteps: 1.8, vel: 0.94, spreadSec: 0 };
      grid[2]  = { notes: [n1, n3, n5],        durSteps: 1.7, vel: 0.84, spreadSec: 0 };
      grid[4]  = { notes: [bass5],             durSteps: 1.8, vel: 0.90, spreadSec: 0 };
      grid[6]  = { notes: [n1, n3, n5],        durSteps: 1.7, vel: 0.86, spreadSec: 0 };
      grid[8]  = { notes: [bass1],             durSteps: 1.8, vel: 0.92, spreadSec: 0 };
      grid[11] = { notes: [n1, n3, n5],        durSteps: 1.7, vel: 0.86, spreadSec: 0 };
      grid[13] = { notes: [bass5, n1, n3, n5], durSteps: 1.7, vel: 0.88, spreadSec: 0 };
      grid[15] = { notes: [n1, n3, n5],        durSteps: 0.85, vel: 0.80, spreadSec: 0 };
      break;

    case 47: // 48: Polirritmia 3 contra 4
      [0, 3, 6, 9, 12, 15].forEach((s, i) => {
        const chordNotes = [
          [bass1, n1, n5],
          [n3, n5],
          [n1, n3, high1],
          [bass5, n3],
          [n1, n3, n5],
          [n5, high1]
        ][i];
        grid[s] = { notes: chordNotes, durSteps: 2.3, vel: i === 0 ? 0.96 : 0.86, spreadSec: 0 };
      });
      break;

    case 48: // 49: Vals Binario Cinemático
      grid[0]  = { notes: [bass1, n1],     durSteps: 3.6, vel: 0.96, spreadSec: 0 };
      grid[3]  = { notes: [n1, n3, n5],    durSteps: 2.4, vel: 0.84, spreadSec: 0.008 };
      grid[6]  = { notes: [n3, n5, high1], durSteps: 2.0, vel: 0.86, spreadSec: 0.008 };
      grid[8]  = { notes: [bass5, n1],     durSteps: 3.6, vel: 0.92, spreadSec: 0 };
      grid[11] = { notes: [n1, n3, n5],    durSteps: 2.4, vel: 0.84, spreadSec: 0.008 };
      grid[14] = { notes: [n3, n5, high3], durSteps: 1.8, vel: 0.86, spreadSec: 0.008 };
      break;

    case 49: // 50: Gran Orquesta Órbita
    default:
      grid[0]  = { notes: [bass1, n1, n3, n5], durSteps: 1.8, vel: 0.98, spreadSec: 0.008 };
      grid[2]  = { notes: [n3, n5],            durSteps: 1.8, vel: 0.82, spreadSec: 0 };
      grid[4]  = { notes: [bass5, n5, high1],  durSteps: 1.8, vel: 0.92, spreadSec: 0.006 };
      grid[6]  = { notes: [n3, n5],            durSteps: 1.8, vel: 0.82, spreadSec: 0 };
      grid[8]  = { notes: [bass1, n1, n3, n5], durSteps: 1.8, vel: 0.95, spreadSec: 0.008 };
      grid[10] = { notes: [n5, high1],         durSteps: 1.8, vel: 0.84, spreadSec: 0 };
      grid[12] = { notes: [bass5, n1, n3, high1], durSteps: 1.8, vel: 0.92, spreadSec: 0.008 };
      grid[14] = { notes: [n3, n5, high3],     durSteps: 1.8, vel: 0.86, spreadSec: 0 };
      break;
  }

  if (deg.quality === '7' && Number.isInteger(n7)) {
    // Completa las voces de acorde, incluidos los voicings abiertos.
    for (const event of grid) {
      if (event && (event.notes.includes(n3) || event.notes.includes(high3)) &&
          (event.notes.includes(n5) || event.notes.includes(bass5))) {
        event.notes = [...event.notes, n7];
      }
    }
  }
  return grid;
}

/**
 * Encuentra el evento del patrón que corresponde estar sonando en cualquier paso (0..15)
 */
export function resolveActiveStepEvent(grid, currentStep, stepProgress01 = 0) {
  const step = ((currentStep % 16) + 16) % 16;
  if (grid[step]) {
    return {
      originStep: step,
      event: grid[step],
      remainingSteps: Math.max(0.35, grid[step].durSteps - stepProgress01)
    };
  }
  for (let offset = 1; offset < 16; offset++) {
    const prev = (step - offset + 16) % 16;
    if (grid[prev]) {
      const elapsedSteps = offset + stepProgress01;
      if (elapsedSteps >= grid[prev].durSteps) return null;
      return {
        originStep: prev,
        event: grid[prev],
        remainingSteps: Math.max(0.25, grid[prev].durSteps - elapsedSteps)
      };
    }
  }
  return null;
}

const heldDegrees = new Map();
const manualVoices = new Set();
const EARLY_PRESS_SEC = 0.045;
let progressionDegree = null;
let progressionEntry = null;
const progressionVoices = new Set();
let standaloneTimer = null;
let standaloneStep = 0;
let standaloneLastStepTime = 0;

let looperRecordHook = null;
let looperReleaseHook = null;
let debugDeltaHook = null;

export function setAccompanimentHooks({ onRecordEvent, onReleaseDegree, onDebugCatchUp }) {
  looperRecordHook = onRecordEvent || null;
  looperReleaseHook = onReleaseDegree || null;
  debugDeltaHook = onDebugCatchUp || null;
}

export function isAnyAccompanimentKeyHeld() {
  return heldDegrees.size > 0;
}

export function getHeldDegreesList() {
  return Array.from(heldDegrees.keys());
}

function getStepDurationSec() {
  const bpm = getState().bpm || 92;
  return (60 / bpm) / 4; // 1 semicorchea
}

function getActivePatternId() {
  const pat = getActiveAccompanimentPattern();
  return pat ? pat.id : 0;
}

function updateManualHarmonicRoot() {
  const degreeIndex = Array.from(heldDegrees.keys()).at(-1);
  const st = getState();
  const degree = degreeIndex === undefined ? null
    : getDiatonicDegrees(st.rootSemitone, st.scaleMode, st.octaveOffset, st.customScale, st.notation)[degreeIndex];
  setActiveHarmonicRootMidi(degree?.rootMidi ?? null, 'manual');
  setActiveChordContext(st.accompaniment > 0 ? degree?.triadMidi ?? null : null, 'manual');
}

subscribe((st, keys) => {
  if (heldDegrees.size > 0 && keys.some(key =>
    ['accompaniment', 'rootSemitone', 'scaleMode', 'customScale', 'octaveOffset'].includes(key)
  )) updateManualHarmonicRoot();
});

function fireAccompanimentEvent(degreeIndex, eventObj, when, durationSec, isProgression = false) {
  const st = getState();
  const preset = getActivePreset();

  const panelSpread = [0, 0.006, 0.011, 0.016][st.humanize || 0] || 0;
  const effectiveSpread = Math.max(eventObj.spreadSec || 0, panelSpread);
  const effectiveHumanize = effectiveSpread > 0 ? Math.max(1, st.humanize || 1) : 0;

  const handle = startHumanizedVoiceGroup(eventObj.notes, {
    preset,
    when,
    duration: durationSec,
    velocity: eventObj.vel || 0.9,
    humanize: effectiveHumanize,
    customSpreadSec: effectiveSpread,
    strumDirection: eventObj.strumDirection
  });

  if (!isProgression) {
    const now = ensureAudioUnlocked().currentTime;
    for (const voice of manualVoices) {
      if (voice.handle.endsAt <= now) manualVoices.delete(voice);
    }
    manualVoices.add({ degreeIndex, handle, when });
  }

  if (looperRecordHook) {
    looperRecordHook({
      degreeIndex,
      isProgression,
      notes: eventObj.notes,
      presetId: preset.id,
      humanize: effectiveHumanize,
      velocity: eventObj.vel || 0.9,
      when,
      duration: durationSec
    });
  }
  return handle;
}

function markFiredStep(entry, stepIndex, when, scheduledTime = when) {
  entry.lastFiredStep = stepIndex;
  entry.lastFiredTime = when;
  entry.firedStepTimes?.set(stepIndex, scheduledTime);
}

function scheduleDegree(degree, entry, patId, stepIndex, stepAudioTime, stepDur, barInCycle, isProgression = false) {
  // El lookahead puede haber programado varios pasos para esta misma pulsación.
  const lastFiredTime = entry.firedStepTimes?.get(stepIndex)
    ?? (entry.lastFiredStep === stepIndex ? entry.lastFiredTime : undefined);
  if (lastFiredTime !== undefined && Math.abs(stepAudioTime - lastFiredTime) < stepDur * 0.85) {
    return null;
  }
  const ev = buildPatternGrid(patId, degree, barInCycle)[stepIndex];
  if (!ev) return null;

  markFiredStep(entry, stepIndex, stepAudioTime);
  if (isProgression || entry === Array.from(heldDegrees.values()).at(-1)) {
    setActiveHarmonicRootMidi(degree.rootMidi, isProgression ? 'progression' : 'manual');
  }
  return fireAccompanimentEvent(degree.degreeIndex, ev, stepAudioTime, Math.max(0.06, ev.durSteps * stepDur), isProgression);
}

function getSwungStepTime(stepIndex, stepTime, stepDur, drumPlaying) {
  return stepTime + (drumPlaying ? getDrumSwingDelay(stepIndex, stepDur, getActiveDrumSwing()) : 0);
}

/**
 * El reloj maestro cambia este grado antes de programar el paso 0.
 * En una parada, stepTime es null y se cancelan también las voces ya programadas.
 */
export function setProgressionAccompanimentDegree(degreeIndex, stepTime = null) {
  if (degreeIndex !== null && (heldDegrees.size > 0 || manualVoices.size > 0)) {
    stopAllAccompaniment();
  }
  if (progressionDegree !== null) {
    looperReleaseHook?.(progressionDegree, stepTime, true);
  }
  const now = stepTime !== null && progressionVoices.size > 0 ? ensureAudioUnlocked().currentTime : null;
  for (const voice of progressionVoices) {
    if (stepTime === null) voice.stop(null, true);
    if (stepTime === null || voice.endsAt <= now) progressionVoices.delete(voice);
  }
  progressionDegree = degreeIndex;
  progressionEntry = degreeIndex === null ? null : { lastFiredStep: -1, lastFiredTime: 0 };
  if (degreeIndex === null) setActiveHarmonicRootMidi(null, 'progression');
}

/**
 * Llamado por el reloj maestro (clock-looper.js) en cada semicorchea (step 0..15)
 */
export function onMasterClockStep(step16, stepTime, absStepIndex = null) {
  stopStandaloneClock();

  const st = getState();
  if (!st.accompaniment || st.accompaniment <= 0) return;
  const hasProgression = st.progressionPlaying && progressionDegree !== null;
  if (st.progressionPlaying ? !hasProgression : heldDegrees.size === 0) return;

  const stepDur = getStepDurationSec();
  const patId = getActivePatternId();
  const step = step16 % 16;
  const barInCycle = Math.floor((absStepIndex ?? 0) / 16) % 4;
  const when = getSwungStepTime(step, stepTime, stepDur, st.drumPlaying);

  if (hasProgression) {
    const degrees = getDiatonicDegrees(st.rootSemitone, st.scaleMode, st.progressionOctave, st.customScale, st.notation);
    const voice = scheduleDegree(degrees[progressionDegree], progressionEntry, patId, step, when, stepDur, barInCycle, true);
    if (voice) progressionVoices.add(voice);
  } else {
    scheduleHeldDegrees(st, patId, step, when, stepDur, barInCycle);
  }
}

function scheduleHeldDegrees(st, patId, step, when, stepDur, barInCycle) {
  const degrees = getDiatonicDegrees(st.rootSemitone, st.scaleMode, st.octaveOffset, st.customScale, st.notation);
  for (const [degreeIndex, entry] of heldDegrees) {
    if (degrees[degreeIndex]) scheduleDegree(degrees[degreeIndex], entry, patId, step, when, stepDur, barInCycle);
  }
}

function startStandaloneClockFromZero() {
  stopStandaloneClock();
  const ctx = ensureAudioUnlocked();
  const stepDur = getStepDurationSec();
  standaloneStep = 0;
  standaloneLastStepTime = ctx.currentTime;

  onStandaloneStep(0, ctx.currentTime);

  standaloneTimer = setInterval(() => {
    if (heldDegrees.size === 0 || getState().accompaniment === 0) {
      stopStandaloneClock();
      return;
    }
    standaloneStep++;
    standaloneLastStepTime = ctx.currentTime;
    onStandaloneStep(standaloneStep, ctx.currentTime);
  }, stepDur * 1000);
}

function stopStandaloneClock() {
  if (standaloneTimer) {
    clearInterval(standaloneTimer);
    standaloneTimer = null;
  }
}

function onStandaloneStep(stepIndex, stepAudioTime) {
  const st = getState();
  scheduleHeldDegrees(st, getActivePatternId(), stepIndex % 16, stepAudioTime, getStepDurationSec(),
    Math.floor(stepIndex / 16) % 4);
}

/**
 * ENGANCHE INSTANTÁNEO (Late-Press Catch-Up — REGLAS_NO_ROMPER.md #3)
 */
export function engageAccompanimentKey(degreeIndex, transportInfo = { running: false, currentStep: 0, stepElapsedSec: 0 }) {
  const st = getState();
  if (st.progressionPlaying) return;
  const ctx = ensureAudioUnlocked();
  const now = ctx.currentTime;
  const stepDur = getStepDurationSec();
  const patId = getActivePatternId();

  if (heldDegrees.has(degreeIndex)) {
    releaseAccompanimentKey(degreeIndex);
  }

  const entry = {
    lastFiredStep: -1,
    lastFiredTime: 0,
    firedStepTimes: new Map()
  };
  heldDegrees.set(degreeIndex, entry);

  const degrees = getDiatonicDegrees(st.rootSemitone, st.scaleMode, st.octaveOffset, st.customScale, st.notation);
  const deg = degrees[degreeIndex] || degrees[0];
  setActiveHarmonicRootMidi(deg.rootMidi, 'manual');
  setActiveChordContext(deg.triadMidi, 'manual');

  const upcoming = transportInfo.running ? (transportInfo.upcomingSteps ?? []).filter(s => s.time > now) : [];
  const nextStep = upcoming[0];
  const earlyStep = nextStep && nextStep.time - now <= EARLY_PRESS_SEC ? nextStep : null;
  const isTransportRunning = transportInfo.running || standaloneTimer !== null;
  const absStep = earlyStep?.absStepIndex ?? (transportInfo.running
    ? transportInfo.absStepIndex ?? transportInfo.currentStep
    : standaloneTimer === null ? 0 : standaloneStep);
  const barInCycle = Math.floor(absStep / 16) % 4;
  const grid = buildPatternGrid(patId, deg, barInCycle);

  if (!isTransportRunning) {
    startStandaloneClockFromZero();
    if (st.keyStrike && st.playMode === 'chord') {
      const step0 = grid[0];
      if (step0 && step0.notes.length === 1) {
        const extraNotes = deg.triadMidi.filter(n => !step0.notes.includes(n));
        if (extraNotes.length > 0) {
          fireAccompanimentEvent(degreeIndex, {
            notes: extraNotes,
            durSteps: 2.0,
            vel: 0.76,
            spreadSec: 0.008
          }, now, stepDur * 2.0);
        }
      }
    }
    if (debugDeltaHook) debugDeltaHook(0);
    return;
  }

  const step = absStep % 16;
  const elapsedSec = earlyStep ? 0 : Math.max(0, transportInfo.running
    ? transportInfo.stepElapsedSec || 0
    : now - standaloneLastStepTime);
  debugDeltaHook?.(Math.round(elapsedSec * 1000));

  const stepProgress01 = Math.min(1, elapsedSec / stepDur);
  const resolved = earlyStep ? null : resolveActiveStepEvent(grid, step, stepProgress01);
  const event = earlyStep ? grid[step] : resolved?.event;
  const stepTime = earlyStep?.time ?? now - elapsedSec;
  const swungTime = getSwungStepTime(step, stepTime, stepDur, st.drumPlaying);
  const when = earlyStep && (!st.keyStrike || swungTime - now <= EARLY_PRESS_SEC) ? swungTime : now;

  if (event) {
    const duration = earlyStep ? Math.max(0.06, event.durSteps * stepDur)
      : Math.max(0.08, resolved.remainingSteps * stepDur);
    fireAccompanimentEvent(degreeIndex, event, when, duration);
    markFiredStep(entry, step, when, swungTime);
  }

  if (st.keyStrike && st.playMode === 'chord' && (event?.notes.length ?? 0) < 3) {
    const notes = deg.triadMidi.filter(note => !event?.notes.includes(note));
    if (notes.length > 0) {
      let duration = (event ? 1.8 : 1.6) * stepDur;
      for (let offset = 1; offset <= 16; offset++) {
        const following = absStep + offset;
        const time = upcoming.find(s => s.absStepIndex === following)?.time
          ?? stepTime + offset * stepDur;
        if (time - now >= duration) break;
        const followingStep = following % 16;
        const followingBar = Math.floor(following / 16) % 4;
        const followingGrid = followingBar === barInCycle ? grid : buildPatternGrid(patId, deg, followingBar);
        const nextAttack = getSwungStepTime(followingStep, time, stepDur, st.drumPlaying);
        if (followingGrid[followingStep] && nextAttack > now) {
          duration = Math.min(duration, nextAttack - now);
          break;
        }
      }
      fireAccompanimentEvent(degreeIndex, { notes, vel: 0.75, spreadSec: 0.008 }, now, duration);
      if (!event) markFiredStep(entry, step, now, swungTime);
    }
  }

  for (const stepInfo of earlyStep ? upcoming.slice(1) : upcoming) {
    const stepIndex = stepInfo.absStepIndex % 16;
    const when = getSwungStepTime(stepIndex, stepInfo.time, stepDur, st.drumPlaying);
    const bar = Math.floor(stepInfo.absStepIndex / 16) % 4;
    scheduleDegree(deg, entry, patId, stepIndex, when, stepDur, bar);
  }
}

export function releaseAccompanimentKey(degreeIndex) {
  if (!heldDegrees.has(degreeIndex)) return;

  const now = ensureAudioUnlocked().currentTime;
  for (const voice of manualVoices) {
    if (voice.handle.endsAt <= now) {
      manualVoices.delete(voice);
    } else if (voice.degreeIndex === degreeIndex && voice.when > now) {
      voice.handle.stop(null, true);
      manualVoices.delete(voice);
    }
  }

  // Las voces que ya empezaron conservan su releaseGain programado.
  heldDegrees.delete(degreeIndex);
  updateManualHarmonicRoot();

  if (looperReleaseHook) {
    looperReleaseHook(degreeIndex);
  }

  if (heldDegrees.size === 0) {
    stopStandaloneClock();
  }
}

export function stopAllAccompaniment() {
  for (const degreeIndex of heldDegrees.keys()) releaseAccompanimentKey(degreeIndex);
  for (const voice of manualVoices) voice.handle.stop(null, true);
  manualVoices.clear();
  stopStandaloneClock();
}

/**
 * Preescucha de 1 solo compás (Play-once) para la pestaña ACOMPAÑAMIENTOS (50) del Configurador
 */
let previewAccompTimer = null;
let previewAccompVoices = [];
let previewAccompCallback = null;
let previewAccompId = null;

export function stopAccompanimentPreview() {
  if (previewAccompTimer) {
    clearTimeout(previewAccompTimer);
    previewAccompTimer = null;
  }
  previewAccompVoices.forEach(v => {
    try { v.stop(null, true); } catch (_) {}
  });
  previewAccompVoices = [];
  const prevId = previewAccompId;
  previewAccompId = null;
  if (previewAccompCallback) {
    const cb = previewAccompCallback;
    previewAccompCallback = null;
    cb(prevId, false);
  }
}

export function playAccompanimentPreviewOnce(patternId, onStatusChange) {
  stopAccompanimentPreview();
  const ctx = ensureAudioUnlocked();
  const st = getState();
  const preset = getActivePreset();
  const degrees = getDiatonicDegrees(st.rootSemitone, st.scaleMode, st.octaveOffset, st.customScale, st.notation);
  const tonicDeg = degrees[0];
  const grid = buildPatternGrid(patternId, tonicDeg);
  const stepDur = getStepDurationSec();

  previewAccompId = patternId;
  previewAccompCallback = onStatusChange;
  if (onStatusChange) onStatusChange(patternId, true);

  const startAt = ctx.currentTime + 0.025;
  for (let s = 0; s < 16; s++) {
    const ev = grid[s];
    if (!ev) continue;
    const when = startAt + s * stepDur;
    const durSec = Math.max(0.06, ev.durSteps * stepDur);
    const v = startHumanizedVoiceGroup(ev.notes, {
      preset,
      when,
      duration: durSec,
      velocity: ev.vel || 0.9,
      humanize: ev.spreadSec > 0 ? 1 : 0,
      customSpreadSec: ev.spreadSec || 0,
      strumDirection: ev.strumDirection
    });
    previewAccompVoices.push(v);
  }

  const totalBarMs = Math.ceil(16 * stepDur * 1000) + 180;
  previewAccompTimer = setTimeout(() => {
    stopAccompanimentPreview();
  }, totalBarMs);

  return true;
}
