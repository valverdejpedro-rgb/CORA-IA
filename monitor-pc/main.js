// CORA Monitor: ventana que muestra el monitor del PC donde corre CORA-IA.
// La pantalla (/panel) la sirve CORA-IA misma, así que siempre está al día sin reinstalar esta app.
// Usa Electron 22, la última versión que funciona en Windows 7, 8 y 8.1.
const { app, BrowserWindow, Menu, shell } = require('electron');
const path = require('path');

let win;
const inicio = (cambiar) => win.loadFile(path.join(__dirname, 'index.html'), { query: cambiar ? { cambiar: '1' } : {} });

function crear() {
  win = new BrowserWindow({
    width: 780, height: 840, minWidth: 420, minHeight: 500, backgroundColor: '#050b14', title: 'CORA Monitor',
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
  });
  win.maximize(); // ocupa toda la pantalla
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'CORA Monitor', submenu: [
      { label: 'Cambiar de PC', click: () => inicio(true) },
      { label: 'Recargar', accelerator: 'F5', click: () => win.reload() },
      { type: 'separator' },
      { label: 'Salir', role: 'quit' },
    ] },
  ]));
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  // Si el PC no responde al cargar el panel, se vuelve a la pantalla de conexión con un aviso
  win.webContents.on('did-fail-load', (_e, code, _d, url, isMain) => {
    if (isMain && code !== -3 && /^http:/.test(url)) win.loadFile(path.join(__dirname, 'index.html'), { query: { error: '1' } });
  });
  inicio(false);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.setAppUserModelId('com.pedro.coramonitor'); // necesario para las notificaciones de Windows
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(crear);
  app.on('window-all-closed', () => app.quit());
}
