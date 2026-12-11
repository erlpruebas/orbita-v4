import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { HELP_BLOCKS, QUICK_START_STEPS } from '../js/help-content.js';
import { t } from '../js/i18n.js';
import { VIDEO_STYLES } from '../js/short-video.js';
import { getState, setState } from '../js/state.js';
import { getDiatonicDegrees } from '../js/theory.js';
import { initTutorial } from '../js/tutorial.js';
import { renderKeyboardLabels } from '../js/ui-keyboard.js';

const root = new URL('../', import.meta.url);
const html = await readFile(new URL('index.html', root), 'utf8');
const idList = [...html.matchAll(/\bid="([^"]+)"/g)].map(([, id]) => id);
const ids = new Set(idList);
const tabs = ['sounds', 'accomp', 'drums', 'settings'];
const languages = ['es', 'en'];

test('los IDs usados por la interfaz y las referencias SVG existen y son únicos', async () => {
  assert.equal(idList.length, ids.size, 'IDs duplicados en index.html');
  const families = {
    'tab-btn-': tabs,
    'beat-led-': [0, 1, 2, 3],
    'hum-led-': [1, 2, 3],
    'rev-led-': [1, 2, 3],
    'echo-led-': [1, 2, 3],
    'chorus-led-': [1, 2, 3],
    'filter-led-': [1, 2, 3],
    'comp-led-': [1, 2, 3]
  };
  const sources = (await readdir(new URL('js/', root)))
    .filter(name => name.endsWith('.js'))
    .map(name => `js/${name}`);

  for (const file of [...sources, 'sw.js']) {
    const js = await readFile(new URL(file, root), 'utf8');
    for (const [, , id] of js.matchAll(/\bgetElementById\(\s*(['"`])([^'"`]+)\1/g)) {
      const template = id.match(/^(.+)\$\{\w+}$/);
      if (template) {
        const [, prefix] = template;
        assert.ok(families[prefix], `${file} no tiene valores de prueba para ${id}`);
        for (const suffix of families[prefix]) assert.ok(ids.has(prefix + suffix), `${file} usa ${prefix}${suffix}`);
      } else {
        assert.ok(ids.has(id), `${file} usa ${id}`);
      }
    }
    for (const [, , selector] of js.matchAll(/\bquerySelector(?:All)?\(\s*(['"`])([^'"`]+)\1/g)) {
      for (const [, id] of selector.matchAll(/#([\w-]+)/g)) assert.ok(ids.has(id), `${file} usa #${id}`);
    }
    for (const [, id] of js.matchAll(/#(icon-[\w-]+)/g)) assert.ok(ids.has(id), `${file} usa #${id}`);
  }
  for (const [, id] of html.matchAll(/<use\s+href="#([\w-]+)"/g)) assert.ok(ids.has(id), `Falta el símbolo ${id}`);
});

test('el banco ofrece las cuatro pestañas y las etiquetas estáticas están traducidas', () => {
  assert.deepEqual(idList.filter(id => id.startsWith('tab-btn-')), tabs.map(tab => `tab-btn-${tab}`));
  const keys = [...html.matchAll(/\bdata-i18n(?:-aria|-title|-placeholder)?="([^"]+)"/g)].map(([, key]) => key);
  for (const lang of languages) {
    for (const key of keys) assert.notEqual(t(key, lang), key, `${lang}: falta ${key}`);
  }
});

test('el dado del banco está junto al contador con icono y textos bilingües', () => {
  const toolbar = html.match(/<div id="config-toolbar"[^>]*>([\s\S]*?)<div id="config-list-container"/)[1];
  const actions = toolbar.match(/<div class="config-toolbar-actions">([\s\S]*?)<\/div>/)[1];
  assert.match(actions, /<button[^>]*id="btn-bank-dice"[^>]*>\s*<svg viewBox="0 0 24 24" aria-hidden="true"><use href="#icon-dice"><\/use><\/svg>\s*<\/button>\s*<span id="config-slots-count"[^>]*>9 \/ 9<\/span>/);

  const labels = {
    'bank.dice.sounds': ['Sonido aleatorio en el hueco 9', 'Random sound in slot 9'],
    'bank.dice.accomp': ['Acompañamiento aleatorio en el hueco 9', 'Random accompaniment in slot 9'],
    'bank.dice.drums': ['Batería aleatoria en el hueco 9', 'Random drums in slot 9'],
    'bank.diceRolled': ['🎲 Hueco 9 · Sine', '🎲 Slot 9 · Sine']
  };
  for (const [key, translations] of Object.entries(labels)) {
    assert.deepEqual(languages.map(lang => t(key, lang, { name: 'Sine' })), translations);
  }
});

test('la cabecera contiene los ocho botones en orden, con Dado y Ayuda accesibles', async () => {
  const header = html.match(/<header class="hw-header">([\s\S]*?)<\/header>/)[1];
  const actions = header.match(/<div class="header-actions">([\s\S]*?)<\/div>/)[1];
  const buttons = [...actions.matchAll(/<button[^>]*\bid="([^"]+)"/g)].map(([, id]) => id);
  assert.deepEqual(buttons, [
    'btn-demo-rec', 'btn-beat-dice', 'btn-open-sessions', 'btn-open-tonality',
    'btn-open-config', 'btn-open-help', 'btn-yaxis', 'btn-keystrike'
  ]);
  assert.match(header, /id="btn-beat-dice"[^>]*data-i18n-aria="header.dice"[\s\S]*?href="#icon-dice"/);
  assert.match(actions, /id="btn-open-help"[^>]*data-i18n-aria="header.help"[^>]*>\s*<svg viewBox="0 0 24 24"><use href="#icon-help"><\/use><\/svg>/);
  const dice = html.match(/<symbol id="icon-dice"[^>]*>([\s\S]*?)<\/symbol>/)[1];
  assert.equal([...dice.matchAll(/<circle/g)].length, 5);
  assert.equal(t('header.dice', 'es'), 'Dado Mágico');
  assert.equal(t('header.dice', 'en'), 'Magic Dice');
  assert.equal(t('header.app', 'es'), 'ÓRBITA v4 — Sintetizador & Beats');
  assert.equal(t('header.app', 'en'), 'ÓRBITA v4 — Synthesizer & Beats');
  assert.ok(html.includes('<title>ÓRBITA v4 — Sintetizador & Beats</title>'));
  const [deck, css] = await Promise.all(['js/ui-deck.js', 'css/layout.css'].map(file => readFile(new URL(file, root), 'utf8')));
  assert.match(deck, /getElementById\('btn-beat-dice'\)\?\.addEventListener\('click', rollBeatDice\)/);
  assert.match(css, /#btn-beat-dice:active svg\s*\{[^}]*transform:\s*rotate/);
});

test('CONFIG agrupa y conecta los selectores del motor de beats', async () => {
  const config = html.slice(html.indexOf('id="config-settings"'), html.indexOf('id="modal-sessions"'));
  assert.doesNotMatch(config, /help-accordion|btn-launch-tutorial/);
  assert.match(config, /<h2><span data-i18n="config.beatEngine">/);
  const options = [
    ['prog-octave', 'progressionOctave', 'progressionOctave', ['-1', '0', '1']],
    ['auto-harmonizer', 'autoHarmonizer', 'autoHarmonizer', ['true', 'false']],
    ['sidechain', 'sidechain', 'sidechainLevel', ['0', '1', '2', '3']],
    ['fill', 'fill', 'fillLevel', ['0', '1', '2', '3']]
  ];
  const ui = await readFile(new URL('js/ui-modals.js', root), 'utf8');
  for (const [attr, key, stateKey, values] of options) {
    const labelId = `config-${attr}-label`;
    const group = config.match(new RegExp(`role="group" aria-labelledby="${labelId}">([\\s\\S]*?)</div>`))[1];
    assert.ok(config.includes(`id="${labelId}" data-i18n="config.${key}"`));
    assert.deepEqual([...group.matchAll(new RegExp(`data-${attr}="([^"]+)"`, 'g'))].map(([, value]) => value), values);
    assert.match(ui, new RegExp(`'?${attr}'?: '${stateKey}'`));
    assert.notEqual(t(`config.${key}`, 'es'), t(`config.${key}`, 'en'));
  }
  assert.match(config, /data-auto-harmonizer="true" aria-pressed="true">ON<\/button>[\s\S]*?data-auto-harmonizer="false" aria-pressed="false">OFF<\/button>/);
  assert.match(ui, /settings\.addEventListener\('click',[\s\S]*?typeof current === 'number'\) optionValue = Number\(value\)/);
  assert.match(ui, /typeof current === 'boolean'\) optionValue = value === 'true';\s*setState\(\{ \[stateKey\]: optionValue \}\)/);
  assert.match(ui, /setAttribute\('aria-pressed', String\(button\.getAttribute\(`data-\$\{dataName\}`\) === String\(st\[stateKey\]\)\)\)/);
});

test('el OLED tiene cuatro casillas y el estudio expone cámara, título y acciones de vídeo', async () => {
  const strip = html.match(/<div class="hw-status-strip"[^>]*>([\s\S]*?)<\/div>/)[1];
  assert.deepEqual([...strip.matchAll(/id="(status-pill-\w+)"/g)].map(([, id]) => id), [
    'status-pill-sound', 'status-pill-accomp', 'status-pill-drum', 'status-pill-prog'
  ]);
  assert.match(strip, /href="#icon-prog"/);
  assert.match(strip, /id="status-prog-name">—<\/span>/);
  assert.match(html, /id="prog-num"[^>]*>0<\/output>/);
  assert.match(html, /id="prog-info-badge"[^>]*\bhidden\b/);
  assert.match(html, /<aside id="camera-live-pip"[^>]*\bhidden\b/);
  assert.match(html, /<video id="camera-live-video" autoplay muted playsinline>/);
  assert.match(html, /<input[^>]*id="demo-video-title-input" maxlength="40"/);
  for (const id of ['demo-video-progress', 'demo-video-preview', 'demo-video-download', 'btn-share-demo-video']) {
    assert.ok(ids.has(id), `Falta #${id}`);
  }
  const css = await readFile(new URL('css/layout.css', root), 'utf8');
  const stripStyles = css.match(/\.hw-status-strip\s*\{([^}]+)\}/)[1];
  assert.match(stripStyles, /height:\s*24px/);
  assert.match(stripStyles, /grid-template-columns:\s*repeat\(4, minmax\(0, 1fr\)\)/);
});

test('las siete teclas muestran su acorde en los modos Acordes y Melodía', context => {
  const { rootSemitone, scaleMode, octaveOffset, notation, playMode } = getState();
  const labels = Array.from({ length: 7 }, () => ({ textContent: '' }));
  globalThis.document = {
    querySelector(selector) {
      const [, index] = selector.match(/^\.key-pad\[data-degree="([0-6])"\]$/);
      return { querySelector: child => child === '.key-chord' ? labels[index] : null };
    }
  };
  context.after(() => {
    delete globalThis.document;
    setState({ rootSemitone, scaleMode, octaveOffset, notation, playMode });
  });

  for (const notation of ['solfege', 'letter']) {
    for (const playMode of ['chord', 'melody']) {
      for (const label of labels) label.textContent = '';
      setState({ rootSemitone: 0, scaleMode: 'M', octaveOffset: 1, notation, playMode });
      renderKeyboardLabels();
      const expected = getDiatonicDegrees(0, 'M', 1, null, notation).map(degree => degree.chordLabel);
      assert.deepEqual(labels.map(label => label.textContent), expected, `${notation} / ${playMode}`);
    }
  }
});

test('el teclado Custom reproduce el zigzag del chasis y conecta la ruleta de cualidades', async () => {
  const editor = html.match(/id="custom-scale-editor"[^>]*>\s*((?:<div class="custom-key-row"[^>]*><\/div>\s*)+)/)[1];
  const rows = [...editor.matchAll(/data-degrees="([\d ]+)"/g)].map(([, degrees]) => degrees.split(' ').map(Number));
  assert.deepEqual(rows, [[1, 3, 5], [0, 2, 4, 6]]);
  const [css, tokens, ui] = await Promise.all(['css/layout.css', 'css/tokens.css', 'js/ui-modals.js']
    .map(file => readFile(new URL(file, root), 'utf8')));
  assert.match(css, /html, body\s*\{[^}]*height:\s*100dvh;[^}]*overflow:\s*clip/);
  assert.match(tokens, /--chassis-bg:\s*#141518;/);
  assert.match(ui, /querySelector\('\.custom-quality-btn'\)\.addEventListener\('click',[\s\S]*?\(VALID_CUSTOM_QUALITIES\.indexOf\(quality\) \+ 1\) % VALID_CUSTOM_QUALITIES\.length;\s*updateDegree\(\{ quality: VALID_CUSTOM_QUALITIES\[next\] \}\);/);
  for (const lang of languages) assert.match(t('custom.instructions', lang), /\(M\).*\(m\).*\(7\)/);
});

test('la PWA tiene identidad v4 y solo elimina cachés antiguas de v4', async () => {
  const [manifestText, serviceWorker] = await Promise.all(['manifest.json', 'sw.js']
    .map(file => readFile(new URL(file, root), 'utf8')));
  const manifest = JSON.parse(manifestText);
  assert.equal(manifest.name, 'ÓRBITA v4 — Sintetizador & Beats');
  assert.equal(manifest.short_name, 'ÓRBITA v4');
  assert.equal(manifest.id, './orbita-v4');
  assert.match(serviceWorker, /const CACHE_NAME = 'orbita-v4-hw-v9';/);

  const listeners = new Map();
  const keys = ['orbita-v2-cache', 'orbita-v3-hw-v3', 'orbita-v4-hw-v9', 'orbita-v4-hw-v8', 'orbita-v4-hw-v7', 'orbita-v4-hw-v6', 'orbita-v4-hw-v5', 'orbita-v4-hw-v4', 'orbita-v4-hw-v3', 'orbita-v4-hw-v2', 'orbita-v4-hw-v1', 'orbita-v4-old', 'otra-cache'];
  const deleted = [];
  runInNewContext(serviceWorker, {
    self: { addEventListener: (type, listener) => listeners.set(type, listener), clients: { claim() {} } },
    caches: { keys: async () => keys, delete: async key => deleted.push(key) }
  });
  let activation;
  listeners.get('activate')({ waitUntil: promise => { activation = promise; } });
  await activation;
  assert.deepEqual(deleted, ['orbita-v4-hw-v8', 'orbita-v4-hw-v7', 'orbita-v4-hw-v6', 'orbita-v4-hw-v5', 'orbita-v4-hw-v4', 'orbita-v4-hw-v3', 'orbita-v4-hw-v2', 'orbita-v4-hw-v1', 'orbita-v4-old']);
});

test('Clave de Sol tiene afinación y segunda opción ocultas de inicio y traducidas', () => {
  const panel = html.slice(html.indexOf('class="detected-key-panel"'), html.indexOf('class="heatmap-legend"'));
  assert.match(panel, /id="detected-tuning-badge"[^>]+\bhidden\b/);
  assert.match(panel, /id="detected-alt-row"[^>]+\bhidden\b/);
  for (const id of ['btn-apply-alt-major', 'btn-apply-alt-minor']) {
    assert.ok(panel.includes(`id="${id}"`));
  }
  const pair = 'Do M / La m';
  assert.equal(t('tonality.autoTuning', 'es', { cents: '−30' }), 'Afinación auto: −30 c');
  assert.equal(t('tonality.autoTuning', 'en', { cents: '−30' }), 'Auto tuning: −30 c');
  assert.equal(t('tonality.alternativeKey', 'es', { pair }), `2.ª opción: ${pair}`);
  assert.equal(t('tonality.alternativeKey', 'en', { pair }), `2nd choice: ${pair}`);
});

test('el looper tiene cuatro botones de 32 px y un selector de audio oculto', async () => {
  const controls = html.match(/<div class="looper-controls">([\s\S]*?)<\/div>/)[1];
  assert.deepEqual([...controls.matchAll(/<button[^>]*id="([^"]+)"/g)].map(([, id]) => id), [
    'btn-looper-rec', 'btn-looper-play', 'btn-looper-load', 'btn-looper-clear'
  ]);
  assert.match(controls, /id="btn-looper-load"[^>]*>[\s\S]*?id="looper-load-led"[\s\S]*?href="#icon-folder"/);
  assert.match(html, /<input type="file" id="looper-audio-file-input" accept="audio\/\*,\.mp3,\.wav,\.m4a,\.ogg" hidden\s*\/>/);
  const css = await readFile(new URL('css/layout.css', root), 'utf8');
  assert.match(css, /\.looper-controls\s*\{[^}]*grid-template-columns:\s*repeat\(4, 1fr\);[^}]*height:\s*32px/);
  assert.equal(t('deck.trackLoadedTempo', 'es', { bpm: 120 }), 'Pista cargada · BPM 120');
  assert.equal(t('deck.trackLoadedTempo', 'en', { bpm: 120 }), 'Track loaded · 120 BPM');
});

test('el estudio muestra el filtro, la onda interactiva y los cuatro estilos de vídeo', async () => {
  const studio = html.slice(html.indexOf('id="modal-demo-result"'));
  assert.match(studio, /id="btn-voice-filter"[\s\S]*?id="filter-led-1"[\s\S]*?id="filter-led-2"[\s\S]*?id="filter-led-3"/);
  assert.equal(ids.has('btn-config-mic-filter'), false);
  assert.match(studio, /id="demo-waveform-canvas"[\s\S]*?aria-describedby="studio-wave-hint"/);
  const styles = studio.match(/id="video-style-grid"[^>]*>([\s\S]*?)<\/div>/)[1];
  assert.deepEqual([...styles.matchAll(/<button[^>]+id="btn-video-style-([\w-]+)"[^>]+data-video-style="\1"/g)]
    .map(([, style]) => style), VIDEO_STYLES);
  const names = {
    es: ['1 · Puro', '2 · Escenario', '3 · Club', '4 · Videoclip'],
    en: ['1 · Pure', '2 · Stage', '3 · Club', '4 · Music Video']
  };
  for (const lang of languages) {
    assert.deepEqual(VIDEO_STYLES.map(style => t(`studio.video.${style}`, lang)), names[lang]);
  }
  for (const style of VIDEO_STYLES) {
    for (const key of [`studio.video.${style}`, `studio.video.${style}Desc`]) {
      assert.ok(styles.includes(`data-i18n="${key}">${t(key, 'es')}<`));
    }
    assert.notEqual(t(`studio.video.${style}Desc`, 'es'), t(`studio.video.${style}Desc`, 'en'));
  }
  const css = await readFile(new URL('css/modals.css', root), 'utf8');
  assert.match(css, /\.studio-fx-grid\s*\{[^}]*grid-template-columns:\s*repeat\(3, 1fr\)/);
  assert.match(css, /\.demo-waveform-canvas\s*\{[^}]*cursor:\s*pointer;[^}]*touch-action:\s*none/);
});

test('el ajuste fino de SINCRO empieza plegado y se oculta cuando no hay voz', async () => {
  const mixer = html.slice(html.indexOf('class="studio-mixer-box"'), html.indexOf('class="studio-fx-grid"'));
  const [, attributes, content] = mixer.match(/<details\b([^>]*\bid="studio-sync-details"[^>]*)>([\s\S]*?)<\/details>/);
  assert.match(attributes, /class="studio-sync-details"/);
  assert.match(attributes, /\bhidden\b/);
  assert.doesNotMatch(attributes, /\bopen\b/);
  assert.match(content, /<summary id="studio-sync-summary">[\s\S]*?data-i18n="studio.syncFine"[\s\S]*?id="studio-sync-summary-val"[^>]*>-110ms<\/span><\/summary>/);
  const [, row] = content.match(/id="mix-sync-row">([\s\S]*)/);
  for (const id of ['btn-sync-minus', 'mix-voice-sync', 'btn-sync-plus', 'btn-sync-auto', 'mix-sync-val']) {
    assert.ok(row.includes(`id="${id}"`));
  }
  assert.equal(t('studio.syncFine', 'es'), 'Ajuste fino SINCRO');
  assert.equal(t('studio.syncFine', 'en'), 'Fine SYNC');
  const [css, ui] = await Promise.all(['css/modals.css', 'js/ui-modals.js']
    .map(file => readFile(new URL(file, root), 'utf8')));
  assert.match(css, /\.studio-sync-details\[hidden\]\s*\{\s*display:\s*none/);
  assert.match(ui, /syncDetails\.hidden\s*=\s*!session\.hasVoiceTrack;\s*syncDetails\.open\s*=\s*false/);
  assert.match(ui, /syncSummaryVal\.textContent\s*=\s*syncReadout/);
});

test('la pista cargada tiene faders de 0 a 150% en CONFIG y en el mezclador de maqueta', async () => {
  const config = html.slice(html.indexOf('id="config-settings"'), html.indexOf('id="modal-sessions"'));
  const studio = html.slice(html.indexOf('class="studio-mixer-box"'));
  assert.match(config, /id="config-backing-vol" min="0" max="150" value="90"[^>]*>\s*<span id="config-backing-vol-val"/);
  assert.match(studio, /id="mix-backing-row" hidden>\s*<span[^>]+data-i18n="studio.backing"[^>]*>BASE<\/span>\s*<input[^>]+id="mix-backing-vol" min="0" max="150" value="90"[^>]*>\s*<span id="mix-backing-val"/);
  assert.equal(t('studio.backing', 'es'), 'BASE');
  assert.equal(t('studio.backing', 'en'), 'TRACK');
  const [css, ui] = await Promise.all(['css/modals.css', 'js/ui-modals.js']
    .map(file => readFile(new URL(file, root), 'utf8')));
  assert.match(css, /\.mixer-row\[hidden\]\s*\{\s*display:\s*none/);
  assert.match(ui, /getElementById\('mix-backing-row'\)\.hidden\s*=\s*!session\.hasBackingTrack/);
});

test('el mezclador de maqueta integra COMP con tres LEDs y un VU fino', async () => {
  const studio = html.slice(html.indexOf('id="modal-demo-result"'));
  const mixer = studio.slice(studio.indexOf('class="studio-mixer-box"'), studio.indexOf('class="studio-fx-grid"'));
  assert.match(mixer, /id="mix-master-row"[\s\S]*?id="mix-master-vol" min="0" max="200" value="100"[^>]*>\s*<span id="mix-master-val"[^>]*>100%/);
  assert.match(mixer, /<canvas id="studio-vu-canvas"/);
  assert.match(mixer, /id="studio-vu-db">-∞ dB/);
  assert.match(mixer, /<button[^>]+id="studio-vu-clip"[^>]*>CLIP/);
  assert.match(mixer, /<strong>0 dB<\/strong>/);
  const [comp] = mixer.match(/class="studio-vu-header"[\s\S]*?<button[^>]+id="btn-master-comp"[\s\S]*?<\/button>/);
  assert.match(comp, /<span>COMP<\/span>/);
  assert.deepEqual([...comp.matchAll(/class="led-dot( on-cyan)?" id="comp-led-([1-3])"/g)]
    .map(([, lit, led]) => [Number(led), Boolean(lit)]), [[1, true], [2, false], [3, false]]);
  assert.doesNotMatch(html, /id="(?:btn-master-(?:clean|clip)|studio-master-mode-row)"/);
  const css = await readFile(new URL('css/modals.css', root), 'utf8');
  assert.match(css, /#studio-vu-canvas\s*\{[^}]*height:\s*(18|19|20)px/);
  assert.equal(t('studio.masterCompLevel', 'es', { level: 3 }), 'COMP, nivel 3 de 3');
  assert.equal(t('studio.masterCompLevel', 'en', { level: 3 }), 'COMP, level 3 of 3');
  assert.equal(t('studio.masterOutput', 'es'), 'SALIDA');
  assert.equal(t('studio.masterOutput', 'en'), 'OUTPUT');
});

test('la captura de maqueta abre el micro crudo y aplica un pasaaltos fijo de 40 Hz', async () => {
  const [source, devices] = await Promise.all(['js/demo-recorder.js', 'js/mic-devices.js']
    .map(file => readFile(new URL(file, root), 'utf8')));
  const start = source.slice(source.indexOf('export async function startDemoRecording'),
    source.indexOf('export async function stopDemoRecording'));
  assert.match(start, /await acquireVocalMicrophoneStream\(/);
  assert.match(devices, /const audio = \{\s*echoCancellation:\s*false,\s*noiseSuppression:\s*false,\s*autoGainControl:\s*false\s*\}/);
  assert.match(devices, /getUserMedia\(\{\s*audio\s*\}\)/);
  assert.match(start, /micHighpass\.type\s*=\s*'highpass';\s*micHighpass\.frequency\.setValueAtTime\(40,/);
  assert.doesNotMatch(start, /micFilterLevel|gateThreshold/);
});

test('CONFIG ofrece selección de micro, comprobación de señal y vista previa vertical bilingüe', () => {
  const config = html.slice(html.indexOf('id="config-settings"'), html.indexOf('id="modal-sessions"'));
  assert.deepEqual([...config.matchAll(/data-mic-source="([^"]+)"/g)].map(([, source]) => source), ['auto', 'internal', 'external']);
  for (const id of ['btn-test-mic', 'config-mic-status', 'config-mic-level', 'btn-test-camera', 'config-camera-zoom-val']) {
    assert.ok(config.includes(`id="${id}"`));
  }
  assert.match(config, /id="config-camera-zoom" min="55" max="150" value="78"/);
  assert.match(config, /id="config-camera-preview-wrap" hidden/);
  assert.match(config, /<canvas id="config-camera-preview-canvas" width="180" height="320"/);
  for (const key of ['config.mic.test', 'config.mic.fallback', 'config.cameraZoom', 'config.camera.test', 'config.camera.stopTest']) {
    for (const lang of languages) assert.notEqual(t(key, lang), key);
    assert.notEqual(t(key, 'es'), t(key, 'en'));
  }
});

test('la Guía rápida y los cuatro bloques bilingües apuntan a controles reales', () => {
  assert.deepEqual(QUICK_START_STEPS.map(({ target }) => target), [
    '.keyboard-zone', '#btn-play-mode', '.module-tonality', '#btn-beat-dice'
  ]);
  assert.deepEqual(Object.entries(HELP_BLOCKS).map(([block, steps]) => [block, steps.length]), [
    ['cancion', 7], ['panel', 5], ['studio', 3], ['expression', 3], ['config', 5]
  ]);
  assert.deepEqual([...html.matchAll(/data-help-block="([^"]+)"/g)].map(([, block]) => block), Object.keys(HELP_BLOCKS));
  for (const id of ['modal-help-hub', 'btn-help-quickstart', 'btn-close-help-hub-done',
    'tutorial-decision', 'btn-tutorial-start-dice', 'btn-tutorial-open-advanced']) {
    assert.ok(ids.has(id), `Falta #${id}`);
  }
  for (const { target, es, en } of [...QUICK_START_STEPS, ...Object.values(HELP_BLOCKS).flat()]) {
    for (const selector of target.split(', ')) {
      if (selector.startsWith('#')) assert.ok(ids.has(selector.slice(1)), `Falta ${selector}`);
      else assert.match(html, new RegExp(`class="[^"]*\\b${selector.slice(1)}\\b`));
    }
    for (const key of ['title', 'body']) {
      assert.ok(es[key] && en[key]);
      assert.notEqual(es[key], en[key]);
    }
  }

  assert.match(HELP_BLOCKS.expression[0].es.body, /micrófono.*20 segundos.*rojo.*naranja.*amarillo.*verde.*afinar/i);
  assert.match(HELP_BLOCKS.expression[0].en.body, /microphone.*20-second.*red.*orange.*yellow.*green.*tune/i);
  assert.match(HELP_BLOCKS.panel.at(-1).es.body, /32 progresiones/);
  assert.match(HELP_BLOCKS.panel.at(-1).en.body, /32 progressions/);
  assert.match(QUICK_START_STEPS.at(-1).es.body, /conserva tu octava/);
  assert.match(QUICK_START_STEPS.at(-1).en.body, /keeps your octave/);
  assert.equal(t('tutorial.startDice', 'es'), '¡Pulsa Dado 🎲 y empieza!');
  assert.equal(t('tutorial.advanced', 'es'), 'Opciones avanzadas / Más información');
});

test('la Guía rápida y sus recorridos devuelven el foco al Centro de Ayuda', context => {
  const { lang, playMode, rootSemitone, scaleMode, tutorialDone } = getState();
  let focused;
  const element = () => Object.assign(new EventTarget(), {
    hidden: true,
    disabled: false,
    style: {},
    dataset: {},
    classList: { toggle() {} },
    offsetHeight: 140,
    offsetWidth: 344,
    getBoundingClientRect: () => ({ left: 10, right: 180, top: 10, bottom: 40, width: 360, height: 640 }),
    focus() { focused = this; }
  });
  const el = Object.fromEntries(idList.map(id => [id, element()]));
  const parts = Object.fromEntries(['.tutorial-spotlight', '.tutorial-pointer', '.tutorial-card']
    .map(selector => [selector, element()]));
  const blocks = Object.entries(HELP_BLOCKS).map(([name, steps]) => {
    const button = element();
    button.dataset.helpBlock = name;
    return { name, steps, button };
  });
  const overlay = el['tutorial-overlay'];
  const hub = el['modal-help-hub'];
  const chassis = el['orbita-chassis'];
  const help = el['btn-open-help'];
  const next = el['btn-tutorial-next'];
  const decision = el['tutorial-decision'];
  const title = el['tutorial-step-title'];
  const body = el['tutorial-step-body'];
  overlay.querySelector = selector => parts[selector];
  hub.querySelectorAll = () => blocks.map(({ button }) => button);
  hub.querySelector = selector => blocks.find(({ name }) => selector === `[data-help-block="${name}"]`).button;
  globalThis.window = new EventTarget();
  globalThis.document = Object.assign(new EventTarget(), {
    getElementById: id => el[id],
    querySelectorAll: () => [element()]
  });
  context.after(() => {
    overlay.hidden = true;
    setState({ lang, playMode, rootSemitone, scaleMode, tutorialDone });
    delete globalThis.window;
    delete globalThis.document;
  });
  const click = control => control.dispatchEvent(new Event('click'));
  const checkStep = step => {
    assert.equal(title.textContent, step.title);
    assert.equal(body.textContent, step.body);
    assert.equal(decision.hidden, true);
  };

  setState({ lang: 'es', tutorialDone: false });
  const startFirstUse = initTutorial();
  startFirstUse();
  assert.equal(chassis.inert, true);
  assert.equal(overlay.hidden, false);
  checkStep(QUICK_START_STEPS[0].es);
  setState({ lang: 'en' });
  checkStep(QUICK_START_STEPS[0].en);

  for (const language of languages) {
    setState({ lang: language });
    click(help);
    for (const step of QUICK_START_STEPS) {
      checkStep(step[language]);
      click(next);
    }
    assert.equal(title.textContent, t('tutorial.decision.title', language));
    assert.equal(body.textContent, t('tutorial.decision.body', language));
    assert.equal(decision.hidden, false);
    assert.equal(next.hidden, true);
    assert.equal(focused, el['btn-tutorial-start-dice']);
    click(el['btn-tutorial-open-advanced']);
    assert.equal(getState().tutorialDone, true);
    assert.equal(overlay.hidden, true);
    assert.equal(hub.hidden, false);
    assert.equal(chassis.inert, true);

    for (const { name, steps, button } of blocks) {
      if (name === 'cancion') continue;
      click(button);
      assert.equal(hub.hidden, true);
      assert.equal(overlay.hidden, false);
      for (const step of steps) {
        checkStep(step[language]);
        click(next);
      }
      assert.equal(overlay.hidden, true);
      assert.equal(hub.hidden, false);
      assert.equal(focused, button);
    }
  }

  const song = blocks.find(({ name }) => name === 'cancion').button;
  const detector = el['modal-tonality'];
  const prev = el['btn-tutorial-prev'];
  let defaultSuggested = false;
  document.addEventListener('orbita:tonality-guide-default', event => { defaultSuggested = event.detail; });
  el['btn-play-mode'].click = () => setState({ playMode: 'chord' });
  el['btn-open-tonality'].click = () => { detector.hidden = false; };
  el['btn-close-tonality'].click = () => {
    detector.hidden = true;
    document.dispatchEvent(new Event('orbita:tonality-closed'));
  };
  el['btn-apply-major'].click = () => {
    assert.equal(defaultSuggested, true);
    setState({ rootSemitone: 0, scaleMode: 'M' });
    detector.hidden = true;
    document.dispatchEvent(new Event('orbita:tonality-applied'));
  };
  setState({ playMode: 'melody', rootSemitone: 7, scaleMode: 'm' });
  click(song);
  checkStep(HELP_BLOCKS.cancion[0].en);
  assert.equal(getState().playMode, 'chord');
  assert.equal(prev.disabled, false);
  click(prev);
  assert.equal(hub.hidden, false);
  assert.equal(focused, song);
  click(song);
  click(next);
  checkStep(HELP_BLOCKS.cancion[1].en);
  click(next);
  checkStep(HELP_BLOCKS.cancion[2].en);
  assert.equal(detector.hidden, false);
  assert.equal(next.disabled, false);
  assert.equal(next.textContent, t('common.next', 'en'));
  click(next);
  const chooseKey = { ...HELP_BLOCKS.cancion[3].en, body: t('tutorial.defaultKey', 'en') };
  checkStep(chooseKey);
  assert.equal(defaultSuggested, true);
  assert.equal(detector.hidden, false);
  assert.equal(getState().rootSemitone, 7);
  click(next);
  checkStep(HELP_BLOCKS.cancion[4].en);
  assert.equal(getState().rootSemitone, 0);
  assert.equal(getState().scaleMode, 'M');
  assert.equal(defaultSuggested, false);
  assert.equal(detector.hidden, true);
  click(prev);
  checkStep(chooseKey);
  click(prev);
  checkStep(HELP_BLOCKS.cancion[2].en);
  assert.equal(detector.hidden, false);
  click(prev);
  checkStep(HELP_BLOCKS.cancion[1].en);
  assert.equal(detector.hidden, true);
  click(next);
  click(el['btn-tutorial-skip']);
  assert.equal(detector.hidden, true);
  assert.equal(hub.hidden, false);
  assert.equal(chassis.inert, true);
  assert.equal(focused, song);

  click(el['btn-help-quickstart']);
  checkStep(QUICK_START_STEPS[0].en);
  assert.equal(hub.hidden, true);
  for (const step of QUICK_START_STEPS) click(next);
  click(el['btn-tutorial-skip']);
  assert.equal(overlay.hidden, true);
  assert.equal(chassis.inert, false);
  assert.equal(focused, help);
});
