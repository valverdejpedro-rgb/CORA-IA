// CORA Monitor: ventana que muestra el monitor del PC donde corre CORA-IA.
// La pantalla (/panel) la sirve CORA-IA misma, así que siempre está al día sin reinstalar esta app.
// Usa Electron 22, la última versión que funciona en Windows 7, 8 y 8.1.
const { app, BrowserWindow, Menu, shell, ipcMain } = require('electron');
const fs = require('fs');
const { execFile } = require('child_process');
const path = require('path');

let win;

// Teclado de Windows de ESTA laptop: el táctil (Windows 10/11) y, si no se puede, el «Teclado en pantalla»
const PS_TACTIL = `$ErrorActionPreference='Stop'
$tip = Join-Path $env:CommonProgramFiles 'microsoft shared\\ink\\TabTip.exe'
if (-not (Get-Process TabTip -ErrorAction SilentlyContinue)) { Start-Process $tip; Start-Sleep -Milliseconds 800 }
Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; [ComImport, Guid("37c994e7-432b-4834-a2f7-dce1f13b834b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] public interface ITip { void Toggle(IntPtr h); } public static class Tec { [DllImport("user32.dll")] static extern IntPtr GetDesktopWindow(); public static void Abrir() { ((ITip)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("4ce576fa-83dc-4F88-951c-9d0782b4e376")))).Toggle(GetDesktopWindow()); } }'
[Tec]::Abrir()`;
ipcMain.handle('teclado:abrir', () => new Promise((resolve) => {
  if (process.platform !== 'win32') return resolve(false);
  const sys = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
  const enPantalla = async () => resolve(fs.existsSync(path.join(sys, 'osk.exe')) && !(await shell.openPath(path.join(sys, 'osk.exe'))));
  execFile(path.join(sys, 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(PS_TACTIL, 'utf16le').toString('base64')],
    { windowsHide: true, timeout: 15000 }, (e) => (e ? enPantalla() : resolve(true)));
}));
const inicio = (cambiar) => win.loadFile(path.join(__dirname, 'index.html'), { query: cambiar ? { cambiar: '1' } : {} });

function crear() {
  win = new BrowserWindow({
    width: 780, height: 840, minWidth: 420, minHeight: 500, backgroundColor: '#050b14', title: 'CORA Monitor',
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false, preload: path.join(__dirname, 'preload.js') },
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
