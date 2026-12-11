/** Guía rápida y recorridos sobre los controles del chasis. */

import { rollBeatDice } from './beat-dice.js';
import { HELP_BLOCKS, QUICK_START_STEPS } from './help-content.js';
import { resolveLang, t } from './i18n.js';
import { getState, setState, subscribe } from './state.js';
import { startOrRestartBeatTransport } from './clock-looper.js';
import { isMicListening, stopMicrophoneCapture, toggleMicrophoneCapture } from './tonality-mic.js';
import { handleTapTempo } from './ui-deck.js';

const clamp = (value, min, max) => Math.max(min, Math.min(value, max));

function keepFocusIn(dialog, onClose) {
  dialog.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
    }
    if (event.key !== 'Tab') return;

    const buttons = [...dialog.querySelectorAll('button:enabled')].filter(button => !button.closest('[hidden]'));
    const first = buttons[0];
    const last = buttons.at(-1);
    if (event.shiftKey ? event.target === first : event.target === last) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    }
  });
}

export function initTutorial() {
  const chassis = document.getElementById('orbita-chassis');
  const overlay = document.getElementById('tutorial-overlay');
  const hub = document.getElementById('modal-help-hub');
  const headerHelp = document.getElementById('btn-open-help');
  const quickStart = document.getElementById('btn-help-quickstart');
  const spotlight = overlay.querySelector('.tutorial-spotlight');
  const pointer = overlay.querySelector('.tutorial-pointer');
  const card = overlay.querySelector('.tutorial-card');
  const count = document.getElementById('tutorial-step-count');
  const title = document.getElementById('tutorial-step-title');
  const body = document.getElementById('tutorial-step-body');
  const decision = document.getElementById('tutorial-decision');
  const skip = document.getElementById('btn-tutorial-skip');
  const prev = document.getElementById('btn-tutorial-prev');
  const next = document.getElementById('btn-tutorial-next');
  const startDice = document.getElementById('btn-tutorial-start-dice');
  let activeBlock = null;
  let stepIndex = 0;

  const steps = () => activeBlock ? HELP_BLOCKS[activeBlock] : QUICK_START_STEPS;

  function positionTutorial() {
    if (overlay.hidden) return;
    const { width, height } = overlay.getBoundingClientRect();
    const step = steps()[stepIndex];
    const edge = 8;
    const gap = 10;
    card.style.width = '';
    card.style.maxHeight = '';
    pointer.hidden = true;

    if (!step) {
      card.style.left = `${(width - card.offsetWidth) / 2}px`;
      card.style.top = `${(height - card.offsetHeight) / 2}px`;
      return;
    }

    const targets = Array.from(document.querySelectorAll(step.target), el => el.getBoundingClientRect());
    const left = Math.max(2, Math.min(...targets.map(rect => rect.left)) - 3);
    const right = Math.min(width - 2, Math.max(...targets.map(rect => rect.right)) + 3);
    const top = Math.max(2, Math.min(...targets.map(rect => rect.top)) - 3);
    const bottom = Math.min(height - 2, Math.max(...targets.map(rect => rect.bottom)) + 3);
    Object.assign(spotlight.style, {
      left: `${left}px`, top: `${top}px`, width: `${right - left}px`, height: `${bottom - top}px`
    });

    const above = top - gap - edge;
    const below = height - bottom - gap - edge;
    const before = left - gap - edge;
    const after = width - right - gap - edge;
    const showBelow = below >= card.offsetHeight || below >= above;
    const verticalSpace = showBelow ? below : above;
    const sideSpace = Math.max(before, after);
    const centerX = (left + right) / 2;
    let x = centerX - card.offsetWidth / 2;
    let y = showBelow ? bottom + gap : top - gap - card.offsetHeight;

    if (verticalSpace < card.offsetHeight && sideSpace >= 210) {
      card.style.width = `${Math.min(sideSpace, card.offsetWidth)}px`;
      x = before >= after ? left - gap - card.offsetWidth : right + gap;
      y = (top + bottom - card.offsetHeight) / 2;
    } else {
      if (verticalSpace >= 120) card.style.maxHeight = `${verticalSpace}px`;
      y = showBelow ? bottom + gap : top - gap - card.offsetHeight;
      if (verticalSpace >= card.offsetHeight) {
        const cardLeft = clamp(x, edge, width - card.offsetWidth - edge);
        const pointX = clamp(centerX, cardLeft + 12, cardLeft + card.offsetWidth - 12);
        pointer.dataset.side = showBelow ? 'top' : 'bottom';
        pointer.style.left = `${pointX}px`;
        pointer.style.top = `${showBelow ? y : y + card.offsetHeight}px`;
        pointer.hidden = false;
      }
    }

    card.style.left = `${clamp(x, edge, width - card.offsetWidth - edge)}px`;
    card.style.top = `${clamp(y, edge, height - card.offsetHeight - edge)}px`;
  }

  function renderTutorial() {
    const { lang } = getState();
    const tour = steps();
    const step = tour[stepIndex];
    const isDecision = !step;
    spotlight.hidden = isDecision;
    overlay.classList.toggle('is-decision', isDecision);
    decision.hidden = !isDecision;
    next.hidden = isDecision;
    prev.disabled = stepIndex === 0;
    count.textContent = step
      ? t('tutorial.progress', lang, { step: stepIndex + 1, total: tour.length })
      : t('help.quickstart', lang);
    const copy = step?.[resolveLang(lang)];
    title.textContent = copy?.title ?? t('tutorial.decision.title', lang);
    body.textContent = copy?.body ?? t('tutorial.decision.body', lang);
    const isBlockEnd = activeBlock && stepIndex === tour.length - 1;
    next.textContent = t(isBlockEnd ? 'tutorial.finish' : 'common.next', lang);
    skip.textContent = t(isDecision ? 'tutorial.silent' : 'tutorial.skip', lang);
    card.scrollTop = 0;
    positionTutorial();
  }

  function showTour(block = null) {
    activeBlock = block;
    stepIndex = 0;
    chassis.inert = true;
    hub.hidden = true;
    overlay.hidden = false;
    renderTutorial();
    next.focus({ preventScroll: true });
  }

  const startTutorial = () => showTour();

  function showHub(focusTarget = quickStart) {
    setState({ tutorialDone: true });
    overlay.hidden = true;
    hub.hidden = false;
    focusTarget.focus({ preventScroll: true });
  }

  function closeHelp() {
    setState({ tutorialDone: true });
    if (qsListening) { stopMicrophoneCapture(); qsListening = false; }
    overlay.hidden = true;
    hub.hidden = true;
    chassis.inert = false;
    headerHelp.focus({ preventScroll: true });
  }

  function finishTour() {
    if (activeBlock) showHub(hub.querySelector(`[data-help-block="${activeBlock}"]`));
    else closeHelp();
  }

  headerHelp.addEventListener('click', startTutorial);
  quickStart.addEventListener('click', startTutorial);
  for (const button of hub.querySelectorAll('[data-help-block]')) {
    button.addEventListener('click', () => showTour(button.dataset.helpBlock));
  }
  document.getElementById('btn-close-help-hub').addEventListener('click', closeHelp);
  document.getElementById('btn-close-help-hub-done').addEventListener('click', closeHelp);
  hub.addEventListener('click', event => {
    if (event.target === hub) closeHelp();
  });

  // --- Tu canción en 3 pasos: tararear (tono) → tap tempo → tocar (sin grabar) ---
  const qsPanel = document.getElementById('quick-song-panel');
  const qsHumBtn = document.getElementById('qs-hum-btn');
  const qsHumStatus = document.getElementById('qs-hum-status');
  const qsApplyBtn = document.getElementById('qs-apply-btn');
  const qsTapBtn = document.getElementById('qs-tap-btn');
  const qsBpm = document.getElementById('qs-bpm');
  const qsPlayBtn = document.getElementById('qs-play-btn');
  let qsDetected = null;
  let qsListening = false;

  function renderQuickSong() {
    const { lang, bpm } = getState();
    qsBpm.textContent = t('help.qs.bpm', lang, { bpm });
    qsApplyBtn.hidden = !qsDetected;
    if (qsDetected) qsApplyBtn.textContent = t('help.qs.applyKey', lang, { pair: qsDetected.combinedLabel });
  }

  document.getElementById('btn-quick-song')?.addEventListener('click', () => {
    qsPanel.hidden = !qsPanel.hidden;
    if (!qsPanel.hidden) { renderQuickSong(); qsPanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
  });

  qsHumBtn?.addEventListener('click', async () => {
    const { lang } = getState();
    if (qsListening) { stopMicrophoneCapture(); qsListening = false; return; }
    qsHumStatus.textContent = t('help.qs.humListening', lang);
    const res = await toggleMicrophoneCapture(snapshot => {
      qsListening = Boolean(snapshot?.isListening);
      if (snapshot?.detected) {
        qsDetected = snapshot.detected;
        qsHumStatus.textContent = t('help.qs.humDetected', lang, { pair: snapshot.detected.combinedLabel });
        renderQuickSong();
      } else if (qsListening) {
        qsHumStatus.textContent = t('help.qs.humListening', lang);
      }
    });
    qsListening = Boolean(res?.ok && isMicListening());
    if (!res?.ok) qsHumStatus.textContent = t('help.qs.humError', lang);
  });

  qsApplyBtn?.addEventListener('click', () => {
    if (!qsDetected) return;
    setState({ rootSemitone: qsDetected.preferredRoot, scaleMode: qsDetected.preferredMode });
  });

  qsTapBtn?.addEventListener('click', () => { handleTapTempo(); renderQuickSong(); });

  qsPlayBtn?.addEventListener('click', () => {
    if (qsListening) { stopMicrophoneCapture(); qsListening = false; }
    setState({ playMode: 'melody' });
    closeHelp();
    startOrRestartBeatTransport({});
  });

  skip.addEventListener('click', finishTour);
  prev.addEventListener('click', () => {
    stepIndex -= 1;
    renderTutorial();
    if (prev.disabled) next.focus({ preventScroll: true });
  });
  next.addEventListener('click', () => {
    if (activeBlock && stepIndex === steps().length - 1) {
      finishTour();
      return;
    }
    stepIndex += 1;
    renderTutorial();
    if (next.hidden) startDice.focus({ preventScroll: true });
  });

  startDice.addEventListener('click', () => {
    closeHelp();
    rollBeatDice();
  });
  document.getElementById('btn-tutorial-open-advanced').addEventListener('click', () => showHub());
  keepFocusIn(overlay, finishTour);
  keepFocusIn(hub, closeHelp);
  window.addEventListener('resize', positionTutorial);
  window.visualViewport?.addEventListener('resize', positionTutorial);
  subscribe((_state, keys) => {
    if (!overlay.hidden && keys.includes('lang')) renderTutorial();
  });

  return startTutorial;
}
