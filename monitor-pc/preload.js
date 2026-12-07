// Puente mínimo: la pantalla solo puede pedir que se abra el teclado táctil de Windows
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('coraTeclado', { abrir: () => ipcRenderer.invoke('teclado:abrir') });
