// The only bridge the app's own frame has to the app. Web pages in the panels get none.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('frame', {
  send: (message) => ipcRenderer.send('frame', message),
  onState: (handler) => ipcRenderer.on('state', (_event, state) => handler(state)),
  onPlay: (handler) => ipcRenderer.on('play', (_event, sound) => handler(sound))
});
