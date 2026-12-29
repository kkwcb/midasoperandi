const {contextBridge, ipcRenderer} = require('electron')

// No Electron objects, filesystem calls or generic IPC exposed to the page.
contextBridge.exposeInMainWorld('subrosaDesktop', {
  send: request => ipcRenderer.send('subrosa:command', request),
  receive: callback => {
    ipcRenderer.on('subrosa:response', (_event, message) => callback(message))
  }
})
