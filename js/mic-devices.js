import { getState } from './state.js';

const SIGNAL_THRESHOLD = 0.00015;

export function classifyMicDevice(device) {
  const label = (device?.label ?? '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  if (/\b(headsets?|headphones?|bluetooth|usb|extern(?:al|[oa]s?)|auricular(?:es)?|wired|hands[\s-]*free|airpods?|(?:ear)?buds?)\b/.test(label)) {
    return 'external';
  }
  if (/\b(intern(?:al|[oa]s?)|built[\s-]*in|speakerphone|manos[\s-]+libres|integrad[oa]s?|array|bottom)\b/.test(label)) {
    return 'internal';
  }
  return 'unknown';
}

export async function probeStreamSignal(stream, durationMs = 240, { audioContext, signal } = {}) {
  const Context = globalThis.AudioContext ?? globalThis.webkitAudioContext;
  const unavailable = { peak: 0, hasSignal: false };
  if (!audioContext && !Context) return unavailable;
  let context = audioContext;
  let source;
  let analyser;
  try {
    signal?.throwIfAborted();
    context ??= new Context();
    if (!context.createAnalyser) return unavailable;
    analyser = context.createAnalyser();
    analyser.fftSize = 512;
    source = context.createMediaStreamSource(stream);
    source.connect(analyser);
    if (context.state === 'suspended') await context.resume();
    const data = new Float32Array(analyser.fftSize);
    let peak = 0;
    const sample = () => {
      analyser.getFloatTimeDomainData(data);
      for (const value of data) if (Number.isFinite(value)) peak = Math.max(peak, Math.abs(value));
    };
    await new Promise((resolve, reject) => {
      function stop() {
        clearInterval(interval);
        clearTimeout(timeout);
        signal?.removeEventListener('abort', abort);
      }
      function abort() { stop(); reject(signal.reason); }
      const interval = setInterval(() => {
        try { sample(); } catch (error) { stop(); reject(error); }
      }, 16);
      const timeout = setTimeout(() => { stop(); resolve(); }, durationMs);
      signal?.addEventListener('abort', abort, { once: true });
      if (signal?.aborted) abort();
    });
    sample();
    return { peak, hasSignal: peak >= SIGNAL_THRESHOLD };
  } finally {
    source?.disconnect();
    analyser?.disconnect();
    if (!audioContext && context) await context.close();
  }
}

async function listAudioInputs(mediaDevices) {
  try {
    return (await mediaDevices.enumerateDevices?.() ?? []).filter(device => device.kind === 'audioinput');
  } catch (_) {
    return [];
  }
}

export async function acquireVocalMicrophoneStream(preferredSource = getState().micSource, options = {}) {
  const mediaDevices = globalThis.navigator?.mediaDevices;
  const { signal } = options;
  let stream;
  const closeStream = () => {
    stream?.getTracks().forEach(track => track.stop());
    stream = undefined;
  };
  const open = async deviceId => {
    signal?.throwIfAborted();
    const audio = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
    if (deviceId) audio.deviceId = { ideal: deviceId };
    stream = await mediaDevices.getUserMedia({ audio });
    signal?.throwIfAborted();
  };
  const findSource = (devices, source, excludeId) => devices.find(device => device.deviceId
    && !['default', 'communications', excludeId].includes(device.deviceId) && classifyMicDevice(device) === source);
  const describeStream = devices => {
    const track = stream.getAudioTracks()[0];
    const label = track?.label ?? '';
    const matched = devices.find(device => label && device.label === label);
    const id = track?.getSettings?.()?.deviceId || matched?.deviceId;
    const enumerated = devices.find(device => device.deviceId === id);
    const usedSource = classifyMicDevice(track);
    return {
      id,
      deviceLabel: (usedSource === 'unknown' ? enumerated?.label : label) || label,
      usedSource: usedSource === 'unknown' ? classifyMicDevice(enumerated) : usedSource
    };
  };
  signal?.addEventListener('abort', closeStream, { once: true });
  try {
    let devices = await listAudioInputs(mediaDevices);
    const selected = findSource(devices, preferredSource);
    await open(selected?.deviceId);
    // Los navegadores suelen ocultar las etiquetas hasta que se concede el permiso.
    if (!devices.length || devices.some(device => !device.label) || (preferredSource !== 'auto' && !selected)
      || (preferredSource !== 'internal' && !findSource(devices, 'internal'))) {
      devices = await listAudioInputs(mediaDevices);
      signal?.throwIfAborted();
    }
    let actual = describeStream(devices);
    const requested = selected ?? findSource(devices, preferredSource);
    if (!selected && requested && requested.deviceId !== actual.id) {
      closeStream();
      await open(requested.deviceId);
      actual = describeStream(devices);
    }
    let fellBackToInternal = false;
    if (options.probeSignal !== false && typeof globalThis.AnalyserNode === 'function') {
      const measurement = await probeStreamSignal(stream, 240, options).catch(() => {
        signal?.throwIfAborted();
        return null;
      });
      const internal = findSource(devices, 'internal', actual.id);
      const actualIdKnown = actual.id && !['default', 'communications'].includes(actual.id);
      if (measurement?.hasSignal === false && internal && (actual.usedSource !== 'internal' || actualIdKnown)) {
        closeStream();
        await open(internal.deviceId);
        actual = describeStream(devices);
        fellBackToInternal = actual.usedSource === 'internal';
      }
    }
    signal?.throwIfAborted();
    return { stream, usedSource: actual.usedSource, fellBackToInternal, deviceLabel: actual.deviceLabel };
  } catch (error) {
    closeStream();
    throw error;
  } finally {
    signal?.removeEventListener('abort', closeStream);
  }
}
