// Avisos: reenvía las notificaciones de Windows de este PC al celular y a la otra laptop.
// Apagado por defecto. Solo se guardan en memoria las últimas 30; nunca se escriben en disco.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const SCRIPT = String.raw`$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.Encoding]::UTF8
function Decir($o){ [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress)); [Console]::Out.Flush() }
try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $null=[Windows.UI.Notifications.Management.UserNotificationListener,Windows.UI.Notifications,ContentType=WindowsRuntime]
  $null=[Windows.UI.Notifications.UserNotification,Windows.UI.Notifications,ContentType=WindowsRuntime]
  $m=([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation' + [char]96 + '1' })[0]
  function Esperar($op,$tipo){ $t=$m.MakeGenericMethod($tipo).Invoke($null,@($op)); if(-not $t.Wait(30000)){ throw 'sin respuesta' }; $t.Result }
  $l=[Windows.UI.Notifications.Management.UserNotificationListener]::Current
  $a=Esperar ($l.RequestAccessAsync()) ([Windows.UI.Notifications.Management.UserNotificationListenerAccessStatus])
  if("$a" -ne 'Allowed'){ throw "acceso $a" }
  $vistos=@{}; $primera=$true
  while($true){
    $ns=Esperar ($l.GetNotificationsAsync([Windows.UI.Notifications.NotificationKinds]::Toast)) ([System.Collections.Generic.IReadOnlyList[Windows.UI.Notifications.UserNotification]])
    foreach($n in $ns){
      if($vistos.ContainsKey($n.Id)){ continue }
      $vistos[$n.Id]=1
      if($primera){ continue }
      try {
        $b=$n.Notification.Visual.GetBinding('ToastGeneric')
        $x=@($b.GetTextElements() | ForEach-Object { $_.Text })
        Decir @{app=$n.AppInfo.DisplayInfo.DisplayName; titulo=[string]$x[0]; texto=(($x | Select-Object -Skip 1) -join ' ')}
      } catch {}
    }
    if($primera){ $primera=$false; Decir @{listo=$true} }
    Start-Sleep -Seconds 2
  }
} catch { Decir @{error=$_.Exception.Message} }`;

const corta = (v, n) => String(v || '').slice(0, n);

function crear({ dir, plataforma = process.platform }) {
  const archivo = path.join(dir, 'cora-avisos.json');
  let activo = false, proc = null, error = '', ultimo = 0, lista = [];
  const sesion = Date.now().toString(36);
  try { activo = JSON.parse(fs.readFileSync(archivo, 'utf8')).activo === true; } catch {}

  function recibir(linea) {
    let o; try { o = JSON.parse(linea); } catch { return; }
    if (o.error) { error = 'Windows no dejó leer las notificaciones: ' + corta(o.error, 160); return; }
    if (o.listo) { error = ''; return; }
    lista.push({ n: ++ultimo, app: corta(o.app, 60), titulo: corta(o.titulo, 120), texto: corta(o.texto, 300), t: Date.now() });
    if (lista.length > 30) lista.shift();
  }
  function arrancar() {
    if (proc || !activo || plataforma !== 'win32') return;
    const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const p = spawn(exe, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(SCRIPT, 'utf16le').toString('base64')], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    proc = p; error = '';
    let buf = '';
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { recibir(buf.slice(0, i).trim()); buf = buf.slice(i + 1); } });
    p.on('error', () => { error = 'No pude iniciar la lectura de notificaciones.'; if (proc === p) proc = null; });
    p.on('exit', () => { if (proc === p) proc = null; });
  }
  function detener() { try { proc && proc.kill(); } catch {} proc = null; }

  return {
    arrancar, detener,
    activar(v) {
      activo = v === true; error = '';
      try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(archivo, JSON.stringify({ activo })); } catch {}
      if (activo) arrancar(); else { detener(); lista = []; }
      return { ok: true, activo };
    },
    leer(desde) { return { ok: true, activo, error, sesion, ultimo, avisos: lista.filter((x) => x.n > (Number(desde) || 0)) }; },
    _t: { recibir },
  };
}

module.exports = { crear };
