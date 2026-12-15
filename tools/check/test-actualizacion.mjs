// tools/check/test-actualizacion.mjs — comprueba que instalar encima de una instalación
// existente funciona, que es lo que hará cada cliente al actualizar.
//
// Es una comprobación que hay que hacer a mano, porque instalar y desinstalar son
// operaciones lentas (varios minutos) y tocan el equipo: por eso vive aquí y no en
// `npm test`, que tiene que poder correr en cualquier momento.
//
//   node tools/check/test-actualizacion.mjs              # instala la 1ª vez y actualiza
//   node tools/check/test-actualizacion.mjs --instalador <ruta.exe>
//
// AVISA: instala y desinstala Cadence en este equipo. No lo ejecutes con la app
// abierta ni con trabajo sin guardar.
import { existsSync, rmSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { productName } = require('../../package.json');
const DIST = join(process.cwd(), 'dist');
const INST_DIR = join(process.env.LOCALAPPDATA || '', 'Programs', productName);
const UNINST = join(INST_DIR, `Uninstall ${productName}.exe`);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const adir = process.argv.indexOf('--instalador');
const instalador = adir >= 0 ? process.argv[adir + 1] : join(DIST, `${productName}-Setup-1.0.0.exe`);

if (!existsSync(instalador)) {
  console.error(`test-actualizacion: no está el instalador ${instalador}`);
  console.error('  compílalo antes con `npm run dist`');
  process.exit(1);
}

/** ¿Está la app corriendo? El instalador la necesita cerrada. */
function corriendo() {
  const r = spawnSync('tasklist', ['/FI', 'IMAGENAME eq Cadence.exe', '/NH'], { encoding: 'utf8' });
  return (r.stdout || '').toLowerCase().includes('cadence.exe');
}

/** Ejecuta el instalador en silencio y devuelve su código de salida. */
function instalar() {
  const r = spawnSync(instalador, ['/S'], { encoding: 'utf8', timeout: 600000 });
  return r.status;
}

function desinstalar() {
  if (!existsSync(UNINST)) return null;
  return spawnSync(UNINST, ['/S'], { encoding: 'utf8', timeout: 600000 }).status;
}

function versionInstalada() {
  const ps = `$k='HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall'; ` +
    `Get-ChildItem $k | Get-ItemProperty | Where-Object { $_.DisplayName -like '${productName}*' } | ` +
    `ForEach-Object { $_.DisplayVersion }`;
  try {
    return execFileSync('powershell', ['-NoProfile', '-Command', ps], { encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
}

console.log(`test-actualizacion: ${instalador}`);
if (corriendo()) {
  console.error('  Cadence está abierta. Ciérrala antes (si no, el instalador no puede).');
  process.exit(1);
}

console.log('\n1) instalación limpia');
let estado = desinstalar();      // empieza siempre desde cero, para que valga
if (estado !== null) console.log(`   desinstalación previa: ${estado}`);
await sleep(3000);
let r = instalar();
console.log(`   instalador: ${r} ${r === 0 ? 'ok' : 'FALLO'}`);
const v1 = versionInstalada();
console.log(`   versión instalada: ${v1 || '(ninguna)'}`);

if (r !== 0 || !v1) {
  console.log('\nLa instalación limpia falla: no tiene sentido seguir con la actualización.');
  process.exit(1);
}

console.log('\n2) actualizar encima (esto es lo que hará el cliente)');
// Se espera un poco: recién escritos, el antivirus los tiene bloqueados un rato y
// el instalador falla por eso (ver el apartado «Actualizar» del README).
await sleep(30000);
r = instalar();
const v2 = versionInstalada();
console.log(`   instalador: ${r} ${r === 0 ? 'ok' : 'FALLO'}`);
console.log(`   versión instalada: ${v2 || '(ninguna)'}`);
console.log(`   datos del usuario intactos: ${existsSync(join(process.env.APPDATA || '', productName))}`);

if (r !== 0) {
  console.log(`
  FALLO al actualizar. Es el fallo que se ha visto varias veces en este equipo:
  electron-builder lanza el desinstalador antiguo, y si no puede mover la carpeta de
  instalación (algún archivo bloqueado) ese desinstalador sale con código 2, el
  instalador reintenta 5 veces y acaba diciendo «No se puede cerrar Cadence», que
  es un mensaje engañoso: la app no está abierta.

  Antes de nada, comprueba que no hay ningún Cadence.exe corriendo y reintenta:
    tasklist /FI "IMAGENAME eq Cadence.exe"
`);
} else if (v2 !== v1) {
  console.log(`\nok: ha pasado de ${v1} a ${v2}.`);
} else {
  console.log(`\nok: la actualización se completó (sigue en ${v2}, que es lo esperado).`);
}