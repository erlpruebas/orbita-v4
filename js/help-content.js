/** Textos y controles de la Guía rápida y los recorridos del Centro de Ayuda. */

function step(target, [esTitle, esBody], [enTitle, enBody]) {
  return { target, es: { title: esTitle, body: esBody }, en: { title: enTitle, body: enBody } };
}

function flowStep(target, advance, [esTitle, esBody], [enTitle, enBody], active) {
  return {
    target,
    advance,
    es: { title: esTitle, body: esBody },
    en: { title: enTitle, body: enBody },
    ...(active ? { activeBody: { es: { title: active[0][0], body: active[0][1] }, en: { title: active[1][0], body: active[1][1] } } } : {})
  };
}

const tonality = step('.module-tonality',
  ['Tonalidad', 'Elige la nota raíz con las flechas. El selector alterna Mayor (M), menor (m) y Custom (🔧). En Custom puedes asignar un acorde M, m o 7 a cada tecla desde CONFIG.'],
  ['Key', 'Choose the root note with the arrows. The selector cycles through Major (M), minor (m) and Custom (🔧). In Custom, assign an M, m or 7 chord to each key in Settings.']
);

export const QUICK_START_STEPS = Object.freeze([
  step('.keyboard-zone',
    ['Toca el teclado', 'Las siete teclas del teclado diatónico siguen la tonalidad elegida. Puedes tocar notas y acordes siempre afinados con ella.'],
    ['Play the keyboard', 'The seven diatonic keys follow the selected key, so the notes and chords you play stay in tune with it.']),
  step('#btn-play-mode',
    ['Notas o acordes', 'Pulsa el selector para alternar entre Notas (Melodía), donde cada tecla toca una nota, y Acordes, donde cada tecla toca un acorde completo.'],
    ['Notes or chords', 'Tap the selector to switch between Notes (Melody), where each key plays a single note, and Chords, where each key plays a full chord.']),
  tonality,
  step('#btn-beat-dice',
    ['Dado Mágico 🎲', 'Pulsa 🎲 para generar al instante un beat completo con batería, sonido, acompañamiento y progresión. El teclado pasa a Melodía y conserva tu octava.'],
    ['Magic Dice 🎲', 'Tap 🎲 to instantly generate a full beat with drums, a sound, accompaniment and a progression. The keyboard switches to Melody and keeps your octave.'])
]);

export const HELP_BLOCKS = Object.freeze({
  cancion: [
    flowStep('#btn-play-mode', 'melody',
      ['1 · Saca el tono: modo Melodía', 'Pulsa el selector de modo hasta que quede en Melodía. Es el modo para tocar notas sueltas y cantar encima.'],
      ['1 · Find your key: Melody mode', 'Tap the mode selector until it shows Melody. That is the mode for playing single notes and singing along.']),
    flowStep('#btn-open-tonality', 'tonalityOpen',
      ['1 · Saca el tono: abre la Clave de Sol', 'Pulsa el botón 𝄞 de la cabecera para abrir el detector de tonalidad.'],
      ['1 · Find your key: open the Treble Clef', 'Tap the 𝄞 button in the header to open the key detector.']),
    flowStep('#btn-mic-toggle', 'micDetected',
      ['1 · Saca el tono: abre el micrófono y canta', 'Pulsa el micrófono y canta o tararea unos segundos. Si el permiso falla, reinténtalo o sigue con la tonalidad actual.'],
      ['1 · Find your key: open the mic and sing', 'Tap the microphone and sing or hum for a few seconds. If permission fails, retry it or continue with the current key.'],
      [['Sigue cantando o tarareando', 'Te estoy escuchando. Tararea una melodía sencilla unos segundos hasta que el detector estime tu tonalidad. Con 10–20 s de canto la estimación se estabiliza.'], ['Keep singing or humming', 'I am listening. Hum a simple melody for a few seconds until the detector estimates your key. With 10–20 s of singing the estimate stabilizes.']]),
    flowStep('#btn-apply-major, #btn-apply-minor', 'applied',
      ['1 · Saca el tono: acepta el tono', 'Elige MAYOR o MENOR según la estimación (y la 2.ª opción si dudas). Al aplicar, la escala del teclado se ajusta a tu tono.'],
      ['1 · Find your key: accept the key', 'Choose MAJOR or MINOR from the estimate (or the 2nd choice if unsure). Applying sets the keyboard scale to your key.']),
    flowStep('#tempo-screen', 'tapValid',
      ['2 · Marca el ritmo', 'Toca varias veces seguidas la pantalla de tempo al ritmo de tu canción. Cuando el tempo sea válido podrás avanzar; sigue tocando para afinarlo.'],
      ['2 · Set the rhythm', 'Tap the tempo display repeatedly in time with your song. Once the tempo is valid you can move on; keep tapping to fine-tune it.']),
    flowStep('#btn-drum-toggle', 'drumOn',
      ['3 · Toca y canta: pulsa Play', 'Pulsa ▶ en la batería para que suene la base a tu tempo.'],
      ['3 · Play and sing: press Play', 'Tap ▶ on the drums so the backing plays at your tempo.']),
    flowStep('.keyboard-zone', 'final',
      ['3 · Toca y canta', 'Toca el teclado y canta encima. Si quieres acordes, cambia el selector de modo cuando acabes. Pulsa Listo cuando quieras seguir tocando.'],
      ['3 · Play and sing', 'Play the keyboard and sing along. If you want chords, switch the mode selector when you finish. Tap Done when you are ready to keep playing.'])
  ],
  panel: [
    step('.module-left-stack',
      ['Modo, efectos y acompañamiento', 'Alterna entre Melodía y Acordes. El Humanizador varía el tiempo y la intensidad. La Reverb añade ambiente. En Acompañamiento, 0 es Manual y del 1 al 9 se activan patrones que siguen el grado que tocas o la progresión.'],
      ['Mode, effects and accompaniment', 'Switch between Melody and Chords. Humanize varies timing and intensity. Reverb adds ambience. Set Accompaniment to 0 for Manual or select 1–9 for patterns that follow the degree you play or the progression.']),
    tonality,
    step('#btn-oct-up, #btn-sound-up',
      ['Octava y sonido', 'Las flechas de Octava mueven el teclado entre −2 y +2. Las de Sonido recorren los huecos 1–9, que puedes llenar con tus favoritos del banco de 50 sonidos.'],
      ['Octave and sound', 'The Octave arrows move the keyboard between −2 and +2. The Sound arrows cycle through slots 1–9, which you can fill with favorites from the bank of 50 sounds.']),
    step('#tempo-screen, #btn-drum-toggle',
      ['Tempo, metrónomo y baterías 2026', 'Ajusta el BPM con las flechas o con toques seguidos sobre la pantalla de tempo. Activa el metrónomo para oír el pulso del transporte o la precuenta. Pulsa ▶ en Batería y prueba el 808 de Trap o el Log Drum de Amapiano.'],
      ['Tempo, metronome and 2026 drums', 'Set the BPM with the arrows or by tapping the tempo display. Turn on the metronome to hear the beat during playback or the count-in. Press ▶ in Drums and try the Trap 808 or the Amapiano Log Drum.']),
    step('.hw-status-strip, .prog-widget',
      ['Pantalla OLED y progresiones', 'El OLED muestra el sonido, el acompañamiento, la batería y la progresión activos. Junto al teclado, elige una de las 32 progresiones con ▲ y ▼ y pulsa ▶ para iniciar la armonía automática. El 0 indica que la progresión está desactivada.'],
      ['OLED display and progressions', 'The OLED shows the active sound, accompaniment, drums and progression. Beside the keys, choose one of the 32 progressions with ▲ and ▼, then press ▶ to start the automatic harmony. 0 means the progression is off.'])
  ],
  studio: [
    step('.module-looper',
      ['Los cuatro controles del Looper', 'Pulsa Grabar para capturar un bucle. Con ▶/■ reproduces o paras el bucle y la pista externa. La carpeta 📁 carga una pista de audio y la papelera borra el bucle y la pista.'],
      ['The four Looper controls', 'Press Record to capture a loop. Use ▶/■ to play or stop the loop and the backing track. The folder 📁 loads an external audio track and the trash button clears the loop and the track.']),
    step('#btn-demo-rec',
      ['Grabador de Maqueta', 'El micrófono graba voz y música tras la precuenta 1-2-3-4. En el estudio puedes aplicar el Filtro de Voz multietapa y Eco/Chorus, vigilar el medidor VU y ajustar COMP. Con la cámara activa puedes crear un vídeo 9:16 en cuatro estilos.'],
      ['Demo Recorder', 'The microphone button records vocals and music after a 1-2-3-4 count-in. In the studio, use the multistage Voice Filter and Echo/Chorus, watch the VU meter and adjust COMP. With the camera on, you can make a 9:16 short video in four styles.']),
    step('#btn-open-sessions',
      ['Sesiones y canciones', 'Abre la carpeta para guardar la configuración y el bucle como canción. Desde ahí puedes volver a abrir, renombrar o borrar las sesiones guardadas en este dispositivo.'],
      ['Sessions and songs', 'Open the folder to save your settings and loop as a song. From there you can reopen, rename or delete sessions saved on this device.'])
  ],
  expression: [
    step('#btn-open-tonality',
      ['𝄞 Clave de Sol', 'Abre el micrófono y canta o toca. La estadística de notas usa una ventana de 20 segundos. El mapa de calor va de rojo (mínima presencia), naranja y amarillo a verde (nota dominante). Aplica la tonalidad estimada o toca una nota de referencia para afinar.'],
      ['𝄞 Treble Clef', 'Turn on the microphone and sing or play. Note statistics use a rolling 20-second window. The heat map goes from red (lowest presence) through orange and yellow to green (dominant note). Apply the estimated key or play a reference note to tune.']),
    step('#btn-yaxis',
      ['Expresión con el Eje Y', 'Pulsa el selector para elegir Filtro, Volumen o Distorsión. Mantén una tecla pulsada y desliza el dedo en vertical para controlar el efecto elegido.'],
      ['Y-axis expression', 'Tap the selector to choose Filter, Volume or Drive. Hold down a key and slide your finger vertically to control the selected effect.']),
    step('#btn-keystrike',
      ['Automático / Key-Strike ⚡', 'Con el rayo encendido, Key-Strike añade un golpe inicial al tocar con un patrón de acompañamiento. Apágalo para usar Pure Gate, que deja sonar el patrón por sí solo.'],
      ['Automatic / Key-Strike ⚡', 'With the bolt on, Key-Strike adds an initial hit when you play with an accompaniment pattern. Turn it off for Pure Gate, which plays the pattern on its own.'])
  ],
  config: [
    step('#btn-open-config',
      ['Banco 50 → 9 y teclado Custom', 'Elige hasta nueve favoritos de cada banco de 50 sonidos, acompañamientos y baterías. En CONFIG, edita los intervalos de las siete teclas Custom y elige la calidad M, m o 7 de cada acorde.'],
      ['50 → 9 bank and Custom keyboard', 'Pick up to nine favorites from each bank of 50 sounds, accompaniments and drum patterns. In Settings, edit the seven Custom key intervals and choose the M, m or 7 quality of each chord.']),
    step('#btn-open-config',
      ['Armonizador y motor de beats', 'El Armonizador automático ajusta las notas de Melodía al acorde activo. Elige el Rendimiento (Eco, Normal o Estudio) y ajusta la octava de progresión. El Sidechain reduce el volumen del instrumento al sonar el bombo y el Fill añade un remate cada cuatro compases.'],
      ['Harmonizer and beat engine', 'The Automatic Harmonizer fits Melody notes to the active chord. Choose a Performance mode (Eco, Normal or Studio) and set the progression octave. Sidechain lowers the instrument volume on kick hits and Fill adds a drum break every four bars.']),
    step('#btn-open-config',
      ['Micrófono y encuadre de cámara', 'Selecciona Auto, Interno o Externo para el micrófono. Si la entrada externa queda en silencio, se prueba el interno cuando está disponible. Ajusta el zoom entre 55% y 150% y comprueba el encuadre con la vista previa 9:16.'],
      ['Microphone and camera framing', 'Choose Auto, Internal or External for the microphone. If the external input is silent, the internal mic is tried when available. Set zoom from 55% to 150% and check the framing in the 9:16 preview.']),
    step('#btn-open-config',
      ['Cómo cambiar de banco', 'En CONFIG, abre SONIDOS, ACOMP. o BATERÍAS y toca una fila para dejar tu favorito en el hueco activo (1–9). El dado 🎲 de cada pestaña cambia solo el hueco 9 sin tocar tus favoritos, y las flechas del panel recorren los huecos 1–9.'],
      ['How to change banks', 'In Settings, open SOUNDS, ACCOMP. or DRUMS and tap a row to place your favorite in the active slot (1–9). Each tab’s 🎲 dice only changes slot 9 and leaves your favorites untouched, and the panel arrows cycle through slots 1–9.']),
    step('#btn-open-tonality',
      ['Detección automática de tono', 'Pulsa 𝄞, canta o tararea 10–20 segundos y la app estima tu tonalidad. Pulsa APLICAR en el par superior (o en la 2.ª opción si dudas) y la escala del teclado se ajusta sola.'],
      ['Automatic key detection', 'Tap 𝄞, sing or hum for 10–20 seconds and the app estimates your key. Tap APPLY on the top pair (or the 2nd choice if unsure) and the keyboard scale adjusts itself.'])
  ]
});
