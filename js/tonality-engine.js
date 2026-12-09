const MAJOR_INTERVALS = [0, 2, 4, 5, 7, 9, 11];
const KK_MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const KK_MINOR = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
const RMS_FLOOR = 0.004;
const SIGMA = 0.24;

const pitchClass = midi => ((midi % 12) + 12) % 12;
const gaussian = distance => Math.exp(-0.5 * (distance / SIGMA) ** 2);

export function detectPitchYIN(buffer, sampleRate) {
  if (!buffer.length) return null;
  let sumSquares = 0;
  for (const value of buffer) sumSquares += value * value;
  const rms = Math.sqrt(sumSquares / buffer.length);
  if (rms < RMS_FLOOR) return null;

  const factor = Math.max(1, Math.round(sampleRate / 12000));
  const rate = sampleRate / factor;
  const workLength = Math.floor(buffer.length / factor);
  const minTau = Math.max(2, Math.floor(rate / 850));
  const maxTau = Math.min(Math.floor(rate / 65), Math.floor(workLength / 3));
  if (maxTau < minTau) return null;

  const work = new Float32Array(Math.min(workLength, maxTau * 3));
  const offset = (workLength - work.length) * factor;
  for (let i = 0; i < work.length; i++) {
    let sum = 0;
    for (let j = 0; j < factor; j++) sum += buffer[offset + i * factor + j];
    work[i] = sum / factor;
  }

  // Extra lags let the parabola straddle a fractional period at the low limit.
  const differences = new Float64Array(maxTau + 3);
  const yin = new Float64Array(differences.length);
  const comparisonLength = work.length - maxTau - 2;
  let runningSum = 0;
  for (let tau = 1; tau < differences.length; tau++) {
    let diff = 0;
    for (let i = 0; i < comparisonLength; i++) {
      const delta = work[i] - work[i + tau];
      diff += delta * delta;
    }
    differences[tau] = diff;
    runningSum += diff;
    yin[tau] = runningSum > 0 ? diff * tau / runningSum : 1;
  }

  const threshold = 0.16;
  search:
  for (let tau = minTau; tau <= maxTau; tau++) {
    if (yin[tau] >= threshold) continue;
    while (tau <= maxTau && yin[tau + 1] < yin[tau]) tau++;
    if (yin[tau + 1] < yin[tau]) return null;
    const before = differences[tau - 1];
    const after = differences[tau + 1];
    const curvature = before - 2 * differences[tau] + after;
    const correction = curvature > 0 ? (before - after) / (2 * curvature) : 0;
    const freq = rate / (tau + correction);
    // Allow sub-sample interpolation error at the endpoints while keeping the result in range.
    if (freq < 65 * 0.999 || freq > 850 * 1.001) return null;
    // A short period can explain a pure high tone as well as its in-range multiple.
    // A formant alone leaves residual energy from the vocal fundamental.
    const residual = differences[tau] - 0.5 * curvature * correction ** 2;
    const tolerance = 0.001 * rms ** 2 * comparisonLength;
    for (let shortTau = 2; shortTau < minTau; shortTau++) {
      const center = differences[shortTau];
      const left = differences[shortTau - 1];
      const right = differences[shortTau + 1];
      if (center > left || center >= right) continue;
      const shortResidual = center - (left - right) ** 2 / (8 * (left - 2 * center + right));
      if (shortResidual <= tolerance) return null;
      if (0.8 * shortResidual <= residual + tolerance) continue search;
    }
    return { freq: Math.max(65, Math.min(850, freq)), clarity: 1 - yin[tau], rms };
  }
  return null;
}

function emptyAnalysis() {
  return {
    heatLevels: Array(12).fill(0),
    normPercentages: Array(12).fill(0),
    tuningOffsetCents: 0,
    topPair: null,
    secondPair: null,
    margin: 0,
    voicedFrames: 0
  };
}

function smoothPitch(samples, index) {
  const { timestamp, midiFloat } = samples[index];
  const pitches = [midiFloat];
  for (let i = Math.max(0, index - 2); i <= Math.min(samples.length - 1, index + 2); i++) {
    if (i !== index && Math.abs(samples[i].timestamp - timestamp) <= 220) {
      pitches.push(samples[i].midiFloat);
    }
  }
  if (pitches.length < 2) return null;
  pitches.sort((a, b) => a - b);
  const midpoint = (pitches.length - 1) / 2;
  const median = (pitches[Math.floor(midpoint)] + pitches[Math.ceil(midpoint)]) / 2;
  return Math.abs(midiFloat - median) > 0.65 ? null : median;
}

function stableFrames(samples, p90) {
  const smoothed = samples.map((sample, index) => {
    const midi = smoothPitch(samples, index);
    return midi === null ? null : { ...sample, midi };
  });
  const stable = [];
  for (let i = 0; i < smoothed.length; i++) {
    if (smoothed[i] === null) continue;
    const { timestamp, midi, clarity, rms } = smoothed[i];
    const prev = smoothed[i - 1];
    const next = smoothed[i + 1];
    const prevStep = prev && timestamp - prev.timestamp <= 140 ? Math.abs(midi - prev.midi) : Infinity;
    const nextStep = next && next.timestamp - timestamp <= 140 ? Math.abs(midi - next.midi) : Infinity;
    const step = Math.min(prevStep, nextStep);
    if (step > 0.38) continue;
    const weight = clarity * Math.exp(-((step / 0.25) ** 2)) * (0.4 + 0.6 * Math.min(1, rms / (p90 || 0.01)));
    if (weight > 0) stable.push({ timestamp, midi, weight });
  }
  return stable;
}

function estimateTuning(frames) {
  const totalWeight = frames.reduce((sum, frame) => sum + frame.weight, 0);
  let bestDelta = 0;
  let bestScore = -Infinity;
  for (let cents = -40; cents <= 40; cents += 5) {
    const delta = cents / 100;
    let fit = 0;
    for (const { midi, weight } of frames) {
      const shifted = midi - delta;
      fit += weight * gaussian(shifted - Math.round(shifted));
    }
    const score = fit / totalWeight - 0.06 * (delta / 0.5) ** 2;
    if (score > bestScore) {
      bestScore = score;
      bestDelta = delta;
    }
  }
  return bestDelta;
}

function cadenceNotes(frames, delta) {
  const notes = [];
  let note = { start: frames[0].timestamp, end: frames[0].timestamp, meanMidi: frames[0].midi, count: 1 };
  const saveNote = () => {
    if (note.count >= 2 && (note.end - note.start >= 80 || note.count >= 3)) {
      notes.push(pitchClass(Math.round(note.meanMidi - delta)));
    }
  };
  for (let i = 1; i < frames.length; i++) {
    const { timestamp, midi } = frames[i];
    if (timestamp - note.end <= 160 && Math.abs(midi - note.meanMidi) <= 0.6) {
      note.end = timestamp;
      note.count++;
      note.meanMidi += (midi - note.meanMidi) / note.count;
    } else {
      saveNote();
      note = { start: timestamp, end: timestamp, meanMidi: midi, count: 1 };
    }
  }
  saveNote();
  return notes;
}

function pearson(histogram, profile, root) {
  const histMean = 1 / 12;
  const profileMean = profile.reduce((sum, value) => sum + value, 0) / 12;
  let covariance = 0;
  let histVariance = 0;
  let profileVariance = 0;
  for (let i = 0; i < 12; i++) {
    const histDiff = histogram[(root + i) % 12] - histMean;
    const profileDiff = profile[i] - profileMean;
    covariance += histDiff * profileDiff;
    histVariance += histDiff ** 2;
    profileVariance += profileDiff ** 2;
  }
  const denominator = Math.sqrt(histVariance * profileVariance);
  return denominator > 0 ? covariance / denominator : 0;
}

function modeScore(histogram, profile, root, dia, notes, third) {
  let score = 0.65 * pearson(histogram, profile, root) + 0.35 * dia;
  if (notes.length >= 2) {
    if (notes.at(-1) === root) score += 0.14;
    const firstInterval = pitchClass(notes[0] - root);
    if (firstInterval === 0) score += 0.05;
    if (firstInterval === third || firstInterval === 7) score += 0.02;
  }
  return score;
}

export function analyzePitchSamples(samples) {
  if (samples.length < 4) return emptyAnalysis();

  const rmsValues = samples.map(sample => sample.rms).sort((a, b) => a - b);
  const percentileIndex = (rmsValues.length - 1) * 0.9;
  const lowerIndex = Math.floor(percentileIndex);
  const lowerRms = rmsValues[lowerIndex];
  const upperRms = rmsValues[Math.ceil(percentileIndex)];
  const p90 = lowerRms + (upperRms - lowerRms) * (percentileIndex - lowerIndex);
  const gate = Math.max(RMS_FLOOR, p90 * 0.18);
  const audible = samples.filter(sample => sample.rms >= gate).sort((a, b) => a.timestamp - b.timestamp);
  const frames = stableFrames(audible, p90);
  if (frames.length < 4) return emptyAnalysis();

  const bestDelta = estimateTuning(frames);
  const energies = new Float32Array(12);
  for (const { midi, weight } of frames) {
    const shifted = midi - bestDelta;
    const center = Math.round(shifted);
    for (let offset = -1; offset <= 1; offset++) {
      const bin = center + offset;
      energies[pitchClass(bin)] += weight * gaussian(shifted - bin);
    }
  }
  const maxEnergy = Math.max(...energies);
  const ratios = Array.from(energies, energy => energy / maxEnergy);
  const normPercentages = ratios.map(ratio => Math.round(ratio * 100));
  const heatLevels = ratios.map((ratio, pc) => {
    // Gaussian tails below the display precision contribute to scoring only.
    if (normPercentages[pc] === 0) return 0;
    if (ratio < 0.16) return 1;
    if (ratio < 0.34) return 2;
    if (ratio < 0.65) return 3;
    return 4;
  });

  const totalEnergy = energies.reduce((sum, energy) => sum + energy, 0);
  const normH = Array.from(energies, energy => energy / totalEnergy);
  const notes = cadenceNotes(frames, bestDelta);
  const pairs = normH.map((_, majorRoot) => {
    const minorRoot = (majorRoot + 9) % 12;
    const inScale = MAJOR_INTERVALS.reduce((sum, interval) => sum + normH[(majorRoot + interval) % 12], 0);
    const dia = inScale * 2 - 1;
    const majorScore = modeScore(normH, KK_MAJOR, majorRoot, dia, notes, 4);
    const minorScore = modeScore(normH, KK_MINOR, minorRoot, dia, notes, 3);
    const major = majorScore >= minorScore;
    return {
      majorRoot,
      minorRoot,
      mode: major ? 'M' : 'm',
      preferredRoot: major ? majorRoot : minorRoot,
      score: Math.max(majorScore, minorScore)
    };
  }).sort((a, b) => b.score - a.score);
  const [topPair, secondPair] = pairs;

  return {
    energies,
    heatLevels,
    normPercentages,
    tuningOffsetCents: Math.round(bestDelta * 100),
    topPair,
    secondPair,
    margin: topPair.score - secondPair.score,
    voicedFrames: frames.length
  };
}
