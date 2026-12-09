const VOICE_FILTER_PRESETS = [
  { bleedStrength: 0, noiseStrength: 0, minGain: 1, roomDecay: 0, highpassHz: 40, deMudDb: 0, presenceDb: 0, lowpassHz: 20000, highBleedBoost: 1 },
  { bleedStrength: 1.0, noiseStrength: 0.70, minGain: 0.20, roomDecay: 0.48, highpassHz: 95, deMudDb: -2, presenceDb: 1.0, lowpassHz: 7500, highBleedBoost: 1.6 },
  { bleedStrength: 1.85, noiseStrength: 1.10, minGain: 0.06, roomDecay: 0.58, highpassHz: 135, deMudDb: -3.5, presenceDb: 0.5, lowpassHz: 4800, highBleedBoost: 2.8 },
  { bleedStrength: 3.10, noiseStrength: 1.65, minGain: 0.015, roomDecay: 0.68, highpassHz: 175, deMudDb: -5, presenceDb: 0, lowpassHz: 3100, highBleedBoost: 4.8 }
];

export function getVoiceFilterPreset(level) {
  const preset = Number.isInteger(level) ? VOICE_FILTER_PRESETS[level] : null;
  return { ...(preset ?? VOICE_FILTER_PRESETS[0]) };
}

export const COUNT_IN_MAX_LAG_MS = 340;

export function measureAcousticLagFromCountIn(countInVoiceSamples, clickOffsetsSamples, sampleRate) {
  const missed = confidence => ({ detected: false, lagMs: null, offsetMs: null, bleedDetected: false, confidence });
  if (!countInVoiceSamples || clickOffsetsSamples?.length !== 4 || !Number.isFinite(sampleRate) || sampleRate <= 0) return missed(0);
  for (const offset of clickOffsetsSamples) {
    if (!Number.isInteger(offset) || offset < 0) return missed(0);
  }

  const firstLagMs = 15;
  const scores = new Float64Array(COUNT_IN_MAX_LAG_MS - firstLagMs + 1);
  const halfWindow = sampleRate / 2000;
  let length = 0;
  let peak = 0;
  let peakIndex = 0;
  let weakestClick = 0;
  let lagMs = null;
  for (let lag = firstLagMs; lag <= COUNT_IN_MAX_LAG_MS; lag++) {
    const lagSamples = lag * sampleRate / 1000;
    let score = 0;
    let weakest = Infinity;
    for (const offset of clickOffsetsSamples) {
      const start = Math.round(offset + lagSamples - halfWindow);
      const end = Math.round(offset + lagSamples + halfWindow);
      if (start < 1 || end <= start || end > countInVoiceSamples.length) {
        score = -1;
        break;
      }
      let attack = 0;
      for (let i = start; i < end; i++) attack += Math.abs(countInVoiceSamples[i] - countInVoiceSamples[i - 1]);
      attack /= end - start;
      score += attack;
      weakest = Math.min(weakest, attack);
    }
    if (score < 0) continue;
    scores[length++] = score;
    if (score > peak) {
      peak = score;
      peakIndex = length - 1;
      weakestClick = weakest;
      lagMs = lag;
    }
  }
  const ranked = scores.slice(0, length).sort();
  const background = ranked[Math.floor(ranked.length / 2)] ?? 0;
  const confidence = peak / Math.max(1e-9, background);
  if (lagMs === null || peak < 0.001 || confidence < 3.2 || weakestClick < Math.max(0.0001, background * 0.375)) {
    return missed(confidence);
  }
  // El clic de la claqueta sube durante 2 ms. Buscar el ataque junto al máximo evita sumar esa rampa a la latencia.
  const onset = background + 0.28 * (peak - background);
  for (let i = peakIndex - 1; i >= Math.max(0, peakIndex - 2) && scores[i] >= onset; i--) lagMs--;
  return { detected: true, lagMs, offsetMs: -lagMs, bleedDetected: true, confidence };
}

function createFft(size, inverse = false) {
  const reversed = new Uint16Array(size);
  for (let i = 1; i < size; i++) reversed[i] = (reversed[i >> 1] >> 1) | ((i & 1) * (size >> 1));
  const cos = new Float64Array(size / 2);
  const sin = new Float64Array(size / 2);
  for (let k = 0; k < cos.length; k++) {
    const phase = 2 * Math.PI * k / size;
    cos[k] = Math.cos(phase);
    sin[k] = (inverse ? 1 : -1) * Math.sin(phase);
  }

  return (real, imag) => {
    for (let i = 0; i < size; i++) {
      const j = reversed[i];
      if (j <= i) continue;
      const r = real[i];
      const q = imag[i];
      real[i] = real[j];
      imag[i] = imag[j];
      real[j] = r;
      imag[j] = q;
    }
    const sign = inverse ? 1 : -1;
    for (let i = 0; i < size; i += 4) {
      const r0 = real[i] + real[i + 1];
      const r1 = real[i] - real[i + 1];
      const r2 = real[i + 2] + real[i + 3];
      const r3 = real[i + 2] - real[i + 3];
      const q0 = imag[i] + imag[i + 1];
      const q1 = imag[i] - imag[i + 1];
      const q2 = imag[i + 2] + imag[i + 3];
      const q3 = imag[i + 2] - imag[i + 3];
      real[i] = r0 + r2;
      real[i + 1] = r1 - sign * q3;
      real[i + 2] = r0 - r2;
      real[i + 3] = r1 + sign * q3;
      imag[i] = q0 + q2;
      imag[i + 1] = q1 + sign * r3;
      imag[i + 2] = q0 - q2;
      imag[i + 3] = q1 - sign * r3;
    }
    for (let span = 8; span <= size; span *= 2) {
      const half = span / 2;
      const stride = size / span;
      for (let start = 0; start < size; start += span) {
        for (let j = 0; j < half; j++) {
          const k = j * stride;
          const a = start + j;
          const b = a + half;
          const r = cos[k] * real[b] - sin[k] * imag[b];
          const q = cos[k] * imag[b] + sin[k] * real[b];
          real[b] = real[a] - r;
          imag[b] = imag[a] - q;
          real[a] += r;
          imag[a] += q;
        }
      }
    }
  };
}

function createRealInverse(size) {
  const half = size / 2;
  const fft = createFft(half, true);
  const cos = Float64Array.from({ length: half }, (_, i) => Math.cos(2 * Math.PI * i / size));
  const sin = Float64Array.from({ length: half }, (_, i) => Math.sin(2 * Math.PI * i / size));
  return (real, imag, even, odd) => {
    // Los espectros de las muestras pares e impares caben en una IFFT de la mitad del tamaño.
    for (let k = 0; k < half; k++) {
      const opposite = half - k;
      const deltaReal = real[k] - real[opposite];
      const deltaImag = imag[k] + imag[opposite];
      even[k] = real[k] + real[opposite] - cos[k] * deltaImag - sin[k] * deltaReal;
      odd[k] = imag[k] - imag[opposite] + cos[k] * deltaReal - sin[k] * deltaImag;
    }
    fft(even, odd);
  };
}

// Los histogramas logarítmicos estiman percentiles sin ordenar la potencia de cada banda.
const HISTOGRAM_BINS = 256;
const HISTOGRAM_ZERO = 192;
const HISTOGRAM_STEPS_PER_OCTAVE = 6;
const histogramSample = new Float32Array(1);
const histogramBits = new Uint32Array(histogramSample.buffer);
const histogramMantissa = Uint8Array.from({ length: 256 }, (_, i) =>
  Math.floor(Math.log2(1 + i / 256) * HISTOGRAM_STEPS_PER_OCTAVE));

function addPower(histogram, bin, power) {
  histogramSample[0] = power;
  const bits = histogramBits[0];
  const exponent = (bits >>> 23) - 127;
  const step = exponent * HISTOGRAM_STEPS_PER_OCTAVE + HISTOGRAM_ZERO + histogramMantissa[(bits >>> 15) & 255];
  histogram[bin * HISTOGRAM_BINS + Math.max(0, Math.min(HISTOGRAM_BINS - 1, step))]++;
}

function readPowerPercentile(histogram, bin, count, percentile) {
  if (!count) return 0;
  let remaining = Math.ceil(count * percentile);
  const offset = bin * HISTOGRAM_BINS;
  for (let step = 0; step < HISTOGRAM_BINS; step++) {
    remaining -= histogram[offset + step];
    if (remaining <= 0) return step === 0 ? 0 : 2 ** ((step + 0.5 - HISTOGRAM_ZERO) / HISTOGRAM_STEPS_PER_OCTAVE);
  }
  return 0;
}

const FDAF_MIX = [0, 0.65, 0.90, 1];
const HPSS_STRENGTH = [0, 0.22, 0.55, 0.85];
const DECISION_ALPHA = 0.90;
const LEAKAGE = 0.0004;
// Protege las potencias Float32 frente a muestras que desbordarían al elevar sus espectros al cuadrado.
const MAX_INPUT_AMPLITUDE = 1e15;

function median5(a, b, c, d, e) {
  let temp;
  if (a > b) { temp = a; a = b; b = temp; }
  if (d > e) { temp = d; d = e; e = temp; }
  if (a > d) d = a;
  if (b > e) b = e;
  if (b > c) { temp = b; b = c; c = temp; }
  return Math.max(b, Math.min(c, d));
}

function median7(a, b, c, d, e, f, g) {
  let temp;
  if (a > f) { temp = a; a = f; f = temp; }
  if (a > d) { temp = a; a = d; d = temp; }
  if (b > g) { temp = b; b = g; g = temp; }
  if (c > e) { temp = c; c = e; e = temp; }
  if (a > b) b = a;
  if (d > f) { temp = d; d = f; f = temp; }
  if (c > g) { temp = c; c = g; g = temp; }
  if (c > d) d = c;
  if (d > g) d = g;
  if (e > f) e = f;
  if (b > e) { temp = b; b = e; e = temp; }
  return Math.min(e, Math.max(b, d));
}

function exponentialIntegralE1(v) {
  if (v <= 1) {
    // Serie convergente de E1 alrededor de cero, truncada después del sexto término.
    return -0.5772156649 - Math.log(v) + v * (1 + v * (-0.25 + v * (1 / 18 + v * (-1 / 96 + v * (1 / 600 - v / 4320)))));
  }
  // Aproximación racional asintótica de Abramowitz y Stegun, 5.1.56.
  const numerator = (((v + 8.5733287401) * v + 18.059016973) * v + 8.6347608925) * v + 0.2677737343;
  const denominator = (((v + 9.5733223454) * v + 25.6329561486) * v + 21.0996530827) * v + 3.9584969228;
  return Math.exp(-v) * numerator / (v * denominator);
}

const LSA_TABLE_SCALE = 64;
const LSA_LIMIT = 12;
// Quitar la singularidad 1/√v permite interpolar exp(E1(v)/2) con una tabla pequeña y uniforme.
const lsaTable = Float32Array.from({ length: LSA_TABLE_SCALE * LSA_LIMIT + 1 }, (_, index) => {
  const v = index / LSA_TABLE_SCALE;
  return index === 0 ? Math.exp(-0.5772156649 / 2) : Math.sqrt(v) * Math.exp(0.5 * exponentialIntegralE1(v));
});

function lsaGain(wiener, gamma) {
  const v = Math.max(1e-12, wiener * gamma);
  if (v >= LSA_LIMIT) return wiener;
  const position = v * LSA_TABLE_SCALE;
  const index = position | 0;
  const left = lsaTable[index];
  return (left + (position - index) * (lsaTable[index + 1] - left)) * wiener / Math.sqrt(v);
}

export function buildFilteredVoiceSamples(rawVoiceSamples, musicSamples, sampleRate, level, voiceOffsetMs = 0) {
  const preset = getVoiceFilterPreset(level);
  const length = rawVoiceSamples.length;
  if (!preset.noiseStrength || !length || !Number.isFinite(sampleRate) || sampleRate <= 0) return rawVoiceSamples.slice();

  const size = sampleRate > 50000 ? 2048 : sampleRate >= 26000 ? 1024 : 512;
  const hop = Math.min(size * 3 / 4, Math.max(1, Math.round(sampleRate * 0.01375)));
  const lastBin = size / 2;
  const bins = lastBin + 1;
  const firstFrame = hop - size;
  const frames = Math.ceil((length - firstFrame) / hop);
  const offsetMs = Number(voiceOffsetMs);
  const shift = Number.isFinite(offsetMs) ? Math.round(offsetMs * sampleRate / 1000) : 0;
  const readMusic = typeof musicSamples === 'function' ? musicSamples : i => musicSamples?.[i] ?? 0;
  const fft = createFft(size);
  const inverse = createRealInverse(size);
  const hann = Float64Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / size));
  const real = new Float64Array(size);
  const imag = new Float64Array(size);
  const even = new Float64Array(lastBin);
  const odd = new Float64Array(lastBin);
  const inputReal = new Float64Array(4 * bins);
  const inputImag = new Float64Array(4 * bins);
  const inputPower = new Float64Array(4 * bins);
  const weightsReal = new Float64Array(4 * bins);
  const weightsImag = new Float64Array(4 * bins);
  const room = new Float64Array(bins);
  const musicEnergy = new Float64Array(bins);
  const echoEnergy = new Float64Array(bins);
  const roomByFrame = new Float32Array(frames * bins);
  const residReal = new Float32Array(frames * bins);
  const residImag = new Float32Array(frames * bins);
  const residPower = new Float32Array(frames * bins);
  const musicFloors = new Float32Array(frames);
  const ratioHistogram = new Uint32Array(bins * HISTOGRAM_BINS);
  const noiseHistogram = new Uint32Array(bins * HISTOGRAM_BINS);
  const ratioCounts = new Uint32Array(bins);
  const fdafMix = FDAF_MIX[level];
  let noiseCount = 0;

  function analyseFrame(frame, start) {
    // Una FFT compleja contiene las dos FFT reales de voz y referencia.
    for (let i = 0; i < size; i++) {
      const voice = rawVoiceSamples[start + i];
      const music = readMusic(start + i + shift);
      real[i] = Math.abs(voice) <= MAX_INPUT_AMPLITUDE ? voice * hann[i] : 0;
      imag[i] = Math.abs(music) <= MAX_INPUT_AMPLITUDE ? music * hann[i] : 0;
    }
    fft(real, imag);
    const ref0 = (frame & 3) * bins;
    const ref1 = ((frame - 1) & 3) * bins;
    const ref2 = ((frame - 2) & 3) * bins;
    const ref3 = ((frame - 3) & 3) * bins;
    const index = frame * bins;
    const seedTransfer = 0.006 + 0.015 * Math.max(0, 1 - frame / 32);
    let musicPeak = 0;
    for (let k = 0; k < bins; k++) {
      const mirror = (size - k) & (size - 1);
      const yr = 0.5 * (real[k] + real[mirror]);
      const yi = 0.5 * (imag[k] - imag[mirror]);
      const x0r = 0.5 * (imag[k] + imag[mirror]);
      const x0i = 0.5 * (real[mirror] - real[k]);
      const x0Power = x0r * x0r + x0i * x0i;
      inputReal[ref0 + k] = x0r;
      inputImag[ref0 + k] = x0i;
      inputPower[ref0 + k] = x0Power;
      room[k] = x0Power + preset.roomDecay * room[k];
      roomByFrame[index + k] = room[k];
      musicEnergy[k] += room[k];
      musicPeak = Math.max(musicPeak, room[k]);

      const x1 = ref1 + k;
      const x2 = ref2 + k;
      const x3 = ref3 + k;
      const referencePower = x0Power + inputPower[x1] + inputPower[x2] + inputPower[x3];
      let er = yr;
      let ei = yi;
      if (referencePower > 1e-8) {
        const w1 = bins + k;
        const w2 = 2 * bins + k;
        const w3 = 3 * bins + k;
        const x1r = inputReal[x1], x1i = inputImag[x1];
        const x2r = inputReal[x2], x2i = inputImag[x2];
        const x3r = inputReal[x3], x3i = inputImag[x3];
        const echoReal = (weightsReal[k] * x0r - weightsImag[k] * x0i)
          + (weightsReal[w1] * x1r - weightsImag[w1] * x1i)
          + (weightsReal[w2] * x2r - weightsImag[w2] * x2i)
          + (weightsReal[w3] * x3r - weightsImag[w3] * x3i);
        const echoImag = (weightsReal[k] * x0i + weightsImag[k] * x0r)
          + (weightsReal[w1] * x1i + weightsImag[w1] * x1r)
          + (weightsReal[w2] * x2i + weightsImag[w2] * x2r)
          + (weightsReal[w3] * x3i + weightsImag[w3] * x3r);
        er -= fdafMix * echoReal;
        ei -= fdafMix * echoImag;

        const errorReal = yr - echoReal;
        const errorImag = yi - echoImag;
        const errorPower = errorReal * errorReal + errorImag * errorImag;
        const echoPower = echoReal * echoReal + echoImag * echoImag;
        echoEnergy[k] += echoPower;
        // El residuo fuerte frente al eco esperado indica voz simultánea. El suelo permite aprender al arrancar.
        const doubleTalk = Math.min(1, 2 * (echoPower + seedTransfer * referencePower) / (errorPower + 1e-12));
        const mu = (0.50 * doubleTalk * doubleTalk * doubleTalk * doubleTalk) / (referencePower + 1e-7);
        const retain = 1 - LEAKAGE * doubleTalk;
        const updateReal = mu * errorReal;
        const updateImag = mu * errorImag;
        weightsReal[k] = retain * weightsReal[k] + updateReal * x0r + updateImag * x0i;
        weightsImag[k] = retain * weightsImag[k] + updateImag * x0r - updateReal * x0i;
        weightsReal[w1] = retain * weightsReal[w1] + updateReal * x1r + updateImag * x1i;
        weightsImag[w1] = retain * weightsImag[w1] + updateImag * x1r - updateReal * x1i;
        weightsReal[w2] = retain * weightsReal[w2] + updateReal * x2r + updateImag * x2i;
        weightsImag[w2] = retain * weightsImag[w2] + updateImag * x2r - updateReal * x2i;
        weightsReal[w3] = retain * weightsReal[w3] + updateReal * x3r + updateImag * x3i;
        weightsImag[w3] = retain * weightsImag[w3] + updateImag * x3r - updateReal * x3i;
      }
      residReal[index + k] = er;
      residImag[index + k] = ei;
      residPower[index + k] = er * er + ei * ei;
    }
    const musicFloor = Math.max(1e-8, musicPeak * 1e-5);
    musicFloors[frame] = musicFloor;
    // El relleno de los bordes reduciría artificialmente los percentiles.
    if (length >= size && (start < 0 || start + size > length)) return;
    for (let k = 0; k < bins; k++) {
      addPower(noiseHistogram, k, residPower[index + k]);
      if (room[k] > musicFloor) {
        addPower(ratioHistogram, k, residPower[index + k] / room[k]);
        ratioCounts[k]++;
      }
    }
    noiseCount++;
  }
  for (let frame = 0, start = firstFrame; frame < frames; frame++, start += hop) analyseFrame(frame, start);

  const bleed = new Float64Array(bins);
  const noise = new Float64Array(bins);
  const noiseFloor = new Float64Array(bins);
  const lowpass = new Float64Array(bins);
  for (let k = 0; k < bins; k++) {
    const frequency = k * sampleRate / size;
    const blend = Math.max(0, Math.min(1, (frequency - 2600) / 3400));
    const boost = 1 + (preset.highBleedBoost - 1) * blend * blend * (3 - 2 * blend);
    const residualTransfer = readPowerPercentile(ratioHistogram, k, ratioCounts[k], 0.20);
    // Un armónico vocal sobre un lóbulo débil de la referencia no debe inflar la transferencia de sala.
    const coherentTransfer = echoEnergy[k] / (musicEnergy[k] + 1e-12);
    bleed[k] = boost * Math.min(preset.bleedStrength * residualTransfer, coherentTransfer + 0.01);
    noise[k] = readPowerPercentile(noiseHistogram, k, noiseCount, 0.15);
    lowpass[k] = 1 / Math.sqrt(1 + (frequency / preset.lowpassHz) ** 8);
  }
  for (let k = 0; k < bins; k++) {
    // La mediana espectral evita etiquetar armónicos vocales sostenidos como ruido de fondo.
    const broadband = median7(noise[Math.max(0, k - 3)], noise[Math.max(0, k - 2)], noise[Math.max(0, k - 1)],
      noise[k], noise[Math.min(lastBin, k + 1)], noise[Math.min(lastBin, k + 2)], noise[Math.min(lastBin, k + 3)]);
    noiseFloor[k] = preset.noiseStrength * Math.min(noise[k], broadband);
  }

  const previousSnr = new Float64Array(bins);
  const hpssStart = Math.ceil(1800 * size / sampleRate);
  const hpssStrength = HPSS_STRENGTH[level];
  const result = new Float32Array(length);
  const overlap = new Float64Array(hop);
  for (let i = 0; i < size; i++) overlap[i % hop] += hann[i] * hann[i];
  const synthesis = hann.map((value, i) => value / (size * overlap[i % hop]));

  function synthesizeFrame(frame, start) {
    const index = frame * bins;
    const before2 = Math.max(0, frame - 2) * bins;
    const before1 = Math.max(0, frame - 1) * bins;
    const after1 = Math.min(frames - 1, frame + 1) * bins;
    const after2 = Math.min(frames - 1, frame + 2) * bins;
    for (let k = 0; k < bins; k++) {
      const bin = index + k;
      const musicPower = roomByFrame[bin];
      const musicActive = musicPower > musicFloors[frame];
      const unwanted = noiseFloor[k] + (musicActive ? bleed[k] * musicPower : 0);
      const power = residPower[bin];
      const gamma = Math.min(1e6, power / (unwanted + 1e-12));
      const instantaneous = Math.max(0, gamma - 1);
      const xi = Math.max(1e-10, frame === 0 ? instantaneous
        : DECISION_ALPHA * previousSnr[k] + (1 - DECISION_ALPHA) * instantaneous);
      const wiener = xi / (1 + xi);
      const gain = Math.max(preset.minGain, Math.min(1, lsaGain(wiener, gamma)));
      previousSnr[k] = gain * gain * gamma;

      let harmonicGain = 1;
      if (k >= hpssStart && musicActive) {
        // Las medianas de potencia equivalen a usar H² y P² en la máscara armónica.
        const harmonic = median5(residPower[before2 + k], residPower[before1 + k], power,
          residPower[after1 + k], residPower[after2 + k]);
        const percussive = median7(residPower[index + Math.max(0, k - 3)], residPower[index + Math.max(0, k - 2)],
          residPower[bin - 1], power, residPower[index + Math.min(lastBin, k + 1)],
          residPower[index + Math.min(lastBin, k + 2)], residPower[index + Math.min(lastBin, k + 3)]);
        harmonicGain -= hpssStrength * percussive / (harmonic + percussive + 1e-12);
      }
      const binGain = gain * harmonicGain * lowpass[k];
      real[k] = residReal[bin] * binGain;
      imag[k] = residImag[bin] * binGain;
    }
    inverse(real, imag, even, odd);
    const end = Math.min(size, length - start);
    for (let i = Math.max(0, -start); i < end; i++) {
      result[start + i] += (i & 1 ? odd[i >> 1] : even[i >> 1]) * synthesis[i];
    }
  }
  for (let frame = 0, start = firstFrame; frame < frames; frame++, start += hop) synthesizeFrame(frame, start);
  return result;
}

