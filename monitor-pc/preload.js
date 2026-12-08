// Puente mínimo: la pantalla solo puede pedir que se abra el teclado táctil de Windows
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('coraTeclado', { abrir: () => ipcRenderer.invoke('teclado:abrir') });
// Datos de conexión guardados en disco y control de la ventana
contextBridge.exposeInMainWorld('coraApp', {
  leer: () => ipcRenderer.invoke('conexion:leer'),
  guardar: (d) => ipcRenderer.invoke('conexion:guardar', d),
  pantalla: () => ipcRenderer.send('pantalla'),
  cambiar: () => ipcRenderer.send('cambiar'),
});
