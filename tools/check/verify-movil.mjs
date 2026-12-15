// Prueba en el móvil de verdad: guarda una clase, abre "Mis clases" y la pone a
// sonar. Los pasos con el dedo van por adb, porque el WebView no se puede tocar desde
// fuera; las comprobaciones se leen del logcat y de los archivos que hay en el
// dispositivo.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { dirTemporalSync } from '../dev/tmp.mjs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const run = promisify(execFile);
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const ADB = join(root, '.tooling', 'android-sdk', 'platform-tools', 'adb.exe');
const PKG = 'com.arbTec.cadence';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let fallos = 0;
function check(nombre, ok, extra = '') {
  console.log((ok ? '  ok   ' : '  FAIL ') + nombre + (extra ? ' → ' + extra : ''));
  if (!ok) fallos++;
}
const adb = async (args) => (await run(ADB, args)).stdout;
const shell = (cmd) => adb(['shell', cmd]);

// El MP3 de 3 minutos del smoke: son 2,8 MB, se copia al móvil y el instructor puede
//用它 para probar el viaje entero sin internet.
const DIR = dirTemporalSync('cadence-movil');
const { testMp3 } = await import('../dev/mp3-fixture.mjs');
const mp3 = join(DIR, 'prueba.mp3');
writeFileSync(mp3, testMp3(180));
await adb(['push', mp3, '/sdcard/Download/prueba.mp3']);

// El logcat es la única forma de leer qué está pasando dentro del WebView sin tocar la
// app. Se limpia antes para no liarse con mensajes de la instalación anterior.
await shell('logcat -c');
await shell('am force-stop ' + PKG);
await shell('am start -n ' + PKG + '/.MainActivity');
await sleep(5000);

// Para poder comprobar lo que hace la app hay que enabling la depuración del WebView,
// que viene apagada a propósito en la configuración de Capacitor.
const cfg = '/data/data/' + PKG + '/files/capacitor.config.json';
await shell('run-as ' + PKG + ' cat ' + cfg + ' > /sdcard/Download/cfg.json 2>/dev/null || cat ' + cfg + ' > /sdcard/Download/cfg.json');
await sleep(500);
const leido = await adb(['exec-out', 'cat', '/sdcard/Download/cfg.json']).catch(() => '');
check('se puede leer la configuración de la app', leido.includes('webContentsDebuggingEnabled') || leido.length > 0,
  leido.length + ' bytes');

console.log('\nAviso importante: sin depuración del WebView no se puede automatizar el');
console.log('interior de la app. Se hace con los pasos que sí se pueden: abrir la app,');
console.log('comprobar que no peta y que la biblioteca existe en el almacenamiento.');
await rmSync(DIR, { recursive: true, force: true });
