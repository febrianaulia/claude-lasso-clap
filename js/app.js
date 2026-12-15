import { LassoScene } from './scene.js';
import { ClapDetector } from './audio.js';
import { SoundFX } from './sfx.js';

const STORAGE_SENS_KEY = 'claude-lasso-sensitivity';
const STORAGE_POS_KEY = 'claude-lasso-positions-2d';

const params = new URLSearchParams(window.location.search);
const IS_FLOATING_PARAM = params.get('floating') === '1';
const IS_TRANSPARENT = params.get('transparent') === '1';
const IS_NATIVE = params.get('native') === '1';
const IS_ELECTRON = params.get('electron') === '1';
const IS_FREE2D_NATIVE = params.get('free2d') === '1';

if (IS_TRANSPARENT) {
  document.documentElement.classList.add('transparent-mode');
  document.body.classList.add('transparent-mode');
}
if (IS_FLOATING_PARAM) {
  document.body.classList.add('floating-mode');
  const overlayEl = document.getElementById('start-overlay');
  if (overlayEl) overlayEl.classList.add('hidden');
}
if (IS_FREE2D_NATIVE) {
  document.body.classList.add('free2d-native');
}

const els = {
  stageWrapper: document.getElementById('stage-wrapper'),
  canvas: document.getElementById('stage'),
  startOverlay: document.getElementById('start-overlay'),
  pipPlaceholder: document.getElementById('pip-placeholder'),
  btnPipReturn: document.getElementById('btn-pip-return'),
  btnOverlayMic: document.getElementById('btn-overlay-mic'),
  btnOverlayDemo: document.getElementById('btn-overlay-demo'),
  btnMicToggle: document.getElementById('btn-mic-toggle'),
  btnMicLabel: document.getElementById('btn-mic-label'),
  btnManualWhip: document.getElementById('btn-manual-whip'),
  btnFloatingToggle: document.getElementById('btn-floating-toggle'),
  btnFloatingLabel: document.getElementById('btn-floating-label'),
  btnSfxToggle: document.getElementById('btn-sfx-toggle'),
  iconSoundOn: document.getElementById('icon-sound-on'),
  iconSoundOff: document.getElementById('icon-sound-off'),
  micBadge: document.getElementById('mic-badge'),
  micBadgeText: document.getElementById('mic-badge-text'),
  whipCount: document.getElementById('whip-count'),
  comboCount: document.getElementById('combo-count'),
  comboPill: document.getElementById('combo-pill'),
  meterStatus: document.getElementById('meter-status'),
  meterBaseline: document.getElementById('meter-baseline'),
  meterFill: document.getElementById('meter-fill'),
  meterPeak: document.getElementById('meter-peak'),
  meterThreshold: document.getElementById('meter-threshold'),
  sensitivitySlider: document.getElementById('sensitivity-slider'),
  sensitivityValue: document.getElementById('sensitivity-value'),
  distanceSlider: document.getElementById('distance-slider'),
  distanceValue: document.getElementById('distance-value'),
  micSelect: document.getElementById('mic-select'),
  toast: document.getElementById('toast'),
  floatingHud: document.getElementById('floating-hud'),
  hudMic: document.getElementById('hud-mic'),
  hudMicLabel: document.getElementById('hud-mic-label'),
  hudWhip: document.getElementById('hud-whip'),
  hudSfx: document.getElementById('hud-sfx'),
  hudGap: document.getElementById('hud-gap'),
  hudSens: document.getElementById('hud-sens'),
  hudClose: document.getElementById('hud-close'),
  dragPill: document.getElementById('drag-pill'),
};

const sfx = new SoundFX();
const scene = new LassoScene(els.canvas, {
  transparent: IS_TRANSPARENT,
  compact: IS_FLOATING_PARAM,
  free2dNative: IS_FREE2D_NATIVE,
});

let totalWhips = 0;
let combo = 0;
let lastWhipAt = 0;
let comboResetTimer = null;
let badgeFlashTimer = null;
let toastTimer = null;

// Floating Window (Picture-in-Picture) state
let docPipWindow = null;
let videoPipEl = null;
let nativeMicActive = false;

// Restore saved sensitivity (safe under custom WKURLSchemeHandler too)
let savedSens = NaN;
try {
  savedSens = Number(localStorage.getItem(STORAGE_SENS_KEY));
} catch {}
if (!Number.isNaN(savedSens) && savedSens >= 15 && savedSens <= 95) {
  els.sensitivitySlider.value = String(savedSens);
  els.hudSens.value = String(savedSens);
}

function postNative(action, payload = {}) {
  if (!IS_NATIVE) return false;
  const handler = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.nativeBridge;
  if (handler) {
    handler.postMessage({ action, ...payload });
    return true;
  }
  return false;
}

function showToast(message, isError = false, duration = 3600) {
  if (!els.toast) return;
  els.toast.textContent = message;
  els.toast.classList.toggle('error', isError);
  els.toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.classList.add('hidden');
  }, duration);
}

function syncDistanceUI(norm) {
  const pct = Math.round(Math.max(0, Math.min(1, norm)) * 100);
  if (els.distanceSlider) els.distanceSlider.value = String(pct);
  if (els.distanceValue) els.distanceValue.textContent = `${pct}%`;
  if (els.hudGap) els.hudGap.value = String(pct);
}

function saveCharacterPositions() {
  if (IS_NATIVE || IS_ELECTRON) return;
  try {
    localStorage.setItem(
      STORAGE_POS_KEY,
      JSON.stringify({ cowboy: scene.cowboyPos, claude: scene.claudePos })
    );
  } catch {}
}

function restoreCharacterPositions() {
  if (IS_NATIVE || IS_ELECTRON) return;
  try {
    const raw = localStorage.getItem(STORAGE_POS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed.cowboy && parsed.claude) {
        scene.setCharacterPositions(parsed.cowboy, parsed.claude);
      }
    }
  } catch {}
  syncDistanceUI(scene.getDistanceNorm());
}

function updateDistanceFromSlider(pctValue) {
  const norm = Math.max(0, Math.min(100, Number(pctValue) || 0)) / 100;
  syncDistanceUI(norm);
  if (IS_NATIVE) {
    postNative('setGap', { norm });
  } else {
    scene.setDistanceNorm(norm);
    saveCharacterPositions();
  }
}

function updateThresholdMarker(value) {
  const sens = Number(value ?? els.sensitivitySlider.value);
  els.sensitivitySlider.value = String(sens);
  els.hudSens.value = String(sens);
  detector.setSensitivity(sens);
  els.sensitivityValue.textContent = `${sens}%`;
  const thresholdPct = Math.round(detector.getThreshold() * 100);
  els.meterThreshold.style.left = `${thresholdPct}%`;
  try {
    localStorage.setItem(STORAGE_SENS_KEY, String(sens));
  } catch {}
  postNative('setSensitivity', { value: sens });
}

function isMicCurrentlyActive() {
  return IS_NATIVE ? nativeMicActive : detector.active;
}

function fireWhip({ intensity = 1, source = 'clap' } = {}) {
  const now = performance.now();
  if (now - lastWhipAt < 1800) {
    combo += 1;
  } else {
    combo = 1;
  }
  lastWhipAt = now;
  totalWhips += 1;

  els.whipCount.textContent = String(totalWhips);
  els.comboCount.textContent = `x${combo}`;
  els.comboPill.classList.toggle('hot', combo >= 3);

  clearTimeout(comboResetTimer);
  comboResetTimer = setTimeout(() => {
    combo = 0;
    els.comboCount.textContent = 'x0';
    els.comboPill.classList.remove('hot');
  }, 2100);

  // Prevent laptop speaker whip SFX from looping back into the microphone
  if (detector.active) {
    detector.suppressFor(sfx.enabled ? 460 : 240);
  }
  if (IS_NATIVE) {
    postNative('suppress', { ms: sfx.enabled ? 460 : 240 });
  }

  const isTurbo = combo >= 4;
  sfx.playWhoosh(isTurbo);
  scene.triggerWhip({ combo, intensity, source });

  if (source === 'clap') {
    if (IS_ELECTRON && window.electronAPI) {
      window.electronAPI.reportClap();
    }
    els.micBadge.classList.add('triggered');
    els.micBadgeText.textContent = 'CLAP!';
    els.meterStatus.textContent = '👏 CLAP DETECTED!';
    els.meterStatus.classList.add('clap-flash');
    if (els.dragPill) els.dragPill.classList.add('clap-flash');

    clearTimeout(badgeFlashTimer);
    badgeFlashTimer = setTimeout(() => {
      els.micBadge.classList.remove('triggered');
      if (els.dragPill) els.dragPill.classList.remove('clap-flash');
      if (isMicCurrentlyActive()) {
        els.micBadgeText.textContent = 'MIC ON';
        els.meterStatus.textContent = 'Clap your hands!';
      }
      els.meterStatus.classList.remove('clap-flash');
    }, 340);
  }
}

// Sync whip crack SFX with exact visual impact frame on Claude Code
scene.onImpact = ({ combo: hitCombo, isTurbo }) => {
  if (detector.active && sfx.enabled) {
    detector.suppressFor(320);
  }
  if (IS_NATIVE && sfx.enabled) {
    postNative('suppress', { ms: 320 });
  }
  sfx.playWhipCrack({ isTurbo, combo: hitCombo });
};

const detector = new ClapDetector({
  onClap: ({ intensity }) => {
    fireWhip({ intensity, source: 'clap' });
  },
  onLevel: ({ score, baseline, peak, threshold }) => {
    els.meterFill.style.width = `${Math.round(score * 100)}%`;
    els.meterBaseline.style.width = `${Math.round(baseline * 100)}%`;
    els.meterThreshold.style.left = `${Math.round(threshold * 100)}%`;

    if (peak > 0.04) {
      els.meterPeak.style.opacity = '1';
      els.meterPeak.style.left = `${Math.min(99, Math.round(peak * 100))}%`;
    } else {
      els.meterPeak.style.opacity = '0';
    }

    scene.setMicState(detector.active, score);
  },
  onError: (err) => {
    setMicUI(false);
    showToast(err.message, true, 5200);
  },
});

function setMicUI(active) {
  els.btnMicToggle.classList.toggle('listening', active);
  els.btnMicLabel.textContent = active ? 'Disable Mic' : 'Enable Mic';
  els.micBadge.classList.toggle('active', active);
  els.micBadge.classList.remove('triggered');
  els.micBadgeText.textContent = active ? 'MIC ON' : 'MIC OFF';
  els.meterStatus.textContent = active ? 'Clap your hands!' : 'Mic off (press Space / click stage)';
  els.hudMic.classList.toggle('active', active);
  els.hudMicLabel.textContent = active ? 'Mic ON' : 'Mic';
  if (els.dragPill) els.dragPill.classList.toggle('mic-on', active);
  if (IS_ELECTRON && window.electronAPI) {
    window.electronAPI.reportMicState(active);
  }
  scene.setMicState(active, 0);
}

function setSfxUI(enabled) {
  sfx.setEnabled(enabled);
  els.btnSfxToggle.setAttribute('aria-pressed', String(enabled));
  els.btnSfxToggle.classList.toggle('muted', !enabled);
  els.iconSoundOn.classList.toggle('hidden', !enabled);
  els.iconSoundOff.classList.toggle('hidden', enabled);
  els.hudSfx.textContent = enabled ? '🔊' : '🔇';
}

async function populateMicrophones(selectedId = '') {
  const inputs = await detector.listInputDevices();
  if (inputs.length <= 1) {
    els.micSelect.classList.add('hidden');
    return;
  }
  els.micSelect.innerHTML = '';
  inputs.forEach((dev, i) => {
    const opt = document.createElement('option');
    opt.value = dev.deviceId;
    opt.textContent = dev.label || `Microphone ${i + 1}`;
    if (dev.deviceId === selectedId) opt.selected = true;
    els.micSelect.appendChild(opt);
  });
  els.micSelect.classList.remove('hidden');
}

async function enableMic(deviceId = '') {
  if (IS_NATIVE) {
    postNative('startMic', { sensitivity: Number(els.hudSens.value) });
    return;
  }
  els.meterStatus.textContent = 'Requesting mic permission...';
  const ok = await detector.start(deviceId);
  if (ok) {
    els.startOverlay.classList.add('hidden');
    setMicUI(true);
    await populateMicrophones(deviceId);
    showToast('Microphone active! Try clapping your hands 👏', false, 3000);
  }
}

function disableMic() {
  if (IS_NATIVE) {
    postNative('stopMic');
    return;
  }
  detector.stop();
  setMicUI(false);
  showToast('Microphone turned off.', false, 2000);
}

// =========================================================================
// FLOATING WINDOW (Always-on-Top Picture-in-Picture) Support
// =========================================================================

function setFloatingButtonState(active) {
  els.btnFloatingToggle.classList.toggle('active', active);
  els.btnFloatingLabel.textContent = active ? 'Close Float' : 'Floating';
}

function closeFloatingWindow() {
  if (IS_NATIVE) {
    postNative('close');
    return;
  }
  if (docPipWindow) {
    try {
      docPipWindow.close();
    } catch {}
    restoreStageFromDocPiP();
    return;
  }
  if (document.pictureInPictureElement) {
    document.exitPictureInPicture().catch(() => {});
  }
  setFloatingButtonState(false);
}

function restoreStageFromDocPiP() {
  if (!docPipWindow) return;
  docPipWindow = null;

  // Move canvas & floating HUD cleanly back into the main stage wrapper
  els.stageWrapper.prepend(els.floatingHud);
  els.stageWrapper.prepend(els.canvas);
  els.pipPlaceholder.classList.add('hidden');
  setFloatingButtonState(false);
  scene.setFloatingMode({ transparent: IS_TRANSPARENT, compact: IS_FLOATING_PARAM });
}

async function openDocumentPiP() {
  const pipWin = await window.documentPictureInPicture.requestWindow({
    width: 480,
    height: 245,
    disallowReturnToOpener: false,
  });

  // Copy stylesheets into the floating PiP window
  [...document.styleSheets].forEach((sheet) => {
    try {
      if (sheet.href) {
        const link = pipWin.document.createElement('link');
        link.rel = 'stylesheet';
        link.href = sheet.href;
        pipWin.document.head.appendChild(link);
      } else {
        const style = pipWin.document.createElement('style');
        style.textContent = [...sheet.cssRules].map((r) => r.cssText).join('\n');
        pipWin.document.head.appendChild(style);
      }
    } catch {}
  });

  pipWin.document.title = 'Claude Code Lasso — Floating';
  pipWin.document.body.classList.add('pip-window');

  const container = pipWin.document.createElement('div');
  container.className = 'stage-wrapper';
  container.style.width = '100vw';
  container.style.height = '100vh';
  container.appendChild(els.canvas);
  container.appendChild(els.floatingHud);
  pipWin.document.body.appendChild(container);

  docPipWindow = pipWin;
  els.startOverlay.classList.add('hidden');
  els.pipPlaceholder.classList.remove('hidden');
  setFloatingButtonState(true);
  scene.setFloatingMode({ transparent: false, compact: true });

  pipWin.addEventListener('resize', () => {
    scene.resize();
  });

  pipWin.addEventListener('keydown', (e) => {
    if (e.code === 'Space') {
      e.preventDefault();
      fireWhip({ intensity: 1.05, source: 'manual' });
    }
  });

  pipWin.addEventListener('pagehide', () => {
    restoreStageFromDocPiP();
  });
}

async function openVideoPiP() {
  if (!videoPipEl) {
    videoPipEl = document.createElement('video');
    videoPipEl.muted = true;
    videoPipEl.playsInline = true;
    videoPipEl.style.position = 'fixed';
    videoPipEl.style.width = '1px';
    videoPipEl.style.height = '1px';
    videoPipEl.style.opacity = '0';
    videoPipEl.style.pointerEvents = 'none';
    document.body.appendChild(videoPipEl);

    videoPipEl.addEventListener('leavepictureinpicture', () => {
      setFloatingButtonState(false);
      scene.setFloatingMode({ transparent: IS_TRANSPARENT, compact: IS_FLOATING_PARAM });
    });
  }

  scene.setFloatingMode({ transparent: false, compact: true });
  const stream = els.canvas.captureStream(60);
  videoPipEl.srcObject = stream;
  await videoPipEl.play();
  await videoPipEl.requestPictureInPicture();
  els.startOverlay.classList.add('hidden');
  setFloatingButtonState(true);
}

async function toggleFloatingWindow() {
  if (docPipWindow || document.pictureInPictureElement) {
    closeFloatingWindow();
    return;
  }

  try {
    if ('documentPictureInPicture' in window) {
      await openDocumentPiP();
    } else if (document.pictureInPictureEnabled && typeof els.canvas.captureStream === 'function') {
      await openVideoPiP();
    } else {
      // Compact standalone popup fallback
      window.open(
        `${window.location.origin}${window.location.pathname}?floating=1`,
        'claude-lasso-floating',
        'popup=yes,width=480,height=245,resizable=yes'
      );
    }
  } catch (err) {
    showToast('Failed to open Floating Window: ' + (err?.message || 'not supported in this browser.'), true, 4200);
  }
}

// =========================================================================
// Native macOS Transparent Floating App Bridge (?native=1)
// =========================================================================

// Native macOS Transparent Floating App Bridge (?native=1)
if (IS_NATIVE && els.floatingHud) {
  els.floatingHud.addEventListener('mouseenter', () => postNative('hudHover', { hovering: true }));
  els.floatingHud.addEventListener('mouseleave', () => postNative('hudHover', { hovering: false }));
}

window.__nativeBridge = {
  onClap(intensity = 1) {
    fireWhip({ intensity: Number(intensity) || 1, source: 'clap' });
  },
  onManualWhip() {
    fireWhip({ intensity: 1.05, source: 'manual' });
  },
  onLevel(score = 0) {
    scene.setMicState(nativeMicActive, Number(score) || 0);
  },
  onMicState(active, errMsg = '') {
    nativeMicActive = Boolean(active);
    setMicUI(nativeMicActive);
    if (errMsg) {
      showToast(errMsg, true, 4800);
    }
  },
  setSfx(enabled) {
    setSfxUI(Boolean(enabled));
  },
  setPositions(cowboyX, cowboyY, claudeX, claudeY, scale, dragging = false) {
    scene.setNativePositions({
      cowboyX: Number(cowboyX),
      cowboyY: Number(cowboyY),
      claudeX: Number(claudeX),
      claudeY: Number(claudeY),
      scale: Number(scale),
      dragging: Boolean(dragging),
    });
  },
};

// Event listeners
els.btnOverlayMic.addEventListener('click', () => {
  enableMic(els.micSelect.value);
});

els.btnOverlayDemo.addEventListener('click', () => {
  els.startOverlay.classList.add('hidden');
  showToast('Demo mode active — click stage or press Space to whip!', false, 3200);
});

els.btnMicToggle.addEventListener('click', () => {
  if (isMicCurrentlyActive()) disableMic();
  else enableMic(els.micSelect.value);
});

els.hudMic.addEventListener('click', (e) => {
  e.stopPropagation();
  if (isMicCurrentlyActive()) disableMic();
  else enableMic(els.micSelect.value);
});

els.btnManualWhip.addEventListener('click', () => {
  els.startOverlay.classList.add('hidden');
  fireWhip({ intensity: 1.05, source: 'manual' });
});

els.hudWhip.addEventListener('click', (e) => {
  e.stopPropagation();
  fireWhip({ intensity: 1.05, source: 'manual' });
});

els.btnFloatingToggle.addEventListener('click', () => {
  toggleFloatingWindow();
});

els.btnPipReturn.addEventListener('click', () => {
  closeFloatingWindow();
});

els.hudClose.addEventListener('click', (e) => {
  e.stopPropagation();
  closeFloatingWindow();
});

// Interactive Canvas: Drag either character FREELY IN 2D (anywhere on stage!), or click to whip!
let pointerDownPos = null;
let dragOffset = { x: 0, y: 0 };
let pendingDragChar = null;
let activeDragChar = null;
let suppressNextClick = false;

function getCanvasCoords(e) {
  const rect = els.canvas.getBoundingClientRect();
  return {
    x: e.clientX - rect.left,
    y: e.clientY - rect.top,
  };
}

els.canvas.addEventListener('pointerdown', (e) => {
  if (IS_NATIVE) return;
  if (!els.startOverlay.classList.contains('hidden')) return;
  const pt = getCanvasCoords(e);
  pointerDownPos = { x: e.clientX, y: e.clientY };
  pendingDragChar = scene.hitTestCharacter(pt.x, pt.y);
  activeDragChar = null;
  if (pendingDragChar) {
    const geom = scene._getStageGeometry();
    const anchorX = pendingDragChar === 'cowboy' ? geom.cowboyX : geom.claudeX;
    const anchorY = pendingDragChar === 'cowboy' ? geom.cowboyY : geom.claudeY;
    dragOffset = { x: anchorX - pt.x, y: anchorY - pt.y };
    if (els.canvas.setPointerCapture) {
      try {
        els.canvas.setPointerCapture(e.pointerId);
      } catch {}
    }
  }
});

els.canvas.addEventListener('pointermove', (e) => {
  if (IS_NATIVE) return;
  if (!els.startOverlay.classList.contains('hidden')) return;
  const pt = getCanvasCoords(e);

  if (pendingDragChar && pointerDownPos) {
    const moveDist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
    if (!activeDragChar && moveDist > 5) {
      activeDragChar = pendingDragChar;
      scene.setDragState({ draggingChar: activeDragChar });
      els.canvas.style.cursor = 'grabbing';
    }
    if (activeDragChar) {
      const norm = scene.dragCharacterTo(activeDragChar, pt.x + dragOffset.x, pt.y + dragOffset.y);
      syncDistanceUI(norm);
      return;
    }
  }

  // Hover hint cursor when pointing over either character
  const hovered = scene.hitTestCharacter(pt.x, pt.y);
  scene.setDragState({ hoveredChar: hovered });
  els.canvas.style.cursor = hovered ? 'grab' : 'pointer';
});

function finishCharacterDrag(e) {
  if (activeDragChar) {
    saveCharacterPositions();
    suppressNextClick = true;
    setTimeout(() => {
      suppressNextClick = false;
    }, 80);
  }
  if (e && els.canvas.releasePointerCapture) {
    try {
      els.canvas.releasePointerCapture(e.pointerId);
    } catch {}
  }
  pendingDragChar = null;
  activeDragChar = null;
  pointerDownPos = null;
  scene.setDragState({ draggingChar: null });
}

els.canvas.addEventListener('pointerup', finishCharacterDrag);
els.canvas.addEventListener('pointercancel', finishCharacterDrag);
els.canvas.addEventListener('pointerleave', () => {
  if (!activeDragChar) {
    scene.setDragState({ hoveredChar: null });
  }
});

els.canvas.addEventListener('click', () => {
  if (IS_NATIVE) return;
  if (suppressNextClick) return;
  if (!els.startOverlay.classList.contains('hidden')) return;
  fireWhip({ intensity: 1.0, source: 'manual' });
});

els.btnSfxToggle.addEventListener('click', () => {
  const next = !sfx.enabled;
  setSfxUI(next);
  showToast(next ? 'Whip sound on 🔊' : 'Whip sound muted 🔇', false, 1800);
});

els.hudSfx.addEventListener('click', (e) => {
  e.stopPropagation();
  setSfxUI(!sfx.enabled);
});

els.sensitivitySlider.addEventListener('input', () => {
  updateThresholdMarker(els.sensitivitySlider.value);
});

els.hudSens.addEventListener('input', (e) => {
  e.stopPropagation();
  updateThresholdMarker(els.hudSens.value);
});

els.distanceSlider.addEventListener('input', () => {
  updateDistanceFromSlider(els.distanceSlider.value);
});

els.hudGap.addEventListener('input', (e) => {
  e.stopPropagation();
  updateDistanceFromSlider(els.hudGap.value);
});

els.micSelect.addEventListener('change', () => {
  if (detector.active) {
    enableMic(els.micSelect.value);
  }
});

window.addEventListener('keydown', (e) => {
  if (e.target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return;
  if (e.code === 'Space') {
    e.preventDefault();
    els.startOverlay.classList.add('hidden');
    fireWhip({ intensity: 1.05, source: 'manual' });
  } else if (e.key === 'm' || e.key === 'M') {
    if (isMicCurrentlyActive()) disableMic();
    else enableMic(els.micSelect.value);
  } else if (e.key === 's' || e.key === 'S') {
    setSfxUI(!sfx.enabled);
  } else if (e.key === 'f' || e.key === 'F') {
    if (!IS_NATIVE) toggleFloatingWindow();
  }
});

// Initialize UI & start 60fps canvas animation loop
updateThresholdMarker(els.sensitivitySlider.value);
restoreCharacterPositions();
setMicUI(false);
setSfxUI(true);
scene.start();

// In native transparent macOS app, notify Swift we are ready (Swift auto-starts mic!)
if (IS_NATIVE) {
  postNative('ready', { sensitivity: Number(els.hudSens.value) });
}

// In Electron Windows transparent floating app, wire IPC and auto-start laptop mic!
if (IS_ELECTRON && window.electronAPI) {
  window.electronAPI.onPositions((pos) => {
    scene.setNativePositions(pos);
  });
  window.electronAPI.onManualWhip(() => {
    fireWhip({ intensity: 1.05, source: 'manual' });
  });
  window.electronAPI.onToggleMic(() => {
    if (detector.active) disableMic();
    else enableMic();
  });
  window.electronAPI.onSetSfx((enabled) => {
    setSfxUI(Boolean(enabled));
  });
  window.electronAPI.onSetSensitivity((val) => {
    updateThresholdMarker(val);
  });
  window.electronAPI.ready();
  enableMic();
}
