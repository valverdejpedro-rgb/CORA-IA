const { app, BrowserWindow, Menu, shell, session, ipcMain, dialog, nativeImage } = require('electron');
const { autoUpdater } = require('electron-updater');
const http = require('http');
const fs = require('fs');
const path = require('path');
const browser = require('./browser');
const { proxyFetch, buscarWeb, leerPagina, _t } = require('./netproxy');
const { sintetizar } = require('./tts');
const Sistema = require('./sistema');
const { crearRemoto } = require('./remote');
const Metricas = require('./metricas');
const Dock = require('./dock');
const Sensor = require('./sensor');
const Avisos = require('./avisos');
const monitor = Metricas.crear(); // solo trabaja mientras alguien mira el panel

// Servimos app/ en localhost con puerto fijo (solo este equipo): así localStorage
// (tus claves y ajustes) se conserva entre actualizaciones.
const PORT = 38427; // distinto al de ELIX viejo: pueden convivir
const ROOT = path.join(__dirname, 'app');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json' };

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let p = decodeURIComponent(req.url.split('?')[0]);
      if (p === '/') p = '/index.html';
      const file = path.normalize(path.join(ROOT, p));
      if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
      fs.readFile(file, (err, data) => {
        if (err) { res.writeHead(404); return res.end('No encontrado'); }
        res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
        res.end(data);
      });
    });
    server.on('error', () => resolve(false));
    server.listen(PORT, '127.0.0.1', () => resolve(true));
  });
}

// Solo acepta llamadas de la propia ventana de CORA-IA
const trusted = (e) => {
  const u = (e.senderFrame && e.senderFrame.url) || '';
  return u.startsWith(`http://localhost:${PORT}/`) || u.startsWith('file://');
};

// Control del navegador (Chrome, Edge, Brave): abrir, buscar y reproducir en YouTube, leer páginas…
ipcMain.handle('browser:run', (e, accion, args) => {
  if (!trusted(e)) return 'No permitido.';
  return browser.run(String(accion), args && typeof args === 'object' ? args : {});
});

// Llamadas a Groq / OpenRouter / Gemini desde aquí (sin límites de CORS del navegador)
ipcMain.handle('net:fetch', (e, req) => trusted(e) ? proxyFetch(req && typeof req === 'object' ? req : {}) : { status: 0, body: 'No permitido.' });

// Buscar en internet y leer páginas sin abrir el navegador
ipcMain.handle('web:search', (e, q, k) => trusted(e) ? buscarWeb(q, typeof k === 'string' ? k.trim().slice(0, 200) : '') : 'No permitido.');
// Control del equipo (lista cerrada): sonido y, más adelante, energía
ipcMain.handle('sistema:estado', (e) => trusted(e) ? Sistema.estado() : 'No permitido.');
ipcMain.handle('sistema:volumen', (e, req) => trusted(e) ? Sistema.volumen(req || {}) : 'No permitido.');
ipcMain.handle('sistema:app', (e, req) => trusted(e) ? Sistema.app(req || {}) : 'No permitido.');
ipcMain.handle('sistema:ventana', (e, req) => trusted(e) ? Sistema.ventana(req || {}) : 'No permitido.');
// Voz: texto -> audio (Edge)
ipcMain.handle('tts:speak', (e, req) => trusted(e) ? sintetizar(req) : { ok: false, error: 'No permitido.' });
ipcMain.handle('web:read', (e, url) => trusted(e) ? leerPagina(url) : 'No permitido.');


// ---- Micrófono del celular (red local, con código) ----
const pendientes = new Map(); let nVoz = 0;
function pedirVoz(m) {
  return new Promise((resolve) => {
    if (!win) return resolve({ error: 'CORA-IA no está lista en el PC.' });
    const id = ++nVoz;
    const t = setTimeout(() => { pendientes.delete(id); resolve({ error: 'El PC tardó demasiado en entender el audio.' }); }, 45000);
    pendientes.set(id, (r) => { clearTimeout(t); resolve(r); });
    try { win.webContents.send('remote:voz', { id, ...m }); } catch { clearTimeout(t); pendientes.delete(id); resolve({ error: 'No pude pasar el audio a CORA-IA.' }); }
  });
}
// Icono de un acceso: el del programa al que apunta el acceso directo (o el que declare el juego)
async function iconoDe(x) {
  let ruta = x.destino;
  if (x.tipo === 'exe' && !path.isAbsolute(ruta)) {
    const win32 = process.env.SystemRoot || 'C:\\Windows';
    ruta = [path.join(win32, 'System32', ruta), path.join(win32, ruta)].find((p) => fs.existsSync(p)) || ruta;
  }
  if (/\.url$/i.test(ruta)) {
    const m = fs.readFileSync(ruta, 'utf8').match(/^IconFile=(.+)$/im);
    if (m) ruta = m[1].trim();
  } else if (/\.lnk$/i.test(ruta)) {
    try {
      const l = shell.readShortcutLink(ruta);
      const p = [l.icon, l.target].find((c) => c && fs.existsSync(c));
      if (p) ruta = p;
    } catch {}
  }
  if (/\.ico$/i.test(ruta)) {
    const img = nativeImage.createFromPath(ruta);
    if (!img.isEmpty()) return img.resize({ width: 48, height: 48 }).toDataURL();
  }
  const img = await app.getFileIcon(ruta, { size: 'large' });
  return img.isEmpty() ? '' : img.toDataURL();
}
const dock = Dock.crear({
  icono: iconoDe, dir: app.getPath('userData'), sistema: Sistema, shell, // Stream Dock (pestaña «Dock» del monitor)
  elegirArchivo: async () => {
    const r = await dialog.showOpenDialog({ title: 'Elegir juego o programa para el Dock', properties: ['openFile', 'dontAddToRecent', 'noResolveAliases'], filters: [{ name: 'Juegos y programas', extensions: ['exe', 'lnk', 'url'] }] });
    return r.canceled ? '' : r.filePaths[0] || '';
  },
});
const avisos = Avisos.crear({ dir: app.getPath('userData') });
app.on('before-quit', () => avisos.detener());
const remoto = crearRemoto({
  avisos,
  dir: app.getPath('userData'),
  esPrivada: (ip) => _t.privada(ip),
  alVoz: pedirVoz,
  alCallar: () => { try { win && win.webContents.send('remote:callar'); } catch {} },
  metricas: () => monitor.leer(),
  dock,
});
ipcMain.on('remote:resultado', (e, id, r) => {
  if (!trusted(e)) return;
  const f = pendientes.get(id);
  if (f) { pendientes.delete(id); f(r && typeof r === 'object' ? r : { error: 'Respuesta no válida.' }); }
});
ipcMain.on('remote:publicar', (e, s) => { if (trusted(e)) remoto.publicar(s); });
ipcMain.handle('remote:config', (e) => trusted(e) ? remoto.info() : null);
ipcMain.handle('remote:activar', (e, v) => { if (!trusted(e)) return null; remoto.activar(v); return remoto.info(); });
ipcMain.handle('remote:nuevo', (e) => { if (!trusted(e)) return null; remoto.nuevoCodigo(); return remoto.info(); });

// ---- Monitor del equipo: ventana propia que usa el mismo panel que el celular ----
let winMon = null;
ipcMain.handle('monitor:abrir', (e) => {
  if (!trusted(e)) return { ok: false, error: 'No permitido.' };
  const i = remoto.info();
  if (!i.activo) return { ok: false, error: 'Activa «Micrófono del celular / otros dispositivos» en Ajustes para usar el monitor.' };
  if (winMon && !winMon.isDestroyed()) { winMon.focus(); return { ok: true }; }
  winMon = new BrowserWindow({ width: 760, height: 820, backgroundColor: '#050b14', title: 'CORA Monitor', autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } });
  winMon.loadURL(`http://127.0.0.1:${i.puerto}/panel#${i.codigo}`);
  winMon.on('closed', () => { winMon = null; });
  return { ok: true };
});
app.on('before-quit', () => { try { monitor.detener(); } catch {} });

// ---- Sensor de temperatura (LibreHardwareMonitor incluido en el instalador) ----
ipcMain.handle('sensor:estado', (e) => trusted(e) ? Sensor.estado(process.resourcesPath) : null);
ipcMain.handle('sensor:activar', (e) => trusted(e) ? Sensor.activar(process.resourcesPath) : { ok: false, error: 'No permitido.' });
// Primera vez (y cuando el instalador trae una versión nueva del sensor): se pide el permiso de administrador UNA vez.
// Si lo cancelas no se vuelve a pedir solo para esa versión; el botón de Ajustes sigue disponible.
async function activarSensorSiHaceFalta() {
  if (!app.isPackaged || process.platform !== 'win32') return;
  try {
    const st = await Sensor.estado(process.resourcesPath);
    if (!st.incluido || !st.actualizar) return;
    const marca = path.join(app.getPath('userData'), 'sensor-pedido.txt');
    let ya = ''; try { ya = fs.readFileSync(marca, 'utf8').trim(); } catch {}
    if (ya === st.version) return;
    try { fs.writeFileSync(marca, st.version); } catch {}
    const r = await Sensor.activar(process.resourcesPath);
    try { win && win.webContents.send('sensor:resultado', r); } catch {}
  } catch {}
}

// ---- Versión instalada y actualizaciones ----
let lastStatus = { estado: 'inicio' };
const sendStatus = (s) => { lastStatus = s; try { win && win.webContents.send('update:status', s); } catch {} };
ipcMain.handle('app:info', (e) => trusted(e) ? { version: app.getVersion(), status: lastStatus } : null);
ipcMain.handle('app:check', (e) => {
  if (!trusted(e)) return;
  if (!app.isPackaged) return sendStatus({ estado: 'dev' });
  autoUpdater.checkForUpdates().catch(() => {});
});
ipcMain.handle('app:install', (e) => { if (trusted(e)) autoUpdater.quitAndInstall(true, true); });

let win;
async function createWindow() {
  const ok = await startServer();
  win = new BrowserWindow({
    width: 1000, height: 820, minWidth: 560, minHeight: 520, backgroundColor: '#050b14', title: 'CORA-IA',
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  Menu.setApplicationMenu(null);
  // Esta ventana ya no usa micrófono ni cámara: se niegan todos los permisos
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  // Enlaces externos al navegador del sistema
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  win.loadURL(ok ? `http://localhost:${PORT}/` : 'file://' + path.join(ROOT, 'index.html'));
}

// ---- Actualizaciones automáticas ----
const startedAt = Date.now();
function setupUpdater() {
  if (!app.isPackaged) return;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true; // si no se reinicia antes, se instala al cerrar
  autoUpdater.on('checking-for-update', () => sendStatus({ estado: 'buscando' }));
  autoUpdater.on('update-available', (i) => sendStatus({ estado: 'descargando', version: i.version, pct: 0 }));
  autoUpdater.on('download-progress', (p) => sendStatus({ estado: 'descargando', pct: Math.round(p.percent) }));
  autoUpdater.on('update-not-available', () => sendStatus({ estado: 'al-dia' }));
  autoUpdater.on('update-downloaded', (i) => {
    sendStatus({ estado: 'listo', version: i.version });
    // Al abrir se reinicia solo; si ya lo estás usando no te interrumpe:
    // queda lista y se instala al cerrar, o pulsando la versión en pantalla.
    if (Date.now() - startedAt < 2 * 60 * 1000) setTimeout(() => autoUpdater.quitAndInstall(true, true), 2500);
  });
  autoUpdater.on('error', (e) => {
    const m = String((e && e.message) || '');
    console.error('Updater:', m);
    // La última release aún no trae instalador de PC (latest.yml): no es un fallo del usuario
    if (/latest\.yml/.test(m) && /404/.test(m)) return sendStatus({ estado: 'al-dia' });
    sendStatus({ estado: 'error', detalle: m.split('\n')[0].slice(0, 220) });
  });
  autoUpdater.checkForUpdates().catch(() => {});
  setInterval(() => autoUpdater.checkForUpdates().catch(() => {}), 60 * 60 * 1000); // cada hora
}

const lock = app.requestSingleInstanceLock();
if (!lock) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => { createWindow(); setupUpdater(); remoto.iniciar(); avisos.arrancar(); setTimeout(activarSensorSiHaceFalta, 6000); });
  app.on('window-all-closed', () => app.quit());
}
