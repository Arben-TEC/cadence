// tools/check/test-device.mjs — prueba el APK en un móvil de verdad.
//
//   uso: node tools/check/test-device.mjs [--install]
//        --install  instala primero el APK (hace falta la primera vez)
//
// Esta es la prueba que en el ordenador no se puede hacer: que la app arranque de
// verdad en un teléfono. El APK está firmado, así que se instala sin Trickery
// (solo puede instalar el paquete que se ha downloaded y autorizado el usuario).
//
// Qué hace, en orden:
//   1. comprueba el móvil conectado
//   2. borra los datos de una instalación anterior (para partir de cero)
//   3. instala el APK
//   4. lo arranca
//   5. lee el logcat buscando errores de JavaScript
//   6. comprueba que la WebView está viva (no en pantalla blanca)
//   7. saca una captura a dist/movil/pantalla-*.png
//
// Sale con código distinto de 0 si la app no arranca o deja errores.

import { execFile } from 'node:child_process';
import { mkdir, writeFile, readdir, rm, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { inflateSync } from 'node:zlib';

const run = promisify(execFile);
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const ADB = join(root, '.tooling', 'android-sdk', 'platform-tools', 'adb.exe');
const salida = join(root, 'dist', 'movil');
// La versión y el id salen de los ficheros que mandan (package.json y
// capacitor.config.json): antes estaban escritos a mano y la prueba buscaba un
// APK con un nombre que ya no existía.
const { version } = JSON.parse((await readFile(join(root, 'package.json'), 'utf8')).replace(/^\uFEFF/, ''));
const config = JSON.parse((await readFile(join(root, 'capacitor.config.json'), 'utf8')).replace(/^\uFEFF/, ''));
const apk = join(salida, `Cadence-${version}-release.apk`);
const PAQUETE = config.appId;

const instalar = process.argv.includes('--install');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
let failed = 0;
function check(name, ok, extra = '') {
  results.push({ name, ok });
  if (!ok) failed++;
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${name}${extra ? ' → ' + extra : ''}`);
}

async function adb(args, opts = {}) {
  return run(ADB, args, { maxBuffer: 1024 * 1024 * 64, ...opts });
}

if (!existsSync(ADB)) {
  console.error('Falta adb. Ejecuta: npm run mobile:setup');
  process.exit(2);
}
if (instalar && !existsSync(apk)) {
  console.error(`No existe ${apk}. Compila antes: npm run android:apk`);
  process.exit(2);
}

console.log(`test-device: ${instalar ? 'instalando y probando' : 'probando'} en el móvil\n`);

/* ---------------- 1. el móvil ---------------- */
let devices = '';
try {
  devices = (await adb(['devices'])).stdout;
} catch (e) {
  console.error('adb no arranca: ' + e.message);
  process.exit(2);
}
const lineas = devices.split('\n').slice(1).map((l) => l.trim()).filter(Boolean);
const listo = lineas.find((l) => l.endsWith('device'));
if (!listo) {
  const estado = lineas.join(' | ') || 'ninguno';
  console.error(`test-device: no hay un móvil autorizado (${estado}).`);
  if (lineas.some((l) => l.includes('unauthorized'))) {
    console.error('  → desbloquea el móvil y acepta "Permitir depuración USB".');
  }
  process.exit(2);
}
const serial = listo.split(/\s+/)[0];
const modelo = (await adb(['-s', serial, 'shell', 'getprop', 'ro.product.model'])).stdout.trim();
const android = (await adb(['-s', serial, 'shell', 'getprop', 'ro.build.version.release'])).stdout.trim();
check('hay un móvil autorizado', true, `${modelo} · Android ${android}`);

/* ---------------- 2 y 3. instalar ---------------- */
if (instalar) {
  // Se borra lo anterior: si la app se queda con el autoguardado de una versión
  // previa, la prueba no parte de cero y no se sabe qué es lo que se ve.
  await adb(['-s', serial, 'uninstall', PAQUETE]).catch(() => { /* no estaba */ });
  let salidaInstala;
  try {
    salidaInstala = (await adb(['-s', serial, 'install', '-r', apk], { timeout: 300000 })).stdout;
  } catch (e) {
    check('el APK se instala', false, String(e.stdout || e.stderr || e.message).slice(0, 300));
    process.exit(1);
  }
  check('el APK se instala en el móvil', /Success/i.test(salidaInstala), salidaInstala.trim());
} else {
  const instalado = (await adb(['-s', serial, 'shell', 'pm', 'list', 'packages', PAQUETE])).stdout.includes(PAQUETE);
  check('la app ya está instalada', instalado, instalado ? '' : 'usa --install');
  if (!instalado) process.exit(1);
}

/* ---------------- 4. despertar y arrancar ---------------- */
// Si la pantalla está apagada o bloqueada, screencap devuelve negro y la prueba
// no vale para nada. Se despierta y se quita el bloqueo antes de mirar nada.
await adb(['-s', serial, 'shell', 'input', 'keyevent', '224']).catch(() => { /* */ }); // KEYCODE_WAKEUP
await adb(['-s', serial, 'shell', 'wm', 'dismiss-keyguard']).catch(() => { /* */ });
await sleep(1200);
const energia = (await adb(['-s', serial, 'shell', 'dumpsys', 'power'])).stdout;
const despierta = /mWakefulness=Awake/.test(energia);
check('el móvil está encendido y desbloqueado', despierta, despierta ? '' : 'despiértalo y vuelve a pasar la prueba');

await adb(['-s', serial, 'logcat', '-c']).catch(() => { /* sin permisos */ });
await adb(['-s', serial, 'shell', 'am', 'force-stop', PAQUETE]).catch(() => { /* */ });
await adb(['-s', serial, 'shell', 'monkey', '-p', PAQUETE, '-c', 'android.intent.category.LAUNCHER', '1'])
  .catch(() => { /* */ });
await sleep(5000);

// `pidof` sale con código 1 cuando no encuentra el proceso, que en este caso solo
// significa que aún no ha arrancado: se espera un poco y se pregunta otra vez.
let pid = '';
for (let i = 0; i < 10 && !pid.trim(); i++) {
  if (i) await sleep(1500);
  const r = await adb(['-s', serial, 'shell', 'pidof', PAQUETE]).catch(() => ({ stdout: '' }));
  pid = (r.stdout || '').trim();
}
check('la app arranca y se queda en pie', !!pid && pid !== ' ', pid || 'no hay proceso');

/* ---------------- 5. errores de JavaScript ---------------- */
// La consola del WebView llega a logcat como "chromium"/"Capacitor/Console". Se
// filtran los mensajes que Chromium escupe solo por informative (variations seed,
// por ejemplo): no son errores de la app y no deben tapar los de verdad.
const RUIDO = [
  /variations_seed_loader/,
  /Failed to open file for reading/,
  /\[INFO:/,
  /com\.android\.webview:samples/,
  /GetVSyncParamsIfAvailable/,
  /OpenGLRenderer|HWUI/,
  /libEGL|Choreographer/,
];
const log = (await adb(['-s', serial, 'logcat', '-d', '-v', 'time'])).stdout;
const delLog = log.split('\n').filter((l) => l.trim());
const relevantes = delLog.filter((l) => !RUIDO.some((r) => r.test(l)));
const jsErrores = relevantes.filter((l) =>
  /Capacitor\/Console|Uncaught|TypeError|ReferenceError|SyntaxError|Failed to execute|is not a function|is not defined/i.test(l)
);
check('la WebView no ha dado errores de JavaScript', jsErrores.length === 0,
  jsErrores.slice(0, 3).join(' ⏎ ').slice(0, 400));

// "VM exiting with result code 0" es la instancia anterior cerrándose bien: no es
// un fallo. Y el logcat mezcla lo que hacen otras apps —el proceso de telemetría
// del fabricante, por ejemplo—, así que solo cuentan los choques de Cadence.
const esNuestro = new RegExp(`\\(${pid}[)\\s:]`);
const choques = relevantes.filter((l) =>
  (/FATAL EXCEPTION|beginning of crash/.test(l) && esNuestro.test(l))
  || new RegExp(`${PAQUETE}[^\\n]*has died`).test(l)
);
check('la app no ha petado', choques.length === 0, choques.slice(0, 2).join(' ⏎ ').slice(0, 300));

/* ---------------- 6. está pintando ---------------- */
// Una pantalla en blanco o negra es el fallo más difícil de ver y el más grave:
// la app "arranca" pero no enseña nada. Para notarlo hay que mirar los píxeles de
// verdad, no el tamaño del fichero: un PNG negro pesa poco y aun así no hay nada
// pintado. Así que se decodifica la captura y se mide el contraste.
const captura = (await adb(['-s', serial, 'exec-out', 'screencap', '-p'], { encoding: 'buffer' })).stdout;
await mkdir(salida, { recursive: true });
const sello = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const fichero = join(salida, `pantalla-${sello}.png`);
await writeFile(fichero, captura);

const pixeles = analizarPng(captura);
if (!pixeles) {
  check('la captura se ha podido leer', false, 'no es un PNG que se entienda');
} else if (!despierta) {
  check('la app ha pintado algo en pantalla', false, 'la pantalla estaba apagada: no se puede juzgar');
} else {
  // Una app con interfaz (fondos oscuros, texto, botones verdes) tiene bastante
  // contraste; una pantalla plana, no. 8 es un suelo que no da falsos positivos
  // con degradados suaves y sí salta con un plano entero.
  check('la app ha pintado la interfaz (no una pantalla plana)',
    pixeles.desviacion > 8, `contraste ${pixeles.desviacion.toFixed(1)}, brillo medio ${pixeles.medio.toFixed(0)}`);
}

/* ---------------- resumen ---------------- */
console.log(`
${results.length - failed}/${results.length} comprobaciones OK
Captura: ${fichero.replace(root + '\\', '')}
`);
console.log(`Salir de la app: adb -s ${serial} shell input keyevent 4`);
process.exit(failed ? 1 : 0);

/**
 * Decodifica un PNG y mide el contraste de los píxeles. Un PNG solo con filtros
 * "none" o los cinco estándar; es lo que devuelve screencap.
 * @param {Buffer} png
 * @returns {{medio: number, desviacion: number}|null}
 */
function analizarPng(png) {
  try {
    if (png.readUInt32BE(0) !== 0x89504e47) return null;
    let p = 8;
    let ancho = 0, alto = 0, canales = 4;
    const trozos = [];
    while (p < png.length - 8) {
      const largo = png.readUInt32BE(p);
      const tipo = png.toString('latin1', p + 4, p + 8);
      const datos = png.subarray(p + 8, p + 8 + largo);
      if (tipo === 'IHDR') {
        ancho = datos.readUInt32BE(0);
        alto = datos.readUInt32BE(4);
        canales = { 0: 1, 2: 3, 4: 2, 6: 4 }[datos[9]] ?? 4;
      } else if (tipo === 'IDAT') {
        trozos.push(datos);
      } else if (tipo === 'IEND') break;
      p += 12 + largo;
    }
    if (!ancho || !trozos.length) return null;

    const crudo = inflateSync(Buffer.concat(trozos));
    const paso = ancho * canales;
    const filas = new Uint8Array(paso * alto);
    let origen = 0;
    for (let y = 0; y < alto; y++) {
      const filtro = crudo[origen++];
      const fila = filas.subarray(y * paso, (y + 1) * paso);
      const previa = y ? filas.subarray((y - 1) * paso, y * paso) : null;
      for (let x = 0; x < paso; x++) {
        const valor = crudo[origen + x];
        const a = x >= canales ? fila[x - canales] : 0;
        const b = previa ? previa[x] : 0;
        const c = previa && x >= canales ? previa[x - canales] : 0;
        fila[x] = (valor + (filtro === 0 ? 0
          : filtro === 1 ? a
          : filtro === 2 ? b
          : filtro === 3 ? (a + b) >> 1
          : paeth(a, b, c))) & 0xff;
      }
      origen += paso;
    }

    // Brillo medio y su desviación, muestreando para no tardar en 2 M de píxeles.
    let suma = 0, suma2 = 0, n = 0;
    for (let y = 0; y < alto; y += 3) {
      for (let x = 0; x < ancho; x += 3) {
        const i = y * paso + x * canales;
        const brillo = 0.299 * filas[i] + 0.587 * filas[i + 1] + 0.114 * filas[i + 2];
        suma += brillo; suma2 += brillo * brillo; n++;
      }
    }
    const medio = suma / n;
    return { medio, desviacion: Math.sqrt(Math.max(0, suma2 / n - medio * medio)) };
  } catch {
    return null;
  }
}

/** Predicción Paeth, la del filtro 4 de PNG. */
function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}