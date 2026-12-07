// Sensor de temperatura de la CPU: LibreHardwareMonitor (+ driver PawnIO) que viene dentro del instalador.
// Se activa UNA vez (Windows pide permiso de administrador una sola vez) y queda como tarea de inicio de sesión
// con privilegios, así que después arranca solo, sin avisos. Escucha solo en este PC (127.0.0.1), nunca en la red.
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const SYS32 = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
const PS_EXE = path.join(SYS32, 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const DESTINO = path.join(process.env.ProgramFiles || 'C:\\Program Files', 'CORA-IA', 'Sensor'); // carpeta que un usuario normal no puede modificar
const TAREA = 'CORA-IA Sensor';
const URL_LHM = 'http://127.0.0.1:8085/data.json';

const leer = (f) => { try { return fs.readFileSync(f, 'utf8').trim(); } catch { return ''; } };
const incluido = (resources) => (resources ? path.join(resources, 'sensor') : '');

async function responde() {
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 1500);
    const r = await fetch(URL_LHM, { signal: ctl.signal }); clearTimeout(t);
    return r.ok;
  } catch { return false; }
}

function estado(resources) {
  const src = incluido(resources);
  const hay = process.platform === 'win32' && !!src && fs.existsSync(path.join(src, 'LibreHardwareMonitor.exe'));
  const vSrc = hay ? leer(path.join(src, 'VERSION')) : '';
  const vInst = leer(path.join(DESTINO, 'VERSION'));
  return responde().then((activo) => ({ version: vSrc, incluido: hay, instalado: !!vInst && vInst === vSrc, actualizar: hay && vInst !== vSrc, activo }));
}

const ps = (s) => "'" + String(s).replace(/'/g, "''") + "'";

function guion(src) {
  const usuario = (process.env.USERDOMAIN ? process.env.USERDOMAIN + '\\' : '') + process.env.USERNAME;
  return `$ErrorActionPreference='Stop'
$src=${ps(src)}; $dst=${ps(DESTINO)}; $tarea=${ps(TAREA)}; $usuario=${ps(usuario)}
Stop-ScheduledTask -TaskName $tarea -ErrorAction SilentlyContinue
Get-Process LibreHardwareMonitor -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep -Seconds 1
# Driver PawnIO (lo necesita LibreHardwareMonitor para leer la temperatura de Ryzen e Intel)
if (-not (Test-Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\PawnIO')) {
  $p = Start-Process -FilePath (Join-Path $src 'PawnIO_setup.exe') -ArgumentList '-install','-silent' -Wait -PassThru
  if ($p.ExitCode -ne 0) { throw "PawnIO: codigo $($p.ExitCode)" }
}
New-Item -ItemType Directory -Force -Path $dst | Out-Null
Get-ChildItem -Path (Join-Path $src '*') -Exclude 'PawnIO_setup.exe','VERSION' | Copy-Item -Destination $dst -Recurse -Force
$exe = Join-Path $dst 'LibreHardwareMonitor.exe'
$a = New-ScheduledTaskAction -Execute $exe -WorkingDirectory $dst
$t = New-ScheduledTaskTrigger -AtLogOn -User $usuario
$pr = New-ScheduledTaskPrincipal -UserId $usuario -LogonType Interactive -RunLevel Highest
$s = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -StartWhenAvailable
Register-ScheduledTask -TaskName $tarea -Action $a -Trigger $t -Principal $pr -Settings $s -Force | Out-Null
Copy-Item -Path (Join-Path $src 'VERSION') -Destination (Join-Path $dst 'VERSION') -Force
Start-ScheduledTask -TaskName $tarea`;
}

// Pide permiso de administrador (una vez) y deja el sensor instalado y en marcha
function activar(resources) {
  return new Promise((resolve) => {
    const src = incluido(resources);
    if (process.platform !== 'win32' || !src || !fs.existsSync(path.join(src, 'LibreHardwareMonitor.exe'))) {
      return resolve({ ok: false, error: 'Este instalador no trae el sensor (solo la versión instalada de CORA-IA para Windows lo incluye).' });
    }
    const cod = Buffer.from(guion(src), 'utf16le').toString('base64');
    const lanzar = `$p = Start-Process -FilePath 'powershell.exe' -Verb RunAs -Wait -PassThru -WindowStyle Hidden -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-EncodedCommand','${cod}'; exit $p.ExitCode`;
    execFile(PS_EXE, ['-NoProfile', '-NonInteractive', '-Command', lanzar], { windowsHide: true, timeout: 180000 }, async (err) => {
      if (err) {
        const cancelo = /cancel|canceled|cancelad|denegad|1223/i.test(String(err.message || '') + String(err.stderr || ''));
        return resolve({ ok: false, cancelado: cancelo, error: cancelo ? 'Cancelaste el permiso de administrador.' : 'No se pudo instalar el sensor (código ' + (err.code || '?') + '). Si tu antivirus preguntó por el driver PawnIO, permítelo y vuelve a intentarlo.' });
      }
      for (let i = 0; i < 15; i++) { if (await responde()) return resolve({ ok: true }); await new Promise((r) => setTimeout(r, 1000)); }
      resolve({ ok: false, error: 'El sensor se instaló pero aún no responde. Cierra sesión de Windows y vuelve a entrar, o reinicia el PC.' });
    });
  });
}

module.exports = { estado, activar };
