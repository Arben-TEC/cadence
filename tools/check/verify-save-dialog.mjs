// Prueba el guardado como lo hace una persona: pulsa el botón, aparece el diálogo
// de "guardar como" de Windows, escribe una ruta y le da a Guardar. Al final
// comprueba que el fichero existe de verdad.
//
// Los pasos con teclado los hace PowerShell (SendKeys) porque el diálogo es de
// Windows y desde el CDP no se puede tocar.
import { spawn } from 'node:child_process';
import { existsSync, statSync, readFileSync } from 'node:fs';
import { dirTemporalSync } from '../dev/tmp.mjs';
import { join } from 'node:path';

const exe = process.env.LOCALAPPDATA + '\\Programs\\Cadence\\Cadence.exe';
const PORT = 9600 + Math.floor(Math.random() * 200);
const perfil = dirTemporalSync('cadence-guardar');
const destino = join(perfil, 'clase-guardada.cadence');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const hijo = spawn(exe, [`--remote-debugging-port=${PORT}`, `--user-data-dir=${perfil}`], { stdio: 'ignore' });
let listo = false;
for (let i = 0; i < 40 && !listo; i++) {
  try { listo = (await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok; } catch { /* aun no */ }
  if (!listo) await sleep(250);
}
if (!listo) { console.error('la app no abrió el puerto de depuración'); hijo.kill(); process.exit(1); }

const { default: puppeteer } = await import('puppeteer');
const navegador = await puppeteer.connect({ browserURL: `http://127.0.0.1:${PORT}` });
const page = await (await navegador.waitForTarget((t) => t.type() === 'page' && t.url().startsWith('app://'), { timeout: 20000 })).page();
await page.waitForFunction('window.__spinning && window.__spinning.chart', { timeout: 20000 });

// Clase con algo que guardar: nombre y puntos.
await page.evaluate(() => {
  const s = window.__spinning;
  s.closeIntro();
  s.state.name = 'Clase de prueba de guardado';
  s.chart.setDuration(600);
  s.chart.setPoints([{ t: 0, i: 35 }, { t: 200, i: 80 }, { t: 600, i: 50 }]);
});
await sleep(400);

// Se pulsa "Guardar clase": eso dispara la descarga y, con el arreglo, el diálogo
// de "guardar como" de Windows.
await page.evaluate(() => document.getElementById('btnCadence').click());
await sleep(2500);

// El diálogo tiene el foco. Se le escribe la ruta completa y se le da a Guardar.
//
// El diálogo se busca por su ventana (clase #32770, la de Windows) y no por
// AppActivate('Guardar'), que no lo encuentra: el título real es "Guardar
// cadence" (el nombre y la extensión del fichero) y el título puede cambiar
// con el tipo de fichero.
const powershell = `
Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public class W {
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumChildWindows(IntPtr p, EnumWindowsProc cb, IntPtr l);
  public delegate bool EnumWindowsProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr SetFocus(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, string l);
  [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
}
"@
# Se busca la ventana del diálogo ("Guardar ...") y dentro el campo de texto y
# el botón de guardar. Se escribe con WM_SETTEXT y se pulsa con BM_CLICK: no
# hace falta el foco, que en una sesión sin escritorio interactivo no se puede
# robar (y SendKeys se queda sin escribir nada).
$script:dlg = [IntPtr]::Zero
$cb = [W+EnumWindowsProc]{ param($h,$l)
  $sb = New-Object System.Text.StringBuilder 512
  [W]::GetWindowText($h,$sb,512) | Out-Null
  $cn = New-Object System.Text.StringBuilder 64
  [W]::GetClassName($h,$cn,64) | Out-Null
  if ($sb.Length -gt 0 -and $sb.ToString() -like 'Guardar*' -and $cn.ToString() -eq '#32770' -and [W]::IsWindowVisible($h)) {
    $script:dlg = $h
    return $false
  }
  return $true
}
[W]::EnumWindows($cb, [IntPtr]::Zero) | Out-Null
if ($script:dlg -eq [IntPtr]::Zero) { 'diálogo: no'; exit 1 }
$script:edit = [IntPtr]::Zero
$script:boton = [IntPtr]::Zero
$cb2 = [W+EnumWindowsProc]{ param($h,$l)
  $cn = New-Object System.Text.StringBuilder 64
  [W]::GetClassName($h,$cn,64) | Out-Null
  $tx = New-Object System.Text.StringBuilder 256
  [W]::GetWindowText($h,$tx,256) | Out-Null
  if ($cn.ToString() -eq 'Edit' -and $script:edit -eq [IntPtr]::Zero) { $script:edit = $h }
  if ($cn.ToString() -eq 'Button' -and $tx.ToString() -eq 'Guardar') { $script:boton = $h }
  return $true
}
[W]::EnumChildWindows($script:dlg, $cb2, [IntPtr]::Zero) | Out-Null
if ($script:edit -eq [IntPtr]::Zero) { 'diálogo: sin campo'; exit 1 }
$WM_SETTEXT = 0x000C
[W]::SendMessage($script:edit, $WM_SETTEXT, [IntPtr]::Zero, '${destino.replace(/'/g, "''")}') | Out-Null
Start-Sleep -Milliseconds 500
if ($script:boton -ne [IntPtr]::Zero) {
  $BM_CLICK = 0x00F5
  [W]::SendMessage($script:boton, $BM_CLICK, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null
} else {
  # si no se encuentra el botón, se manda el ENTER al diálogo
  $WM_COMMAND = 0x0111
  [W]::SendMessage($script:dlg, $WM_COMMAND, [IntPtr]1, [IntPtr]::Zero) | Out-Null
}
Start-Sleep -Milliseconds 2500
"diálogo: encontrado"
`;
const teclas = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', powershell], { stdio: ['ignore', 'pipe', 'pipe'] });
let salidaTeclas = '';
teclas.stdout.on('data', (b) => (salidaTeclas += String(b)));
await new Promise((r) => teclas.on('close', r));
await sleep(3000);

const existe = existsSync(destino);
const bytes = existe ? statSync(destino).size : 0;
const esZip = existe && readFileSync(destino).subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]));

console.log('diálogo:', salidaTeclas.trim());
console.log('fichero escrito:', existe, existe ? `${bytes} bytes` : '', esZip ? '(ZIP de Cadence)' : '');
await navegador.disconnect();
hijo.kill();
process.exit(existe && esZip ? 0 : 1);
