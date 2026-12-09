import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { delimiter, isAbsolute, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { ACCOMPANIMENT_PATTERNS, buildPatternGrid } from '../js/accompaniment.js';
import { CUSTOM_SCALE_PRESETS, getDegreeTriggerNotes, getDiatonicDegrees } from '../js/theory.js';

const sampleRate = 48000;
const flagshipIds = Array.from({ length: 9 }, (_, id) => id);
const modes = ['eco', 'normal', 'studio'];
const bands = [
  ['Sub', 35, 85], ['Móvil', 110, 240], ['Vocal', 300, 600],
  ['Presencia', 1800, 4500], ['Aire', 7000, 14000]
];
const root = fileURLToPath(new URL('../', import.meta.url));
const testsDir = fileURLToPath(new URL('./', import.meta.url));

function createMeters(sampleRate, bands) {
  const fftSize = 8192;
  const hann = length => Float64Array.from({ length }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / length));
  const window = hann(fftSize);
  const reversed = new Uint16Array(fftSize);
  for (let i = 1; i < fftSize; i++) {
    reversed[i] = (reversed[i >> 1] >> 1) | ((i & 1) * (fftSize >> 1));
  }
  const cos = Float64Array.from({ length: fftSize / 2 }, (_, i) => Math.cos(-2 * Math.PI * i / fftSize));
  const sin = Float64Array.from({ length: fftSize / 2 }, (_, i) => Math.sin(-2 * Math.PI * i / fftSize));
  const real = new Float64Array(fftSize);
  const imag = new Float64Array(fftSize);
  const binBand = Int8Array.from({ length: fftSize / 2 + 1 }, (_, bin) => {
    const hz = bin * sampleRate / fftSize;
    return bands.findIndex(([, from, to]) => hz >= from && hz < to);
  });

  function fft(left, right, offset, taper) {
    for (let i = 0; i < fftSize; i++) {
      const weight = taper[i] ?? 0;
      real[reversed[i]] = (left[offset + i] ?? 0) * weight;
      imag[reversed[i]] = (right?.[offset + i] ?? 0) * weight;
    }
    for (let width = 2; width <= fftSize; width *= 2) {
      const half = width / 2;
      for (let start = 0; start < fftSize; start += width) {
        for (let i = 0; i < half; i++) {
          const a = start + i;
          const b = a + half;
          const k = i * (fftSize / width);
          const re = real[b] * cos[k] - imag[b] * sin[k];
          const im = real[b] * sin[k] + imag[b] * cos[k];
          real[b] = real[a] - re;
          imag[b] = imag[a] - im;
          real[a] += re;
          imag[a] += im;
        }
      }
    }
  }

  // Reconstrucción de picos entre muestras a 4× con interpolación sinc y ventana Blackman.
  const radius = 16;
  const phases = [0.25, 0.5, 0.75].map(phase => {
    const taps = Float64Array.from({ length: radius * 2 }, (_, i) => {
      const x = i - radius + 1 - phase;
      const weight = 0.42 + 0.5 * Math.cos(Math.PI * x / radius) + 0.08 * Math.cos(2 * Math.PI * x / radius);
      return Math.sin(Math.PI * x) / (Math.PI * x) * weight;
    });
    const gain = taps.reduce((sum, tap) => sum + tap, 0);
    return { taps: taps.map(tap => tap / gain), bound: taps.reduce((sum, tap) => sum + Math.abs(tap / gain), 0) };
  });
  const maxBound = Math.max(...phases.map(({ bound }) => bound));
  const db = power => 10 * Math.log10(power);

  function truePeak(samples, peak) {
    const length = samples.length;
    const padded = new Float32Array(length + radius * 2);
    padded.set(samples, radius - 1);
    for (let offset = 0; offset < length; offset += 128) {
      const end = Math.min(offset + 128, length);
      let maxSample = 0;
      for (let i = offset; i < end + radius * 2 - 1; i++) {
        maxSample = Math.max(maxSample, Math.abs(padded[i]));
      }
      // La norma L1 acota el pico interpolado del bloque.
      if (maxSample * maxBound <= peak) continue;
      for (let i = offset; i < end; i++) {
        for (const { taps } of phases) {
          let value = 0;
          for (let j = 0; j < taps.length; j++) value += padded[i + j] * taps[j];
          peak = Math.max(peak, Math.abs(value));
        }
      }
    }
    return peak;
  }

  function measure(channels, start = 0, end = channels[0].length, estimatePitch = false) {
    let power = 0;
    let peak = 0;
    let invalid = 0;
    let clips = 0;
    let fftPower = 0;
    const bandPower = bands.map(() => 0);
    const lowBins = estimatePitch ? new Float64Array(Math.floor(240 * fftSize / sampleRate)) : null;
    for (const pcm of channels) {
      let samplePeak = 0;
      for (let i = 0; i < pcm.length; i++) {
        const value = pcm[i];
        if (!Number.isFinite(value)) {
          invalid++;
          continue;
        }
        const absolute = Math.abs(value);
        samplePeak = Math.max(samplePeak, absolute);
        if (absolute >= 1) clips++;
        if (i >= start && i < end) power += value ** 2;
      }
      peak = Math.max(truePeak(pcm, samplePeak), peak);
    }
    const [left, right] = channels.map(pcm => pcm.subarray(start, end));
    const taper = left.length < fftSize ? hann(left.length) : window;
    const frameCount = Math.max(1, 1 + Math.ceil((left.length - fftSize) / (fftSize / 2)));
    const binNorm = 1 / (fftSize * taper.reduce((sum, weight) => sum + weight ** 2, 0) * channels.length);
    for (let frame = 0; frame < frameCount; frame++) {
      const offset = Math.round(frameCount > 1 ? frame * (left.length - fftSize) / (frameCount - 1) : 0);
      fft(left, right, offset, taper);
      for (let i = 0; i <= fftSize / 2; i++) {
        let power = real[i] ** 2 + imag[i] ** 2;
        // Al empaquetar L+iR, la suma de los bins espejo cancela los términos cruzados.
        if (i !== 0 && i !== fftSize / 2) {
          power += real[fftSize - i] ** 2 + imag[fftSize - i] ** 2;
        }
        const binPower = power * binNorm;
        fftPower += binPower;
        if (binBand[i] >= 0) bandPower[binBand[i]] += binPower;
        if (lowBins && i < lowBins.length) lowBins[i] += binPower;
      }
    }
    let fundamentalHz;
    if (lowBins) {
      let best = Math.ceil(24 * fftSize / sampleRate);
      for (let i = best + 1; i < lowBins.length - 1; i++) {
        if (lowBins[i] > lowBins[best]) best = i;
      }
      // Interpola los tres bins vecinos del máximo en potencia logarítmica.
      const [left, center, right] = Array.from(lowBins.subarray(best - 1, best + 2), db);
      const shift = (left - right) / (2 * (left - 2 * center + right));
      fundamentalHz = (best + shift) * sampleRate / fftSize;
    }
    return {
      peak: db(peak ** 2), rms: db(power / ((end - start) * channels.length)),
      invalid, clips, bands: bandPower.map(value => 100 * value / fftPower),
      bandDb: bandPower.map(value => db(value / frameCount)), fundamentalHz
    };
  }

  return { measure };
}

async function renderInChromium(scenario, sampleRate) {
  const { kind, settings, seconds, start, step, bass, kickAt } = scenario;
  // Cada iframe arranca con un grafo maestro nuevo y la misma secuencia de ruido.
  let seed = 0x20261126;
  Math.random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  const offline = new OfflineAudioContext(2, Math.ceil(seconds * sampleRate), sampleRate);
  // El motor construye el grafo de producción. El desbloqueo interactivo no se usa en el render offline.
  Object.defineProperty(offline, 'resume', { value: () => Promise.resolve() });
  Object.defineProperty(window, 'AudioContext', { value: class { constructor() { return offline; } } });
  Object.defineProperty(window, 'localStorage', { value: undefined });
  const [{ setState, getState }, audio, drums, synth, theory, accompaniment, progression] = await Promise.all([
    import('/js/state.js'), import('/js/audio-core.js'), import('/js/drum-engine.js'),
    import('/js/synth-presets.js'), import('/js/theory.js'), import('/js/accompaniment.js'),
    import('/js/progressions.js')
  ]);
  setState(settings);
  const state = getState();
  const playedNotes = [];
  let firstBassAt;
  if (kind === 'sound') {
    for (const [index, degree] of [0, 2, 4, 5].entries()) {
      synth.startHumanizedVoiceGroup(theory.getDegreeTriggerNotes(degree, state), {
        when: start + index * step, duration: step * 0.92, velocity: 0.95
      });
    }
  } else if (kind === 'sidechain') {
    synth.startHumanizedVoiceGroup([60, 63, 67, 70], { when: start, duration: 1.45, velocity: 0.96 });
    // Un único bombo fuerte del patrón activa el sidechain por la ruta del secuenciador.
    drums.triggerDrumPatternStep(drums.getActiveDrumPattern(), 0, kickAt, null, 0);
  } else {
    const pattern = drums.getActiveDrumPattern();
    let drumPattern = pattern;
    if (bass) {
      const track = pattern.tracks[bass];
      const firstHit = track.search(/[XxG]/);
      firstBassAt = start + step * firstHit;
      if (track[firstHit] === 'x') firstBassAt += drums.getDrumSwingDelay(firstHit, step, pattern.swing);
      drumPattern = { ...pattern, tracks: { [bass]: track } };
    } else if (kind === 'fill') {
      // Un motivo de charles sin swing mantiene la misma fase en los cuatro compases.
      drumPattern = { ...pattern, swing: 0, tracks: { H: pattern.tracks.H } };
    }
    // Para comparar compases muestra a muestra, se aísla el stem del fill de la memoria del compresor.
    const fillOutput = kind === 'fill' ? offline.createGain() : null;
    if (fillOutput) {
      fillOutput.gain.value = 0.75;
      fillOutput.connect(offline.destination);
    }
    synth.setNoteEventObserver(({ notes }) => playedNotes.push(...notes));
    for (let absolute = 0; absolute < 64; absolute++) {
      const time = start + absolute * step;
      progression.onProgressionClockStep(absolute, time);
      drums.triggerDrumPatternStep(drumPattern, absolute % 16, time, fillOutput, absolute);
      accompaniment.onMasterClockStep(absolute % 16, time, absolute);
    }
  }
  const buffer = await offline.startRendering();
  return { buffer, playedNotes, firstBassAt };
}

async function runInChromium(renderCases, sampleRate, bands, createMeters) {
  const { measure } = createMeters(sampleRate, bands);
  const sampleAt = time => Math.round(time * sampleRate);
  const queue = renderCases.entries();
  const energy = (channels, from, to) => {
    let power = 0;
    for (const pcm of channels) {
      for (let i = from; i < to; i++) power += pcm[i] ** 2;
    }
    return power / ((to - from) * channels.length);
  };
  async function renderQueue() {
    for (const [index, scenario] of queue) {
      const frame = document.createElement('iframe');
      frame.src = '/render';
      const loaded = new Promise(resolve => frame.addEventListener('load', resolve, { once: true }));
      document.body.append(frame);
      try {
        await loaded;
        const { buffer, playedNotes, firstBassAt } = await frame.contentWindow.renderCase(scenario, sampleRate);
        if (buffer.sampleRate !== sampleRate || buffer.numberOfChannels !== 2) throw Error('Formato PCM incorrecto');
        const channels = [0, 1].map(channel => new Float32Array(buffer.getChannelData(channel)));
        const { kind, start, end, step, kickAt } = scenario;
        const row = { ...scenario, ...measure(channels, sampleAt(start), sampleAt(end)) };
        if (kind === 'bass') {
          const steady = measure(channels.map(pcm =>
            pcm.subarray(sampleAt(firstBassAt + 0.075), sampleAt(firstBassAt + 0.245))), undefined, undefined, true);
          row.fundamentalHz = steady.fundamentalHz;
          row.steadyMobile = steady.bands[1];
        }
        if (kind === 'beat') {
          row.register = [Math.min(...playedNotes), Math.max(...playedNotes)];
          row.noteCount = playedNotes.length;
        }
        if (kind === 'sidechain') {
          const bandAt = (from, to) => measure(channels.map(pcm =>
            pcm.subarray(sampleAt(kickAt + from), sampleAt(kickAt + to)))).bandDb;
          // Se mide el registro del acorde (300–600 Hz) con el bombo real en la mezcla.
          const before = bandAt(-0.13, -0.04);
          const after = bandAt(0.016, 0.08);
          row.before = before[2];
          row.after = after[2];
          row.kickSubRise = after[0] - before[0];
        }
        if (kind === 'fill') {
          const first = sampleAt(start + 12 * step);
          const length = sampleAt(4 * step);
          const fourth = first + sampleAt(48 * step);
          const a = channels.map(pcm => pcm.subarray(first, first + length));
          const b = channels.map(pcm => pcm.subarray(fourth, fourth + length));
          const residual = a.map((pcm, channel) => pcm.map((value, index) => value - b[channel][index]));
          row.fillDifference = Math.sqrt(energy(residual, 0, length) / energy(a, 0, length));
          const before = measure(a).bands;
          row.fillSpectrum = measure(b).bands.reduce((delta, value, i) => delta + Math.abs(value - before[i]), 0);
        }
        await fetch('/progress', { method: 'POST', body: JSON.stringify({ index, row }) });
      } catch (error) {
        throw new Error(scenario.label + ': ' + error.stack);
      } finally {
        frame.remove();
      }
    }
  }

  try {
    await Promise.all([renderQueue(), renderQueue(), renderQueue()]);
    await fetch('/results', { method: 'POST', body: JSON.stringify({ browser: navigator.userAgent }) });
  } catch (error) {
    await fetch('/results', { method: 'POST', body: JSON.stringify({ error: error.stack }) });
  }
}

function findChromium() {
  const { CHROME_PATH, PROGRAMFILES, 'ProgramFiles(x86)': programFilesX86, LOCALAPPDATA, PATH } = process.env;
  if (CHROME_PATH) return CHROME_PATH;
  const names = process.platform === 'win32'
    ? ['chrome.exe', 'msedge.exe', 'chromium.exe']
    : ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'microsoft-edge-stable'];
  const common = [PROGRAMFILES, programFilesX86, LOCALAPPDATA].filter(Boolean).flatMap(dir => [
    join(dir, 'Google/Chrome/Application/chrome.exe'), join(dir, 'Microsoft/Edge/Application/msedge.exe')
  ]);
  if (process.platform === 'darwin') {
    common.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge');
  }
  const candidates = [...common, ...(PATH ?? '').split(delimiter).filter(Boolean).flatMap(dir => names.map(name => join(dir, name)))];
  const browser = candidates.find(existsSync);
  assert.ok(browser, 'Se necesita Chrome, Chromium o Edge. Usa CHROME_PATH si está en una ruta no estándar.');
  return browser;
}

async function runLab(renderCases) {
  const executable = findChromium();
  const profile = await mkdtemp(join(testsDir, '.spectral-chromium-'));
  let receive;
  const result = new Promise(resolve => { receive = resolve; });
  const page = script => '<!doctype html><meta charset="utf-8"><body><script type="module">' + script + '</script>';
  const controller = page(`(${runInChromium})(${JSON.stringify(renderCases)}, ${sampleRate}, ${JSON.stringify(bands)}, ${createMeters});`);
  const renderer = page(`window.renderCase = ${renderInChromium};`);
  const results = [];
  const server = createServer(async (request, response) => {
    const { method, url } = request;
    try {
      if (method === 'POST' && (url === '/progress' || url === '/results')) {
        request.setEncoding('utf8');
        let body = '';
        for await (const chunk of request) body += chunk;
        const payload = JSON.parse(body);
        if (url === '/progress') {
          results[payload.index] = payload.row;
        } else {
          receive(payload);
        }
        response.writeHead(204).end();
      } else if (method === 'GET' && (url === '/' || url === '/render')) {
        response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(url === '/' ? controller : renderer);
      } else if (method === 'GET' && /^\/js\/[\w/-]+\.js$/.test(url)) {
        const source = await readFile(join(root, url.slice(1)));
        response.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'max-age=300' }).end(source);
      } else {
        response.writeHead(404).end();
      }
    } catch (error) {
      receive({ error: error.stack });
      response.writeHead(500).end();
    }
  });

  let browser;
  let closed;
  let timer;
  let stderr = '';
  try {
    await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${server.address().port}/`;
    const args = [
      '--headless=new', '--disable-gpu', '--disable-background-networking', '--disable-component-update',
      '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows',
      '--disable-sync', '--no-first-run', '--no-default-browser-check', `--user-data-dir=${profile}`
    ];
    if (process.platform === 'linux' && process.getuid() === 0) args.push('--no-sandbox');
    browser = spawn(executable, [...args, url], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    browser.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-4096); });
    closed = new Promise(resolve => browser.once('close', resolve));
    browser.once('error', error => receive({ error: error.message }));
    const payload = await Promise.race([
      result,
      closed.then(code => ({ error: `Chromium terminó con código ${code}.` })),
      new Promise(resolve => { timer = setTimeout(() => resolve({
        error: `Chromium entregó ${results.filter(Boolean).length}/${renderCases.length} renders en 110 s.`
      }), 110000); })
    ]);
    assert.ok(!payload.error, [payload.error, stderr].filter(Boolean).join('\n'));
    return { browser: payload.browser, results };
  } finally {
    clearTimeout(timer);
    if (browser) {
      browser.kill();
      await closed;
    }
    await new Promise(resolve => {
      server.close(resolve);
      server.closeAllConnections();
    });
    const verifiedProfile = await realpath(profile);
    const subpath = relative(await realpath(testsDir), verifiedProfile);
    assert.match(subpath, /^\.spectral-chromium-[\w-]+$/);
    assert.ok(!isAbsolute(subpath));
    await rm(verifiedProfile, { recursive: true, force: true, maxRetries: 15, retryDelay: 100 });
  }
}

function fourBars(label, kind, settings, extra = {}) {
  const start = kind === 'fill' ? 0.125 : 0.128;
  const step = 15 / settings.bpm;
  const end = start + 64 * step;
  return { label, kind, start, end, step, seconds: end + 0.9, settings, ...extra };
}

test('los 50 patrones usan notas de la tríada en acordes y de la escala en frases melódicas', () => {
  const custom = [
    ...CUSTOM_SCALE_PRESETS.map(({ degrees }) => degrees),
    [0, 7, 4, 5, 9, 11, 0].map(semitones => ({ semitones, quality: 'M' })),
    [0, 0, 1, 0, 2, 0, 0].map(semitones => ({ semitones, quality: 'm' })),
    Array.from({ length: 7 }, () => ({ semitones: 0, quality: 'M' }))
  ];
  for (let rootSemitone = 0; rootSemitone < 12; rootSemitone++) {
    for (const [scaleMode, customScale] of [['M'], ['m'], ...custom.map(scale => ['custom', scale])]) {
      const degrees = getDiatonicDegrees(rootSemitone, scaleMode, 0, customScale);
      assert.equal(degrees.length, 7);
      for (const degree of degrees) {
        const { rootMidi, triadMidi, scalePitchClasses } = degree;
        const scale = new Set(scalePitchClasses);
        const triad = new Set(triadMidi.map(note => note % 12));
        const voicingNotes = new Set(triadMidi.flatMap(note => [note - 12, note, note + 12]));
        assert.deepEqual(triadMidi.map(note => note - rootMidi), [0, degree.quality === 'M' ? 4 : 3, 7]);

        const melodyNotes = getDegreeTriggerNotes(degree.degreeIndex, {
          rootSemitone, scaleMode, customScale, octaveOffset: 0, playMode: 'melody'
        });
        assert.deepEqual(melodyNotes, [rootMidi]);
        assert.ok(scale.has(melodyNotes[0] % 12));

        for (const { id } of ACCOMPANIMENT_PATTERNS) {
          for (let bar = 0; bar < 4; bar++) {
            for (const [step, event] of buildPatternGrid(id, degree, bar).entries()) {
              if (!event) continue;
              const { notes } = event;
              const context = `${scaleMode} raíz ${rootSemitone} grado ${degree.roman} patrón ${id} compás ${bar} paso ${step}`;
              if (notes.length > 1) {
                const pitches = new Set(notes.map(note => note % 12));
                assert.ok(notes.every(note => voicingNotes.has(note) && triad.has(note % 12)), `${context} acorde MIDI ${notes}`);
                if (id <= 8) assert.deepEqual(pitches, triad, context);
              } else if ((id <= 8 && notes[0] >= rootMidi) || (id >= 9 && id <= 16) || id === 27 || id === 31) {
                assert.ok(scale.has(notes[0] % 12), `${context} melodía MIDI ${notes[0]}`);
              }
            }
          }
        }
      }
    }
  }
});

test('las respuestas y arpegios ajustan al semitono más cercano y conservan la tríada del acorde', () => {
  const degree = getDiatonicDegrees(0, 'M')[6];
  const trapBar = buildPatternGrid(0, degree, 3);
  assert.deepEqual(trapBar[6].notes, [71, 74, 78]);
  assert.deepEqual(trapBar[13].notes, [89]); // Fa y Sol están a un semitono de Fa♯.
  assert.deepEqual(trapBar[15].notes, [83]);

  const customScale = Array.from({ length: 7 }, () => ({ semitones: 0, quality: 'M' }));
  const [customDegree] = getDiatonicDegrees(0, 'custom', 0, customScale);
  const pluggnbBar = buildPatternGrid(2, customDegree, 3);
  assert.deepEqual(pluggnbBar[0].notes, [48, 60, 67, 72, 76]);
  assert.deepEqual([12, 14, 15].map(step => pluggnbBar[step].notes[0]), [72, 84, 72]);
  const arpeggio = buildPatternGrid(14, customDegree);
  assert.deepEqual(arpeggio.filter(Boolean).flatMap(({ notes }) => notes), [60, 60, 72, 72, 72, 72, 72, 60]);
});

test('calibración analítica del FFT y del pico entre muestras', () => {
  const { measure } = createMeters(sampleRate, bands);
  const pcm = (hz, phase = 0) => Float32Array.from({ length: sampleRate }, (_, i) =>
    Math.sin(2 * Math.PI * hz * i / sampleRate + phase) * Math.min(1, i / 512, (sampleRate - i - 1) / 512));
  const tone = measure([pcm(170)]);
  assert.ok(Math.abs(tone.rms + 3.01) < 0.1);
  assert.ok(tone.bands[1] > 99.99);
  const stereo = measure([pcm(170), pcm(3000)]);
  assert.ok(Math.abs(stereo.bands[1] - 50) < 0.01 && Math.abs(stereo.bands[3] - 50) < 0.01);
  const interSample = pcm(12000, Math.PI / 4);
  assert.ok(interSample.every(value => Math.abs(value) <= Math.SQRT1_2));
  assert.ok(Math.abs(measure([interSample]).peak) < 0.03);
});

test('laboratorio Web Audio de ÓRBITA a 48 kHz en Chromium', { timeout: 130000 }, async t => {
  const [{ DRUM_PATTERNS }, { SYNTH_PRESETS }, { BEAT_DICE_RECIPES }] = await Promise.all([
    import('../js/drum-engine.js'), import('../js/synth-presets.js'), import('../js/beat-dice.js')
  ]);
  const kitTempo = [140, 94, 112, 133, 118, 146, 145, 91, 120];
  const cases = flagshipIds.map(id => fourBars(DRUM_PATTERNS[id].name, 'kit', {
    activeDrumSlot: id, rootSemitone: 9, bpm: kitTempo[id], fillLevel: 2
  }));
  for (const id of flagshipIds) {
    for (const performanceMode of modes) {
      for (const [playMode, octaveOffset] of [['chord', 0], ['melody', 1]]) {
        const start = 0.128;
        const step = 0.42;
        const end = start + 4 * step;
        const label = `${SYNTH_PRESETS[id].name} · ${performanceMode} · ${playMode}`;
        cases.push({ label, kind: 'sound', start, end, step, seconds: end + 0.9,
          settings: { activeSoundSlot: id, scaleMode: 'm', performanceMode, playMode, octaveOffset } });
      }
    }
    const mark = ['8', 'L'].find(voice => DRUM_PATTERNS[id].tracks[voice]);
    // Sol1/Sol2 caen por debajo de 110 Hz, de modo que la banda móvil mide armónicos.
    if (mark) cases.push(fourBars(`${DRUM_PATTERNS[id].name} · ${mark === 'L' ? 'Log Drum' : '808'}`, 'bass', {
      activeDrumSlot: id, rootSemitone: 7, bpm: kitTempo[id], fillLevel: 0
    }, { bass: mark, expectedHz: mark === 'L' ? 98 : 49 }));
  }
  const keys = [1, 4, 2, 6, 5, 9, 3, 7, 1, 8, 5, 11];
  assert.equal(BEAT_DICE_RECIPES.length, keys.length);
  for (const [index, recipe] of BEAT_DICE_RECIPES.entries()) {
    for (const style of recipe.styles) {
      const [progressionIndex, scaleMode] = style.harmony[0];
      cases.push(fourBars(style.es, 'beat', {
        bpm: Math.round((style.bpm[0] + style.bpm[1]) / 2), rootSemitone: keys[index], scaleMode, progressionIndex,
        activeDrumSlot: style.drums.find(id => flagshipIds.includes(id)),
        activeSoundSlot: style.sounds[0], accompaniment: style.accompaniments[0] + 1,
        humanize: style.humanize[0], octaveOffset: 1, playMode: 'melody',
        progressionPlaying: true, drumPlaying: true, sidechainLevel: 2, fillLevel: 2
      }, { family: recipe.id }));
    }
  }
  for (const sidechainLevel of [0, 3]) {
    cases.push({ label: `Sidechain ${sidechainLevel}`, kind: 'sidechain', start: 0.128, kickAt: 0.8, end: 1.5, seconds: 2.2,
      settings: { activeSoundSlot: 8, activeDrumSlot: 3, bpm: 120, sidechainLevel } });
  }
  for (const fillLevel of [0, 2]) {
    cases.push(fourBars(`Fill ${fillLevel}`, 'fill', { activeDrumSlot: 3, bpm: 120, fillLevel }));
  }

  const { browser, results } = await runLab(cases);
  assert.equal(results.filter(Boolean).length, cases.length);
  t.diagnostic(`${browser} · estéreo a ${sampleRate} Hz · bandas en % de potencia FFT`);
  const show = (kind, unit = 'bands') => console.table(results.filter(row => row.kind === kind).map(row => ({
    Caso: row.label, 'Peak dBTP': row.peak?.toFixed(2), 'RMS dBFS': row.rms?.toFixed(2),
    ...Object.fromEntries(bands.map(([name], i) => [name, row[unit][i]?.toFixed(2)])),
    ...(kind === 'bass' ? { 'Fund. Hz': row.fundamentalHz?.toFixed(2), 'Móvil sostenido %': row.steadyMobile?.toFixed(2) } : {})
  })));
  show('kit');
  show('sound', 'bandDb');
  show('beat');
  show('bass', 'bandDb');
  t.diagnostic('Las tablas de sonidos y 808/Log Drum muestran potencia por banda en dBFS.');

  await t.test('niveles de los nueve kits, 54 tomas de sonido y beats de las doce familias', () => {
    const failures = [];
    const subFamilies = new Set(['melodic-trap', 'dark-trap', 'dark-reggaeton', 'drill', 'pluggnb', 'afro-house', 'afro']);
    for (const row of results) {
      const issue = message => failures.push(row.label + ' · ' + message);
      if (row.invalid !== 0 || row.clips !== 0 || !Number.isFinite(row.peak) || row.peak > -0.3) {
        issue(`pico ${row.peak} dBTP, ${row.clips} clips, ${row.invalid} NaN/Inf`);
      }
      if (['kit', 'sound', 'bass', 'beat'].includes(row.kind) && (!Number.isFinite(row.rms) || row.rms < -24 || row.rms > -6)) {
        issue(`RMS ${row.rms} dBFS`);
      }
      if (row.kind === 'kit' || row.kind === 'beat') {
        const [sub, mobile, vocal, presence, air] = row.bands;
        if ((row.kind === 'kit' || subFamilies.has(row.family)) && !(sub >= 10)) issue(`subgrave ${sub}%`);
        if (!(sub <= 85 && mobile >= 5)) issue(`balance sub/móvil ${sub}% / ${mobile}%`);
        if (!(vocal <= 25)) issue(`hueco vocal ${vocal}%`);
        if (!(presence >= 0.7)) issue(`presencia ${presence}%`);
        if (!(air >= 0.2)) issue(`aire ${air}%`);
      }
      if (row.kind === 'bass' && (!(row.bands[1] >= 5) || !(row.bandDb[1] >= -39) || !(row.steadyMobile >= 1.5))) {
        issue(`armónicos de móvil ${row.bands[1]}%, ${row.bandDb[1]} dBFS, cola estable ${row.steadyMobile}%`);
      }
      if (row.kind === 'bass' && !(Math.abs(row.fundamentalHz - row.expectedHz) < 3)) {
        issue(`afinación ${row.fundamentalHz} Hz, esperada ${row.expectedHz} Hz`);
      }
      if (row.kind === 'sound' && (!(row.bands[3] >= 0.15) || !(row.bandDb[4] >= -72))) {
        issue(`presencia ${row.bands[3]}%, aire ${row.bandDb[4]} dBFS`);
      }
      if (row.kind === 'beat') {
        const tonicMidi = 60 + row.settings.rootSemitone;
        if (!(row.noteCount > 0 && row.register[0] < tonicMidi && row.register[1] >= tonicMidi + 12)) {
          issue(`acompañamiento MIDI ${row.register}, ${row.noteCount} notas`);
        }
      }
    }
    assert.deepEqual(failures, []);
  });
  await t.test('el sidechain baja la energía inmediatamente después del bombo', t => {
    const [off, on] = results.filter(row => row.kind === 'sidechain');
    const beforeDb = on.before - off.before;
    const afterDb = on.after - off.after;
    t.diagnostic(`Delta 300–600 Hz nivel 3/0 · antes ${beforeDb.toFixed(2)} dB · después ${afterDb.toFixed(2)} dB`);
    assert.ok(off.kickSubRise > 10 && on.kickSubRise > 10);
    assert.ok(Math.abs(beforeDb) < 0.05);
    assert.ok(afterDb < -3, `Delta posbombo ${afterDb} dB`);
  });
  await t.test('el fill introduce una diferencia PCM y espectral en los pasos 12–15 del compás 4', t => {
    const [off, on] = results.filter(row => row.kind === 'fill');
    t.diagnostic(`Nivel 0/2 · residual PCM ${off.fillDifference} / ${on.fillDifference} · delta espectral ${off.fillSpectrum} / ${on.fillSpectrum} pp`);
    assert.equal(off.fillDifference, 0);
    assert.equal(off.fillSpectrum, 0);
    assert.ok(on.fillDifference > 0.25 && on.fillSpectrum > 2);
  });
});
