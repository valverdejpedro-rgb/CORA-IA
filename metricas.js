// Monitor del equipo (solo lectura): CPU, RAM, discos, GPU/VRAM y temperaturas.
// Pensado para NO cargar la laptop:
//  - Solo trabaja mientras alguien mira el panel (si nadie pregunta en 12 s, se detiene todo).
//  - CPU y RAM salen de Node (sin procesos extra). GPU NVIDIA: un solo nvidia-smi en bucle cada 3 s.
//  - Discos: una sola consulta ligera a Windows cada 3 s. Temperatura de CPU: LibreHardwareMonitor (si está abierto).
//  - No toca ventiladores ni cambia ninguna configuración: solo lee.
const os = require('os');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const INACTIVO_MS = 12000;   // sin lecturas durante este tiempo -> se apaga todo
const TICK_MS = 2000;        // CPU, RAM y discos (espacio)
const LHM_URL = 'http://127.0.0.1:8085/data.json';
const SYS32 = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
const PS_EXE = path.join(SYS32, 'WindowsPowerShell', 'v1.0', 'powershell.exe');

const num = (v) => { const n = Number(String(v).replace(',', '.').trim()); return Number.isFinite(n) ? n : null; };
const redondea = (n, d = 0) => (n == null ? null : Math.round(n * 10 ** d) / 10 ** d);

// ---------- Parsers (exportados para pruebas) ----------

// nvidia-smi --query-gpu=name,temperature.gpu,utilization.gpu,memory.used,memory.total --format=csv,noheader,nounits
function parseNvidia(linea) {
  const p = String(linea || '').split(',').map((s) => s.trim());
  if (p.length < 5) return null;
  const mem = (v) => { const n = num(v); return n == null ? null : n * 1024 * 1024; }; // MiB -> bytes
  return { nombre: p[0], temp: num(p[1]), uso: num(p[2]), vramUsada: mem(p[3]), vramTotal: mem(p[4]) };
}

// LibreHardwareMonitor (Remote Web Server): árbol con Text, Value ("65.0 °C" o "65,0 °C"), ImageURL, Children
function parseLHM(arbol) {
  const temps = [];
  (function ir(n, enCpu) {
    if (!n || typeof n !== 'object') return;
    const cpu = enCpu || /cpu/i.test(String(n.ImageURL || ''));
    const val = typeof n.Value === 'string' ? n.Value : '';
    if (cpu && /°C|ºC| C$/.test(val)) {
      const t = num(val.replace(/[^\d.,-]/g, ''));
      if (t != null && t > 0 && t < 130) temps.push({ nombre: String(n.Text || ''), t });
    }
    for (const h of n.Children || []) ir(h, cpu);
  })(arbol, false);
  if (!temps.length) return null;
  const pref = (re) => temps.find((x) => re.test(x.nombre));
  const e = pref(/tctl|tdie/i) || pref(/package|paquete/i) || pref(/cpu/i);
  if (e) return { temp: e.t, sensor: e.nombre };
  const max = temps.reduce((a, b) => (b.t > a.t ? b : a));
  return { temp: max.t, sensor: max.nombre };
}

// Línea JSON del bucle de PowerShell: { d: [{n, uso, lee, esc}], t: [grados] }
function parseDiscosPS(linea) {
  let o; try { o = JSON.parse(linea); } catch { return null; }
  const arr = (x) => (Array.isArray(x) ? x : x == null ? [] : [x]);
  return {
    fisicos: arr(o.d).map((x) => ({ nombre: String(x.n || ''), uso: Math.max(0, Math.min(100, num(x.uso) || 0)), lee: num(x.lee) || 0, esc: num(x.esc) || 0 })),
    zonas: arr(o.t).map(num).filter((t) => t != null && t > 0 && t < 130),
  };
}

// ---------- Recolector ----------
const SCRIPT_PS = String.raw`$ErrorActionPreference='SilentlyContinue'
while($true){
  $d=@(Get-CimInstance Win32_PerfFormattedData_PerfDisk_PhysicalDisk | Where-Object {$_.Name -ne '_Total'} | ForEach-Object { @{n=[string]$_.Name;uso=[int]$_.PercentDiskTime;lee=[double]$_.DiskReadBytesPersec;esc=[double]$_.DiskWriteBytesPersec} })
  $t=@(Get-CimInstance -Namespace root/wmi -ClassName MSAcpi_ThermalZoneTemperature | ForEach-Object { [math]::Round($_.CurrentTemperature/10-273.15,1) })
  $o=@{d=$d;t=$t}
  [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress -Depth 4))
  [Console]::Out.Flush()
  Start-Sleep -Seconds 3
}`;

function crear() {
  const esWin = process.platform === 'win32';
  let ultimaPeticion = 0;
  let activo = false;
  let timerTick = null, timerLhm = null;
  let procGpu = null, procPs = null;
  let prevCpu = null;
  const est = {
    cpuUso: null, nombreCpu: (os.cpus()[0] || {}).model || '', nucleos: os.cpus().length,
    gpu: null, gpuError: '',
    fisicos: [], zonas: [], lhm: null, lhmPausaHasta: 0,
    discos: [], discosAt: 0,
  };

  function tomarCpu() {
    let idle = 0, total = 0;
    for (const c of os.cpus()) { const t = c.times; idle += t.idle; total += t.user + t.nice + t.sys + t.idle + t.irq; }
    if (prevCpu) {
      const di = idle - prevCpu.idle, dt = total - prevCpu.total;
      if (dt > 0) est.cpuUso = redondea(100 * (1 - di / dt), 0);
    }
    prevCpu = { idle, total };
  }

  function tomarDiscos() {
    if (Date.now() - est.discosAt < 10000) return; // el espacio cambia lento: cada 10 s
    est.discosAt = Date.now();
    const out = [];
    if (esWin) {
      for (let c = 67; c <= 90; c++) { // C..Z
        const L = String.fromCharCode(c);
        try {
          const s = fs.statfsSync(L + ':\\');
          const total = s.blocks * s.bsize;
          if (total > 0) out.push({ letra: L + ':', total, libre: s.bavail * s.bsize });
        } catch {}
      }
    } else {
      try { const s = fs.statfsSync('/'); out.push({ letra: '/', total: s.blocks * s.bsize, libre: s.bavail * s.bsize }); } catch {}
    }
    est.discos = out;
  }

  // Un proceso persistente por fuente (no se lanza uno nuevo en cada lectura)
  function lanzarGpu() {
    if (procGpu || !esWin) return;
    let buf = '';
    try {
      procGpu = spawn(path.join(SYS32, 'nvidia-smi.exe'), ['--query-gpu=name,temperature.gpu,utilization.gpu,memory.used,memory.total', '--format=csv,noheader,nounits', '-l', '3'], { windowsHide: true });
    } catch { est.gpuError = 'No encontré nvidia-smi (¿driver de NVIDIA instalado?).'; procGpu = null; return; }
    const p = procGpu;
    p.stdout.on('data', (d) => {
      buf += d.toString('utf8');
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const g = parseNvidia(buf.slice(0, i)); buf = buf.slice(i + 1);
        if (g) { est.gpu = g; est.gpuError = ''; }
      }
    });
    p.on('error', () => { est.gpuError = 'No encontré nvidia-smi (¿driver de NVIDIA instalado?).'; est.gpu = null; if (procGpu === p) procGpu = null; });
    p.on('exit', () => { if (procGpu === p) procGpu = null; });
  }

  function lanzarPs() {
    if (procPs || !esWin) return;
    let buf = '';
    try {
      const cod = Buffer.from(SCRIPT_PS, 'utf16le').toString('base64');
      procPs = spawn(PS_EXE, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', cod], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    } catch { procPs = null; return; }
    const p = procPs;
    p.stdout.on('data', (d) => {
      buf += d.toString('utf8');
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const r = parseDiscosPS(buf.slice(0, i).trim()); buf = buf.slice(i + 1);
        if (r) { est.fisicos = r.fisicos; est.zonas = r.zonas; }
      }
    });
    p.on('error', () => { if (procPs === p) procPs = null; });
    p.on('exit', () => { if (procPs === p) procPs = null; });
  }

  async function tomarLhm() {
    if (Date.now() < est.lhmPausaHasta) return;
    try {
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 1500);
      const r = await fetch(LHM_URL, { signal: ctl.signal }); clearTimeout(t);
      if (!r.ok) throw new Error('http ' + r.status);
      est.lhm = parseLHM(await r.json());
      if (!est.lhm) est.lhmPausaHasta = Date.now() + 30000;
    } catch { est.lhm = null; est.lhmPausaHasta = Date.now() + 30000; } // no está abierto: reintenta cada 30 s, sin molestar
  }

  function matar(p) { try { p && p.kill(); } catch {} }
  function detener() {
    activo = false;
    clearInterval(timerTick); clearInterval(timerLhm); timerTick = timerLhm = null;
    matar(procGpu); matar(procPs); procGpu = procPs = null;
    prevCpu = null; est.cpuUso = null; est.lhmPausaHasta = 0;
  }
  function iniciar() {
    if (activo) return;
    activo = true;
    tomarCpu(); tomarDiscos();
    lanzarGpu(); lanzarPs(); tomarLhm();
    timerTick = setInterval(() => {
      if (Date.now() - ultimaPeticion > INACTIVO_MS) return detener();
      tomarCpu(); tomarDiscos();
      lanzarGpu(); lanzarPs(); // si alguno se cerró, se relanza
    }, TICK_MS);
    timerLhm = setInterval(tomarLhm, 3000);
    if (timerTick.unref) { timerTick.unref(); timerLhm.unref(); }
  }

  function foto() {
    const total = os.totalmem(), libre = os.freemem();
    const notas = [];
    let temp = null, fuente = '';
    if (est.lhm) { temp = est.lhm.temp; fuente = 'LibreHardwareMonitor · ' + est.lhm.sensor; }
    else if (est.zonas.length) { temp = Math.max(...est.zonas); fuente = 'zona térmica de Windows (aproximada)'; }
    if (!est.lhm) notas.push('Para la temperatura real de la CPU abre LibreHardwareMonitor (como administrador) y activa Options → Remote Web Server → Run.');
    if (est.gpuError) notas.push(est.gpuError);
    const discos = est.discos.map((d) => {
      const f = est.fisicos.find((x) => x.nombre.toUpperCase().includes(d.letra.replace(':', '').toUpperCase() + ':')) ||
        (est.discos.length === 1 && est.fisicos.length === 1 ? est.fisicos[0] : null);
      return { letra: d.letra, total: d.total, usado: d.total - d.libre, actividad: f ? f.uso : null, lee: f ? f.lee : null, esc: f ? f.esc : null };
    });
    return {
      t: Date.now(),
      cpu: { nombre: est.nombreCpu, nucleos: est.nucleos, uso: est.cpuUso, temp: redondea(temp, 0), fuenteTemp: fuente },
      ram: { total, usado: total - libre, uso: redondea(100 * (total - libre) / total, 0) },
      gpu: est.gpu ? { nombre: est.gpu.nombre, uso: est.gpu.uso, temp: est.gpu.temp, vramUsada: est.gpu.vramUsada, vramTotal: est.gpu.vramTotal } : null,
      discos, notas,
    };
  }

  return {
    leer() { ultimaPeticion = Date.now(); iniciar(); return foto(); },
    detener,
  };
}

module.exports = { crear, _t: { parseNvidia, parseLHM, parseDiscosPS } };
