// Stream Dock de CORA-IA: panel de control del PC desde otro equipo o el celular (misma pantalla del Monitor).
// Qué puede hacer (lista CERRADA, igual que sistema.js; nada de comandos libres):
//  - Volumen y silencio de TODAS las salidas de sonido, de los micrófonos y de cada aplicación con sonido.
//  - Abrir aplicaciones: solo las que CORA-IA encontró en el menú Inicio del PC (o las 3 básicas de Windows) y navegadores
//    instalados (Chrome, Edge, Brave), con o sin una dirección web.
//  - Cerrar aplicaciones y navegadores de forma normal (como con la X; si piden guardar algo, esperan). Nunca a la fuerza.
// Reutiliza el módulo de audio/ventanas de sistema.js. El celular solo manda un identificador: la ruta real vive en el PC.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');

// Teclado numérico: cada toque se escribe en la ventana que esté activa en la laptop (como un teclado físico).
// Un solo PowerShell queda abierto para que las teclas respondan rápido y en orden.
const TECLAS = { 0: 96, 1: 97, 2: 98, 3: 99, 4: 100, 5: 101, 6: 102, 7: 103, 8: 104, 9: 105, '*': 106, '+': 107, '-': 109, '.': 110, '/': 111, Enter: 13, Backspace: 8, Tab: 9, Escape: 27, Delete: 46, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 };
const PS_TECLAS = String.raw`$ErrorActionPreference='Stop'
Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public static class CoraTecla { [StructLayout(LayoutKind.Sequential)] struct KI { public ushort vk; public ushort scan; public uint flags; public uint time; public IntPtr extra; } [StructLayout(LayoutKind.Sequential)] struct IN { public uint type; public KI ki; public ulong relleno; } [DllImport("user32.dll")] static extern uint SendInput(uint n, IN[] i, int size); static void Uno(ushort vk, ushort scan, uint f) { IN[] a = new IN[1]; a[0].type = 1; a[0].ki.vk = vk; a[0].ki.scan = scan; a[0].ki.flags = f; SendInput(1, a, Marshal.SizeOf(typeof(IN))); } public static void Tecla(ushort vk, uint ext) { Uno(vk, 0, ext); Uno(vk, 0, ext | 2); } public static void Letra(ushort c) { Uno(0, c, 4); Uno(0, c, 6); } }'
while($null -ne ($l=[Console]::In.ReadLine())){
  $p=$l.Split(' ')
  if($p[0] -eq 'k'){ [CoraTecla]::Tecla([uint16]$p[1],[uint32]$p[2]) }
  else { foreach($c in $p[1].Split(',')){ [CoraTecla]::Letra([uint16]$c) } }
  [Console]::Out.WriteLine('ok')
}`;
let procT = null, esperando = [], finT = null;
function enviarLinea(linea) {
  return new Promise((resolve) => {
    if (!procT) {
      const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
      const p = spawn(exe, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(PS_TECLAS, 'utf16le').toString('base64')], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
      procT = p;
      const caer = () => { if (procT !== p) return; procT = null; esperando.splice(0).forEach((f) => f(false)); };
      p.on('error', caer); p.on('exit', caer); p.stdin.on('error', caer);
      p.stdout.on('data', (d) => { for (const l of String(d).split('\n')) if (l.trim() === 'ok') { const f = esperando.shift(); if (f) f(true); } });
    }
    const t = setTimeout(() => { try { procT && procT.kill(); } catch {} }, 15000);
    esperando.push((ok) => { clearTimeout(t); resolve(ok); });
    procT.stdin.write(linea + '\n');
    clearTimeout(finT); // sin uso durante 5 min: se cierra
    finT = setTimeout(() => { try { procT && procT.stdin.end(); } catch {} }, 5 * 60 * 1000);
    if (finT.unref) finT.unref();
  });
}
const pulsarTecla = (vk, extendida) => enviarLinea('k ' + vk + ' ' + (extendida ? 1 : 0));
const escribirTexto = (t) => enviarLinea('u ' + Array.from({ length: t.length }, (_, i) => t.charCodeAt(i)).join(','));
const RX_JUEGO = /^URL=(steam|com\.epicgames\.launcher|uplay|origin2?|battlenet|goggalaxy|riotclient):/im;

const LOCAL = process.env.LOCALAPPDATA || '';
const PF = process.env['ProgramFiles'] || 'C:\\Program Files';
const PF86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';

// Mismas rutas que browser.js
const NAVS = {
  chrome: { nombre: 'Chrome', proc: 'chrome', exes: [`${PF}\\Google\\Chrome\\Application\\chrome.exe`, `${PF86}\\Google\\Chrome\\Application\\chrome.exe`, `${LOCAL}\\Google\\Chrome\\Application\\chrome.exe`] },
  edge: { nombre: 'Edge', proc: 'msedge', exes: [`${PF86}\\Microsoft\\Edge\\Application\\msedge.exe`, `${PF}\\Microsoft\\Edge\\Application\\msedge.exe`] },
  brave: { nombre: 'Brave', proc: 'brave', exes: [`${PF}\\BraveSoftware\\Brave-Browser\\Application\\brave.exe`, `${PF86}\\BraveSoftware\\Brave-Browser\\Application\\brave.exe`, `${LOCAL}\\BraveSoftware\\Brave-Browser\\Application\\brave.exe`] },
};
const SITIOS = [
  { id: 'youtube', nombre: 'YouTube', url: 'https://www.youtube.com' },
  { id: 'google', nombre: 'Google', url: 'https://www.google.com' },
  { id: 'gmail', nombre: 'Gmail', url: 'https://mail.google.com' },
  { id: 'whatsapp', nombre: 'WhatsApp Web', url: 'https://web.whatsapp.com' },
];
// Programas básicos de Windows que no siempre aparecen como acceso directo
const BASICOS = [
  { id: 'sys-calc', nombre: 'Calculadora', tipo: 'exe', destino: 'calc.exe' },
  { id: 'sys-notepad', nombre: 'Bloc de notas', tipo: 'exe', destino: 'notepad.exe' },
  { id: 'sys-explorer', nombre: 'Explorador de archivos', tipo: 'exe', destino: 'explorer.exe' },
];
// Ventanas que nunca se ofrecen para cerrar (CORA-IA misma y partes de Windows). sistema.js las protege también.
const PROTEGIDAS = new Set(['cora-ia', 'cora ia', 'cora monitor', 'electron', 'dwm', 'winlogon', 'csrss', 'searchhost', 'startmenuexperiencehost', 'shellexperiencehost']);
const RX_NOMBRE = /^[\p{L}\p{N} ._+\-]{1,60}$/u;
const RX_DISP = /^\{[0-9a-f.\-]+\}\.\{[0-9a-f\-]{36}\}$/i;
const RX_EXCLUIR = /desinstal|uninstall|\bhelp\b|\bayuda\b|read ?me|l[eé]eme|\bmanual\b|licen[sc]|website|sitio web|documentaci|release notes|notas de la versi/i;
const MAX_FIJADAS = 48;
const MAX_CATALOGO = 600;

const err = (m) => ({ ok: false, error: String(m || 'Error desconocido.') });
const id10 = (txt) => crypto.createHash('sha1').update(String(txt).toLowerCase()).digest('hex').slice(0, 10);

function urlSegura(u) {
  let t = String(u || '').trim();
  if (!t || t.length > 500 || /\s/.test(t)) return '';
  if (!/^[a-z][a-z0-9+.\-]*:/i.test(t)) t = 'https://' + t; // «youtube.com» -> https://youtube.com
  try { const x = new URL(t); return (x.protocol === 'https:' || x.protocol === 'http:') && x.hostname.includes('.') ? x.href : ''; } catch { return ''; }
}

// sistema: el módulo ./sistema (usa su motor de audio y ventanas). shell: el de Electron.
function crear({ dir, sistema, shell, existe = fs.existsSync, lanzarExe, elegirArchivo, teclado = pulsarTecla, escribir = escribirTexto, icono }) {
  const { llamar, leerBus } = sistema._dock;
  const { numerar, validarAccion, guidDe } = sistema._t;
  const archivo = path.join(dir, 'cora-dock.json');

  // ---------- Accesos fijados (se guardan en el PC) ----------
  let cfg = { fijadas: BASICOS.map((b) => ({ ...b })) };
  try {
    const j = JSON.parse(fs.readFileSync(archivo, 'utf8'));
    if (j && Array.isArray(j.fijadas)) cfg.fijadas = j.fijadas.filter((x) => x && typeof x.id === 'string' && typeof x.nombre === 'string' && typeof x.destino === 'string' && ['exe', 'lnk', 'archivo'].includes(x.tipo)).slice(0, MAX_FIJADAS);
  } catch {}
  const guardar = () => { try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(archivo, JSON.stringify(cfg)); } catch {} };

  // Iconos de los accesos fijados (se leen una vez y quedan en memoria)
  const cacheIco = new Map();
  async function iconos() {
    const out = {};
    for (const x of cfg.fijadas) {
      if (!cacheIco.has(x.id) && icono) { try { const u = await icono(x); if (u) cacheIco.set(x.id, u); } catch {} }
      if (cacheIco.has(x.id)) out[x.id] = cacheIco.get(x.id);
    }
    return { ok: true, iconos: out };
  }

  // ---------- Programas instalados (menú Inicio) ----------
  let cat = null; // { t, items }
  function esJuego(p) { try { return RX_JUEGO.test(fs.readFileSync(p, 'utf8')); } catch { return false; } }
  function recorrer(base, prof, salida) {
    let ents; try { ents = fs.readdirSync(base, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      const p = path.join(base, e.name);
      if (e.isDirectory()) { if (prof < 3) recorrer(p, prof + 1, salida); }
      else if (/\.lnk$/i.test(e.name) || (/\.url$/i.test(e.name) && esJuego(p))) {
        const nombre = e.name.replace(/\.(lnk|url)$/i, '');
        if (!RX_EXCLUIR.test(nombre)) salida.push({ id: 'a-' + id10(p), nombre, tipo: 'lnk', destino: p });
      }
    }
  }
  function escanear() {
    if (cat && Date.now() - cat.t < 5 * 60 * 1000) return cat.items;
    const bases = [];
    if (process.env.ProgramData) bases.push(path.join(process.env.ProgramData, 'Microsoft', 'Windows', 'Start Menu', 'Programs'));
    if (process.env.APPDATA) bases.push(path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs'));
    // Los juegos (Steam, Epic…) suelen dejar su acceso en el Escritorio
    if (process.env.USERPROFILE) bases.push(path.join(process.env.USERPROFILE, 'Desktop'), path.join(process.env.USERPROFILE, 'OneDrive', 'Desktop'), path.join(process.env.USERPROFILE, 'OneDrive', 'Escritorio'));
    if (process.env.PUBLIC) bases.push(path.join(process.env.PUBLIC, 'Desktop'));
    const crudo = []; for (const b of bases) recorrer(b, 0, crudo);
    const visto = new Set(BASICOS.map((x) => x.nombre.toLowerCase())), items = [];
    for (const x of crudo.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))) {
      const k = x.nombre.toLowerCase(); if (visto.has(k)) continue; visto.add(k); items.push(x);
      if (items.length >= MAX_CATALOGO) break;
    }
    cat = { t: Date.now(), items };
    return items;
  }
  const todosLosAccesos = () => [...BASICOS, ...escanear()];

  async function catalogo() {
    const fij = new Set(cfg.fijadas.map((x) => x.id));
    return { ok: true, apps: todosLosAccesos().map((x) => ({ id: x.id, nombre: x.nombre, fijada: fij.has(x.id) })) };
  }

  // ---------- Tipo de conexión de cada dispositivo (se calcula aparte y se guarda: es lento) ----------
  let bus = {}, busT = 0, busCargando = null;
  function refrescarBus() {
    if (busCargando) return busCargando;
    busCargando = Promise.resolve().then(() => leerBus()).then((m) => { bus = m && typeof m === 'object' ? m : {}; busT = Date.now(); }).catch(() => {}).then(() => { busCargando = null; });
    return busCargando;
  }
  function busPara(lista) {
    const falta = lista.some((d) => !(guidDe(d.id) in bus));
    const edad = Date.now() - busT;
    if (!busT || edad > 5 * 60 * 1000 || (falta && edad > 20000)) refrescarBus(); // en segundo plano: la primera vez se usa el nombre
    return bus;
  }

  // ---------- Ventanas abiertas ----------
  let vent = null;
  async function ventanasAbiertas() {
    if (vent && Date.now() - vent.t < 6000) return vent.v;
    const r = await llamar({ CORA_OP: 'ventana', CORA_APP: '', CORA_ACCION: 'listar' });
    const g = new Map();
    for (const w of (r && r.ventanas) || []) {
      const k = String(w.app).toLowerCase(), x = g.get(k);
      if (x) x.n++; else g.set(k, { app: w.app, titulo: w.titulo, estado: w.estado, n: 1 });
    }
    const v = [...g.values()].map((x) => ({ ...x, cerrable: !PROTEGIDAS.has(x.app.toLowerCase()) }));
    vent = { t: Date.now(), v };
    return v;
  }

  // ---------- Estado completo (lo que dibuja el Dock) ----------
  let ult = null, enCurso = null;
  const invalidar = () => { ult = null; vent = null; };
  async function construirEstado() {
    let r = await llamar({ CORA_OP: 'estado' });
    let fallo = '';
    if (!r || !r.ok) { fallo = 'No pude leer el sonido: ' + ((r && r.error) || 'error desconocido'); r = {}; }
    const b = busPara([...(r.salida || []), ...(r.entrada || [])]);
    const proy = (d) => ({ id: d.id, etiqueta: d.etiqueta, tecnico: d.tecnico, tipo: d.tipo, activo: d.activo, volumen: d.volumen, silenciado: d.silenciado });
    const salida = numerar(r.salida || [], 'salida', b).map(proy);
    const entrada = numerar(r.entrada || [], 'entrada', b).map(proy);
    const ventanas = await ventanasAbiertas().catch(() => []);
    const conVentana = new Set(ventanas.filter((w) => w.cerrable).map((w) => w.app.toLowerCase()));
    const apps = (r.apps || []).map((a) => ({ app: a.app, volumen: a.volumen, silenciado: a.silenciado, sonando: a.sonando, cerrable: conVentana.has(String(a.app).toLowerCase()) }));
    const lista = ventanas.map((w) => w.app.toLowerCase());
    const navegadores = Object.entries(NAVS).map(([id, n]) => ({ id, nombre: n.nombre, instalado: n.exes.some((p) => p && existe(p)), abierto: lista.includes(n.proc) }));
    return {
      ok: true, fallo, t: Date.now(), salida, entrada, apps, ventanas, navegadores,
      sitios: SITIOS.map((s) => ({ id: s.id, nombre: s.nombre })),
      fijadas: cfg.fijadas.map((x) => ({ id: x.id, nombre: x.nombre })),
    };
  }
  async function estado() {
    if (ult && Date.now() - ult.t < 1200) return ult.v;
    if (enCurso) return enCurso;
    enCurso = construirEstado().catch((e) => err(e && e.message)).then((v) => { enCurso = null; if (v && v.ok) ult = { t: Date.now(), v }; return v; });
    return enCurso;
  }

  // ---------- Abrir cosas ----------
  function lanzar(exe, args) {
    if (lanzarExe) return lanzarExe(exe, args);
    return new Promise((resolve) => {
      try {
        const p = spawn(exe, args || [], { detached: true, stdio: 'ignore' });
        p.once('error', (e) => resolve(String((e && e.message) || e)));
        p.unref();
        setTimeout(() => resolve(''), 500);
      } catch (e) { resolve(String((e && e.message) || e)); }
    });
  }
  const exeDe = (n) => n.exes.find((p) => p && existe(p)) || '';

  async function abrir(b) {
    if (b.nav) {
      const n = NAVS[String(b.nav)];
      if (!n) return err('Navegador no válido.');
      const exe = exeDe(n);
      if (!exe) return err(n.nombre + ' no está instalado en el PC.');
      let args = [];
      if (b.url) { const u = urlSegura(b.url); if (!u) return err('La dirección web no es válida.'); args = [u]; }
      const e = await lanzar(exe, args);
      invalidar();
      return e ? err('No pude abrir ' + n.nombre + ': ' + e) : { ok: true, abierto: n.nombre };
    }
    if (b.url) {
      const u = urlSegura(b.url); if (!u) return err('La dirección web no es válida.');
      await shell.openExternal(u);
      return { ok: true, abierto: u };
    }
    if (b.sitio) {
      const s = SITIOS.find((x) => x.id === String(b.sitio)); if (!s) return err('Sitio no válido.');
      await shell.openExternal(s.url);
      return { ok: true, abierto: s.nombre };
    }
    const id = String(b.id || '');
    const item = cfg.fijadas.find((x) => x.id === id) || todosLosAccesos().find((x) => x.id === id);
    if (!item) return err('Ese acceso ya no existe en el PC.');
    if (item.tipo === 'exe') {
      const e = await lanzar(item.destino, []);
      invalidar();
      return e ? err('No pude abrir ' + item.nombre + ': ' + e) : { ok: true, abierto: item.nombre };
    }
    if (!existe(item.destino)) return err('Ese programa ya no está en el menú Inicio. Quítalo de los accesos.');
    const e = await shell.openPath(item.destino);
    invalidar();
    return e ? err('No pude abrir ' + item.nombre + ': ' + e) : { ok: true, abierto: item.nombre };
  }

  // ---------- Acciones ----------
  async function accion(nombre, b) {
    b = b && typeof b === 'object' ? b : {};
    switch (nombre) {
      case 'volumen': { // salida o entrada (micrófono), un dispositivo concreto
        const donde = b.donde === 'entrada' ? 'entrada' : 'salida';
        const id = b.id ? String(b.id) : '';
        if (id && !RX_DISP.test(id)) return err('Dispositivo no válido.');
        const v = validarAccion(String(b.accion || ''), b.valor);
        if (v.error) return err(v.error);
        const r = await llamar({ CORA_OP: 'dispositivo', CORA_FLUJO: donde, CORA_ID: id, CORA_ACCION: String(b.accion), CORA_VALOR: String(v.valor) });
        invalidar();
        return r && r.ok ? { ok: true, id: r.id, volumen: r.volumen, silenciado: r.silenciado } : err((r && r.error) || 'Windows no aceptó el cambio.');
      }
      case 'usar': { // elegir la salida o el micrófono que usa Windows
        const donde = b.donde === 'entrada' ? 'entrada' : 'salida';
        const id = String(b.id || '');
        if (!RX_DISP.test(id)) return err('Dispositivo no válido.');
        const r = await llamar({ CORA_OP: 'dispositivo', CORA_FLUJO: donde, CORA_ID: id, CORA_ACCION: 'usar', CORA_VALOR: '0' });
        invalidar();
        return r && r.ok ? { ok: true, nombre: r.nombre } : err((r && r.error) || 'Windows no aceptó el cambio.');
      }
      case 'app-volumen': { // una aplicación con sonido
        const n = String(b.app || '').trim();
        if (!RX_NOMBRE.test(n)) return err('Nombre de aplicación no válido.');
        const v = validarAccion(String(b.accion || ''), b.valor);
        if (v.error) return err(v.error);
        const r = await llamar({ CORA_OP: 'aplicacion', CORA_APP: n, CORA_ACCION: String(b.accion), CORA_VALOR: String(v.valor) });
        invalidar();
        if (!r || !r.ok) return err(/No encontre/i.test((r && r.error) || '') ? 'Esa aplicación ya no tiene sonido activo.' : (r && r.error) || 'Windows no aceptó el cambio.');
        return { ok: true, app: r.app, volumen: r.volumen, silenciado: r.silenciado };
      }
      case 'mic-todos': { // silenciar o activar todos los micrófonos de una vez
        const acc = String(b.accion || '');
        if (acc !== 'silenciar' && acc !== 'activar_sonido') return err('Acción no permitida.');
        const r = await llamar({ CORA_OP: 'estado' });
        if (!r || !r.ok) return err('No pude leer los micrófonos.');
        let n = 0;
        for (const d of r.entrada || []) {
          const x = await llamar({ CORA_OP: 'dispositivo', CORA_FLUJO: 'entrada', CORA_ID: d.id, CORA_ACCION: acc, CORA_VALOR: '0' });
          if (x && x.ok) n++;
        }
        invalidar();
        return n ? { ok: true, cambiados: n } : err('No hay micrófonos disponibles.');
      }
      case 'abrir': return abrir(b);
      case 'cerrar': { // cierre normal de las ventanas de una aplicación
        const n = String(b.app || '').trim();
        if (!RX_NOMBRE.test(n)) return err('Nombre de aplicación no válido.');
        if (PROTEGIDAS.has(n.toLowerCase())) return err('Esa aplicación no se puede cerrar desde aquí.');
        const r = await llamar({ CORA_OP: 'ventana', CORA_APP: n, CORA_ACCION: 'cerrar' });
        invalidar();
        if (!r || !r.ok) return err(/No encontre/i.test((r && r.error) || '') ? 'Esa aplicación ya no tiene ventanas abiertas.' : (r && r.error) || 'No pude cerrarla.');
        return { ok: true, app: r.app, cerradas: r.cerradas, quedan: +r.quedan || 0 };
      }
      case 'tecla': {
        const k = String(b.tecla);
        if (!Object.prototype.hasOwnProperty.call(TECLAS, k)) return err('Tecla no permitida.');
        // «extendida» = Enter y ÷ del bloque numérico
        return (await teclado(TECLAS[k], k === 'Enter' || k === '/' || k === 'Delete' || k.startsWith('Arrow'))) ? { ok: true } : err('La laptop no pudo escribir la tecla.');
      }
      case 'texto': {
        const t = typeof b.texto === 'string' ? b.texto : '';
        if (!t || t.length > 200 || /[\u0000-\u001f\u007f]/.test(t)) return err('Texto no válido.');
        return (await escribir(t)) ? { ok: true } : err('La laptop no pudo escribir.');
      }
      case 'examinar': { // el archivo se elige en la laptop: desde el celular nunca llega una ruta
        if (!elegirArchivo) return err('No disponible.');
        if (cfg.fijadas.length >= MAX_FIJADAS) return err('Ya hay ' + MAX_FIJADAS + ' accesos. Quita alguno primero.');
        const p = await elegirArchivo();
        if (!p) return err('No elegiste ningún archivo.');
        if (!/\.(exe|lnk|url)$/i.test(p)) return err('Elige un .exe o un acceso directo.');
        const item = { id: 'f-' + id10(p), nombre: path.basename(p).replace(/\.(exe|lnk|url)$/i, ''), tipo: 'archivo', destino: p };
        if (!cfg.fijadas.some((x) => x.id === item.id)) { cfg.fijadas.push(item); guardar(); invalidar(); }
        return { ok: true, nombre: item.nombre };
      }
      case 'fijar': {
        const id = String(b.id || '');
        if (b.fijar === false) { cfg.fijadas = cfg.fijadas.filter((x) => x.id !== id); guardar(); invalidar(); return { ok: true }; }
        if (cfg.fijadas.some((x) => x.id === id)) return { ok: true };
        const item = todosLosAccesos().find((x) => x.id === id);
        if (!item) return err('No encuentro ese programa en el PC.');
        if (cfg.fijadas.length >= MAX_FIJADAS) return err('Ya hay ' + MAX_FIJADAS + ' accesos. Quita alguno primero.');
        cfg.fijadas.push({ id: item.id, nombre: item.nombre, tipo: item.tipo, destino: item.destino });
        guardar(); invalidar();
        return { ok: true };
      }
      default: return err('Acción no permitida.');
    }
  }

  return { estado, catalogo, iconos, accion, _t: { urlSegura, PROTEGIDAS } };
}

module.exports = { crear };
