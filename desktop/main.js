const { app, BrowserWindow, Tray, Menu, screen, ipcMain, session, nativeImage } = require('electron');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

// Prevent duplicate floating overlays if user double-clicks the desktop shortcut twice
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

// Allow Web Audio clap detection & whip SFX to start immediately without requiring a user click
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
};

let webServer = null;
let serverPort = 0;

let overlayWin = null;
let cowboyWin = null;
let claudeWin = null;
let tray = null;

let micActive = false;
let sfxEnabled = true;
let sensitivity = 65;
let sizePreset = 1; // 0: Small, 1: Normal, 2: Large
let clapFlashTimer = null;

const dragStarts = {
  cowboy: null,
  claude: null,
};

function getWebRoot() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'web');
  }
  return path.resolve(__dirname, '..');
}

function getSettingsPath() {
  return path.join(app.getPath('userData'), 'settings.json');
}

function loadSettings() {
  try {
    const raw = fs.readFileSync(getSettingsPath(), 'utf8');
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

function saveSettings(extra = {}) {
  const current = loadSettings();
  const next = {
    ...current,
    sizePreset,
    sensitivity,
    sfxEnabled,
    ...extra,
  };
  if (cowboyWin && !cowboyWin.isDestroyed()) {
    const [cx, cy] = cowboyWin.getPosition();
    next.cowboyX = cx;
    next.cowboyY = cy;
  }
  if (claudeWin && !claudeWin.isDestroyed()) {
    const [lx, ly] = claudeWin.getPosition();
    next.claudeX = lx;
    next.claudeY = ly;
  }
  try {
    fs.writeFileSync(getSettingsPath(), JSON.stringify(next, null, 2));
  } catch {}
}

function currentScale() {
  if (sizePreset === 0) return 0.78;
  if (sizePreset === 2) return 1.26;
  return 1.0;
}

function handleSizes() {
  const s = currentScale();
  return {
    cowboy: { width: Math.round(148 * s), height: Math.round(176 * s) },
    claude: { width: Math.round(144 * s), height: Math.round(122 * s) },
    footInset: Math.round(26 * s),
  };
}

function startLocalStaticServer() {
  const rootDir = getWebRoot();
  return new Promise((resolve, reject) => {
    webServer = http.createServer((req, res) => {
      try {
        const u = new URL(req.url || '/', 'http://127.0.0.1');
        let pathname = decodeURIComponent(u.pathname);
        if (pathname === '/') pathname = '/index.html';
        const resolved = path.resolve(rootDir, `.${pathname}`);
        if (!resolved.startsWith(rootDir)) {
          res.writeHead(403);
          res.end('Forbidden');
          return;
        }
        fs.readFile(resolved, (err, data) => {
          if (err) {
            res.writeHead(404);
            res.end('Not Found');
            return;
          }
          const ext = path.extname(resolved).toLowerCase();
          res.writeHead(200, {
            'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
            'Cache-Control': 'no-store',
          });
          res.end(data);
        });
      } catch {
        res.writeHead(500);
        res.end('Error');
      }
    });
    webServer.on('error', reject);
    webServer.listen(0, '127.0.0.1', () => {
      serverPort = webServer.address().port;
      resolve(serverPort);
    });
  });
}

function syncPositionsToOverlay(dragging = false) {
  if (!overlayWin || overlayWin.isDestroyed() || !cowboyWin || !claudeWin) return;
  const ovBounds = overlayWin.getBounds();
  const cwBounds = cowboyWin.getBounds();
  const clBounds = claudeWin.getBounds();
  const sizes = handleSizes();

  // Electron screen coordinates are top-left based (matching HTML5 Canvas directly!)
  const cowboyX = cwBounds.x + cwBounds.width * 0.5 - ovBounds.x;
  const cowboyY = cwBounds.y + cwBounds.height - sizes.footInset - ovBounds.y;
  const claudeX = clBounds.x + clBounds.width * 0.5 - ovBounds.x;
  const claudeY = clBounds.y + clBounds.height - sizes.footInset - ovBounds.y;

  overlayWin.webContents.send('set-positions', {
    cowboyX,
    cowboyY,
    claudeX,
    claudeY,
    scale: currentScale(),
    dragging,
  });
}

function broadcastHandleState(clapFlash = false) {
  const payload = { micActive, clapFlash };
  if (cowboyWin && !cowboyWin.isDestroyed()) {
    cowboyWin.webContents.send('handle-state', payload);
  }
  if (claudeWin && !claudeWin.isDestroyed()) {
    claudeWin.webContents.send('handle-state', payload);
  }
}

function buildAppMenu() {
  return Menu.buildFromTemplate([
    {
      label: micActive ? '🟢 Microphone: ON (Click to mute)' : '⚪ Microphone: OFF (Click to enable)',
      click: () => {
        if (overlayWin && !overlayWin.isDestroyed()) {
          overlayWin.webContents.send('toggle-mic');
        }
      },
    },
    {
      label: '⚡ Whip Now!',
      click: () => {
        if (overlayWin && !overlayWin.isDestroyed()) {
          overlayWin.webContents.send('manual-whip');
        }
      },
    },
    {
      label: sfxEnabled ? '🔊 Whip Sound: ON' : '🔇 Whip Sound: OFF',
      click: () => {
        sfxEnabled = !sfxEnabled;
        if (overlayWin && !overlayWin.isDestroyed()) {
          overlayWin.webContents.send('set-sfx', sfxEnabled);
        }
        saveSettings();
        refreshTrayMenu();
      },
    },
    { type: 'separator' },
    {
      label: 'Clap Sensitivity',
      submenu: [
        ['Low (35%)', 35],
        ['Medium (60%)', 60],
        ['Sensitive (75%)', 75],
        ['Very Sensitive (88%)', 88],
      ].map(([label, val]) => ({
        label,
        type: 'radio',
        checked: Math.abs(sensitivity - val) <= 8,
        click: () => {
          sensitivity = val;
          if (overlayWin && !overlayWin.isDestroyed()) {
            overlayWin.webContents.send('set-sensitivity', val);
          }
          saveSettings();
          refreshTrayMenu();
        },
      })),
    },
    {
      label: 'Character Size',
      submenu: [
        ['Small', 0],
        ['Normal', 1],
        ['Large', 2],
      ].map(([label, preset]) => ({
        label,
        type: 'radio',
        checked: sizePreset === preset,
        click: () => applySizePreset(preset),
      })),
    },
    {
      label: 'Quick Layout',
      submenu: [
        { label: 'Diagonal: Bottom-Left ↔ Top-Right', click: () => applyLayoutPreset(0) },
        { label: 'Diagonal: Top-Left ↔ Bottom-Right', click: () => applyLayoutPreset(1) },
        { label: 'Bottom-Left ↔ Bottom-Right', click: () => applyLayoutPreset(2) },
        { label: 'Center Side-by-Side', click: () => applyLayoutPreset(3) },
      ],
    },
    { type: 'separator' },
    {
      label: 'Quit Floating Lasso',
      click: () => app.quit(),
    },
  ]);
}

function refreshTrayMenu() {
  if (tray) {
    tray.setContextMenu(buildAppMenu());
  }
}

function applySizePreset(preset) {
  sizePreset = preset;
  const sizes = handleSizes();

  const cw = cowboyWin.getBounds();
  cowboyWin.setBounds({
    x: Math.round(cw.x + (cw.width - sizes.cowboy.width) * 0.5),
    y: Math.round(cw.y + (cw.height - sizes.cowboy.height)),
    width: sizes.cowboy.width,
    height: sizes.cowboy.height,
  });

  const cl = claudeWin.getBounds();
  claudeWin.setBounds({
    x: Math.round(cl.x + (cl.width - sizes.claude.width) * 0.5),
    y: Math.round(cl.y + (cl.height - sizes.claude.height)),
    width: sizes.claude.width,
    height: sizes.claude.height,
  });

  saveSettings();
  syncPositionsToOverlay(false);
  refreshTrayMenu();
}

function applyLayoutPreset(tag) {
  const wa = screen.getPrimaryDisplay().workArea;
  const sizes = handleSizes();
  const pad = 44;

  let c1, c2;
  if (tag === 0) {
    c1 = { x: wa.x + pad, y: wa.y + wa.height - sizes.cowboy.height - 20 };
    c2 = { x: wa.x + wa.width - sizes.claude.width - pad, y: wa.y + 20 };
  } else if (tag === 1) {
    c1 = { x: wa.x + pad, y: wa.y + 20 };
    c2 = { x: wa.x + wa.width - sizes.claude.width - pad, y: wa.y + wa.height - sizes.claude.height - 20 };
  } else if (tag === 2) {
    c1 = { x: wa.x + pad, y: wa.y + wa.height - sizes.cowboy.height - 20 };
    c2 = { x: wa.x + wa.width - sizes.claude.width - pad, y: wa.y + wa.height - sizes.claude.height - 20 };
  } else {
    c1 = { x: Math.round(wa.x + wa.width * 0.5 - 210), y: Math.round(wa.y + wa.height * 0.5 - sizes.cowboy.height * 0.5) };
    c2 = { x: Math.round(wa.x + wa.width * 0.5 + 75), y: Math.round(wa.y + wa.height * 0.5 - sizes.claude.height * 0.5) };
  }

  cowboyWin.setPosition(c1.x, c1.y);
  claudeWin.setPosition(c2.x, c2.y);
  saveSettings();
  syncPositionsToOverlay(false);
}

function createWindows() {
  const saved = loadSettings();
  if (typeof saved.sizePreset === 'number') sizePreset = saved.sizePreset;
  if (typeof saved.sensitivity === 'number') sensitivity = saved.sensitivity;
  if (typeof saved.sfxEnabled === 'boolean') sfxEnabled = saved.sfxEnabled;

  const display = screen.getPrimaryDisplay();
  const fullBounds = display.bounds;
  const wa = display.workArea;
  const sizes = handleSizes();

  // 1. Fullscreen transparent click-through overlay canvas
  // Note: height is `fullBounds.height - 1` so Windows DWM never treats the transparent
  // frameless window as exclusive fullscreen (which would turn transparency solid black).
  overlayWin = new BrowserWindow({
    x: fullBounds.x,
    y: fullBounds.y,
    width: fullBounds.width,
    height: Math.max(200, fullBounds.height - 1),
    transparent: true,
    frame: false,
    hasShadow: false,
    skipTaskbar: true,
    focusable: false,
    resizable: false,
    movable: false,
    alwaysOnTop: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  overlayWin.setAlwaysOnTop(true, 'screen-saver');
  overlayWin.setIgnoreMouseEvents(true);
  overlayWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlayWin.loadURL(`http://127.0.0.1:${serverPort}/index.html?floating=1&transparent=1&electron=1&free2d=1`);

  // 2. Two independent draggable character handle windows
  const defaultC1 = { x: wa.x + 64, y: wa.y + wa.height - sizes.cowboy.height - 28 };
  const defaultC2 = { x: wa.x + wa.width - sizes.claude.width - 64, y: wa.y + wa.height - sizes.claude.height - 28 };

  const c1Pos = typeof saved.cowboyX === 'number' && typeof saved.cowboyY === 'number'
    ? { x: saved.cowboyX, y: saved.cowboyY }
    : defaultC1;
  const c2Pos = typeof saved.claudeX === 'number' && typeof saved.claudeY === 'number'
    ? { x: saved.claudeX, y: saved.claudeY }
    : defaultC2;

  const makeHandle = (charName, pos, size) => {
    const win = new BrowserWindow({
      x: pos.x,
      y: pos.y,
      width: size.width,
      height: size.height,
      transparent: true,
      frame: false,
      hasShadow: false,
      skipTaskbar: true,
      resizable: false,
      alwaysOnTop: true,
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    win.setAlwaysOnTop(true, 'screen-saver', 1);
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    win.webContents.on('did-finish-load', () => {
      win.webContents.send('handle-state', { micActive, clapFlash: false });
    });
    win.loadFile(path.join(__dirname, 'handle.html'), { query: { char: charName } });
    return win;
  };

  cowboyWin = makeHandle('cowboy', c1Pos, sizes.cowboy);
  claudeWin = makeHandle('claude', c2Pos, sizes.claude);

  // 3. System Tray icon
  const iconPath = path.join(getWebRoot(), 'assets', 'icon.png');
  const trayImg = nativeImage.createFromPath(iconPath).resize({ width: 18, height: 18 });
  tray = new Tray(trayImg);
  tray.setToolTip('Claude Code Lasso — Clap to Whip!');
  refreshTrayMenu();
  tray.on('click', () => {
    if (overlayWin && !overlayWin.isDestroyed()) {
      overlayWin.webContents.send('manual-whip');
    }
  });
}

// IPC Wiring
ipcMain.on('overlay-ready', () => {
  syncPositionsToOverlay(false);
  overlayWin.webContents.send('set-sensitivity', sensitivity);
  overlayWin.webContents.send('set-sfx', sfxEnabled);
});

ipcMain.on('mic-state', (_e, active) => {
  micActive = Boolean(active);
  broadcastHandleState(false);
  refreshTrayMenu();
});

ipcMain.on('clap-flash', () => {
  broadcastHandleState(true);
  clearTimeout(clapFlashTimer);
  clapFlashTimer = setTimeout(() => {
    broadcastHandleState(false);
  }, 340);
});

ipcMain.on('handle-drag-start', (_e, char) => {
  const win = char === 'cowboy' ? cowboyWin : claudeWin;
  if (!win) return;
  const [x, y] = win.getPosition();
  dragStarts[char] = { x, y };
});

ipcMain.on('handle-drag-move', (_e, { char, dx, dy }) => {
  const win = char === 'cowboy' ? cowboyWin : claudeWin;
  const start = dragStarts[char];
  if (!win || !start) return;

  const wa = screen.getPrimaryDisplay().workArea;
  const targetSize = handleSizes()[char];
  const nextX = Math.max(wa.x - 16, Math.min(wa.x + wa.width - targetSize.width + 16, Math.round(start.x + dx)));
  const nextY = Math.max(wa.y - 12, Math.min(wa.y + wa.height - targetSize.height + 12, Math.round(start.y + dy)));

  // Use setBounds with explicit size to prevent Windows fractional-DPI window size drift
  win.setBounds({ x: nextX, y: nextY, width: targetSize.width, height: targetSize.height });
  syncPositionsToOverlay(true);
});

ipcMain.on('handle-drag-end', () => {
  syncPositionsToOverlay(false);
  saveSettings();
});

ipcMain.on('handle-quick-click', () => {
  if (overlayWin && !overlayWin.isDestroyed()) {
    overlayWin.webContents.send('manual-whip');
  }
});

ipcMain.on('handle-context-menu', () => {
  buildAppMenu().popup();
});

app.whenReady().then(async () => {
  // Automatically grant local microphone access for clap detection
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(permission === 'media' || permission === 'audioCapture');
  });

  await startLocalStaticServer();
  createWindows();

  screen.on('display-metrics-changed', () => {
    if (!overlayWin || overlayWin.isDestroyed()) return;
    const b = screen.getPrimaryDisplay().bounds;
    overlayWin.setBounds({ x: b.x, y: b.y, width: b.width, height: Math.max(200, b.height - 1) });
    syncPositionsToOverlay(false);
  });
});

app.on('window-all-closed', () => {
  if (webServer) webServer.close();
  app.quit();
});
