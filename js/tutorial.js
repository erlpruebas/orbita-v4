/** Guía rápida y recorridos sobre los controles del chasis. */

import { rollBeatDice } from './beat-dice.js';
import { HELP_BLOCKS, QUICK_START_STEPS } from './help-content.js';
import { resolveLang, t } from './i18n.js';
import { getState, setState, subscribe } from './state.js';
import { clearTonalityBuffer, computeTonalityAnalysis, isMicListening, stopMicrophoneCapture } from './tonality-mic.js';
import { resetTapTempo } from './ui-deck.js';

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

    const target = isCancionAt('applied') && cancionDefaultKey ? '#btn-apply-major' : step.target;
    const targets = Array.from(document.querySelectorAll(target), el => el.getBoundingClientRect());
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
    prev.disabled = stepIndex === 0 && !isCancion();
    count.textContent = step
      ? t('tutorial.progress', lang, { step: stepIndex + 1, total: tour.length })
      : t('help.quickstart', lang);
    const listening = isCancion() && step?.advance === 'micDetected' && isMicListening();
    const copy = listening && step.activeBody ? step.activeBody[resolveLang(lang)] : step?.[resolveLang(lang)];
    title.textContent = copy?.title ?? t('tutorial.decision.title', lang);
    body.textContent = isCancionAt('applied') && cancionDefaultKey
      ? t('tutorial.defaultKey', lang)
      : copy?.body ?? t('tutorial.decision.body', lang);
    const isBlockEnd = activeBlock && stepIndex === tour.length - 1;
    next.textContent = t(isBlockEnd && !isCancion() ? 'tutorial.finish' : 'common.next', lang);
    skip.textContent = t(isDecision ? 'tutorial.silent' : 'tutorial.skip', lang);
    card.scrollTop = 0;
    positionTutorial();
  }

  function showTour(block = null) {
    if (block === 'cancion') selectChords();
    activeBlock = block;
    stepIndex = 0;
    chassis.inert = block !== 'cancion';
    overlay.classList.toggle('is-interactive', block === 'cancion');
    hub.hidden = true;
    overlay.hidden = false;
    stopCancionPoll();
    if (isCancion()) cancionTimer = setInterval(pollCancion, 400);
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
    stopCancionPoll();
    overlay.hidden = true;
    hub.hidden = true;
    chassis.inert = false;
    headerHelp.focus({ preventScroll: true });
  }

  function finishTour() {
    stopCancionPoll();
    if (isCancion()) {
      overlay.hidden = true;
      setCancionDefaultKey(false);
      closeCancionDetector();
      chassis.inert = true;
    }
    if (activeBlock) showHub(hub.querySelector(`[data-help-block="${activeBlock}"]`));
    else closeHelp();
  }

  // --- Tu canción en 3 pasos: globos sobre controles reales, avance por estado/eventos ---
  let cancionDefaultKey = false;
  let cancionTimer = null;

  const isCancion = () => activeBlock === 'cancion';
  const cancionStep = () => steps()[stepIndex];
  const isCancionAt = advance => isCancion() && !overlay.hidden && cancionStep()?.advance === advance;
  const cancionIndex = advance => steps().findIndex(step => step.advance === advance);
  const tonalityModal = () => document.getElementById('modal-tonality');

  function selectChords() {
    if (getState().playMode !== 'chord') document.getElementById('btn-play-mode').click();
  }

  function closeCancionDetector() {
    if (tonalityModal()?.hidden === false) document.getElementById('btn-close-tonality').click();
    else stopMicrophoneCapture();
  }

  function setCancionDefaultKey(enabled) {
    if (cancionDefaultKey === enabled) return;
    cancionDefaultKey = enabled;
    document.dispatchEvent(new CustomEvent('orbita:tonality-guide-default', { detail: enabled }));
  }

  function goToCancionStep(index) {
    stepIndex = index;
    const { advance } = cancionStep();
    const detectorOpen = tonalityModal()?.hidden === false;
    if (advance !== 'applied') setCancionDefaultKey(false);
    if (advance === 'micDetected' || advance === 'applied') {
      if (!detectorOpen) document.getElementById('btn-open-tonality').click();
      if (advance === 'micDetected') {
        clearTonalityBuffer();
      } else {
        const needsDefault = !computeTonalityAnalysis().detected;
        if (needsDefault) stopMicrophoneCapture();
        setCancionDefaultKey(needsDefault);
      }
    } else if (detectorOpen) {
      closeCancionDetector();
    }
    if (advance === 'tapValid') resetTapTempo();
    renderTutorial();
  }

  function pollCancion() {
    if (!isCancion() || overlay.hidden) return;
    if (isCancionAt('tonalityOpen') && tonalityModal()?.hidden === false) {
      goToCancionStep(stepIndex + 1);
    } else if (isCancionAt('micDetected') && computeTonalityAnalysis().detected) {
      goToCancionStep(stepIndex + 1);
    } else if (isCancionAt('micDetected')) {
      renderTutorial();
    } else if (isCancionAt('applied') && cancionDefaultKey && computeTonalityAnalysis().detected) {
      setCancionDefaultKey(false);
      renderTutorial();
    } else {
      positionTutorial();
    }
  }

  function stopCancionPoll() {
    if (cancionTimer) clearInterval(cancionTimer);
    cancionTimer = null;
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


  skip.addEventListener('click', finishTour);
  prev.addEventListener('click', () => {
    if (stepIndex === 0) {
      if (isCancion()) finishTour();
      return;
    }
    if (isCancion()) {
      goToCancionStep(stepIndex - 1);
    } else {
      stepIndex -= 1;
      renderTutorial();
    }
    if (prev.disabled) next.focus({ preventScroll: true });
  });
  next.addEventListener('click', () => {
    if (activeBlock && stepIndex === steps().length - 1) {
      finishTour();
      return;
    }
    if (isCancion()) {
      if (isCancionAt('applied') && cancionDefaultKey) {
        document.getElementById('btn-apply-major').click();
        return;
      }
      const selectMode = isCancionAt('chord');
      goToCancionStep(stepIndex + 1);
      if (selectMode) selectChords();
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
    if ((isCancionAt('chord') && keys.includes('playMode') && getState().playMode === 'chord')
      || (isCancionAt('drumOn') && keys.includes('drumPlaying') && getState().drumPlaying)) {
      goToCancionStep(stepIndex + 1);
    }
  });

  document.addEventListener?.('orbita:tonality-applied', () => {
    if (isCancionAt('applied') || isCancionAt('micDetected')) {
      goToCancionStep(cancionIndex('tapValid'));
    }
  });
  document.addEventListener?.('orbita:tap-valid', () => {
    if (isCancionAt('tapValid')) goToCancionStep(stepIndex + 1);
  });
  document.addEventListener?.('orbita:tonality-closed', () => {
    if (isCancionAt('micDetected') || isCancionAt('applied')) {
      goToCancionStep(cancionIndex('tonalityOpen'));
    }
  });

  return startTutorial;
}
