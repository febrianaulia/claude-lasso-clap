const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  // Overlay renderer -> main
  ready: () => ipcRenderer.send('overlay-ready'),
  reportMicState: (active) => ipcRenderer.send('mic-state', Boolean(active)),
  reportClap: () => ipcRenderer.send('clap-flash'),

  // Main -> overlay renderer
  onPositions: (cb) => ipcRenderer.on('set-positions', (_e, payload) => cb(payload)),
  onManualWhip: (cb) => ipcRenderer.on('manual-whip', () => cb()),
  onToggleMic: (cb) => ipcRenderer.on('toggle-mic', () => cb()),
  onSetSfx: (cb) => ipcRenderer.on('set-sfx', (_e, enabled) => cb(enabled)),
  onSetSensitivity: (cb) => ipcRenderer.on('set-sensitivity', (_e, val) => cb(val)),

  // Handle windows -> main
  startDragHandle: (char) => ipcRenderer.send('handle-drag-start', char),
  moveHandle: (char, dx, dy) => ipcRenderer.send('handle-drag-move', { char, dx, dy }),
  endDragHandle: (char) => ipcRenderer.send('handle-drag-end', char),
  quickClickHandle: () => ipcRenderer.send('handle-quick-click'),
  openContextMenu: () => ipcRenderer.send('handle-context-menu'),

  // Main -> handle windows
  onHandleState: (cb) => ipcRenderer.on('handle-state', (_e, payload) => cb(payload)),
});
