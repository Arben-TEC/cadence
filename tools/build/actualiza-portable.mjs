// tools/build/actualiza-portable.mjs â€” deja la carpeta portable al dÃ­a.
//
//   npm run portable:update              recompila y copia
//   npm run portable:update -- --sin-build   copia lo que haya en dist/win-unpacked
//
// Por defecto actualiza <Escritorio>/Cadence-Portable del usuario actual. Se puede cambiar
// con CADENCE_PORTABLE (destino) y CADENCE_SOURCE (raÃ­z del proyecto), para que
// el mismo script sirva si se mueve la carpeta o el repositorio.

import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const raiz = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const origen = process.env.CADENCE_SOURCE || raiz;
const destino = process.env.CADENCE_PORTABLE || join(process.env.USERPROFILE || process.env.HOME || '.', 'Desktop', 'Cadence-Portable');
const sinBuild = process.argv.includes('--sin-build');
const { version } = require(join(origen, 'package.json'));

const nodeDir = join(origen, '.tooling', 'node');
const empaquetado = join(origen, 'dist', 'win-unpacked');

/** Cosas del portable que NO se tocan nunca al actualizar. */
const conservar = new Set(['datos', 'Actualizar.cmd', 'LEEME.txt']);

const actualizarCmd = `@echo off
setlocal
set "ORIGEN=${origen}"
set "PORTABLE=%~dp0"
set "NODE=%ORIGEN%\\.tooling\\node\\node.exe"
if not exist "%NODE%" set "NODE=node"
echo Actualizando Cadence desde %ORIGEN% ...
"%NODE%" "%ORIGEN%\\tools\\build\\actualiza-portable.mjs" %*
echo.
pause
`;

const leeme = `Cadence ${version} â€” versiÃ³n portable
================================

Abrir: doble clic en Cadence.exe. No instala nada ni toca el registro.

Actualizar: doble clic en Actualizar.cmd. Cierra Cadence si estÃ¡ abierta,
recompila desde el proyecto y copia los archivos nuevos aquÃ­.

Tus clases y ajustes estÃ¡n en la carpeta datos\\. La actualizaciÃ³n NO la toca:
puedes mover esta carpeta entera a otro equipo y seguir con tus clases.

Si cambias el proyecto de sitio, edita ORIGEN en Actualizar.cmd (o define la
variable de entorno CADENCE_SOURCE antes de actualizar).
`;

function correr(cmd, args, env = process.env) {
  return new Promise((resolve, reject) => {
    const hijo = spawn(cmd, args, { cwd: origen, env, shell: true, stdio: 'inherit' });
    hijo.on('error', reject);
    hijo.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} â†’ cÃ³digo ${code}`))));
  });
}

if (!sinBuild) {
  const env = {
    ...process.env,
    PATH: nodeDir + ';' + (process.env.PATH || ''),
    PUPPETEER_CACHE_DIR: join(origen, '.tooling', 'puppeteer'),
  };
  console.log('Recompilando la app...\n');
  await correr('npm', ['run', 'pack'], env);
}

if (!existsSync(join(empaquetado, 'Cadence.exe')) || !existsSync(join(empaquetado, 'resources', 'app.asar'))) {
  console.error('Falta dist/win-unpacked. Ejecuta antes: npm run pack');
  process.exit(1);
}

// Si la app estÃ¡ abierta, Windows no deja sobrescribir el .exe.
spawnSync('taskkill', ['/F', '/T', '/IM', 'Cadence.exe'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 700));

mkdirSync(destino, { recursive: true });
for (const nombre of readdirSync(destino)) {
  if (conservar.has(nombre)) continue;
  rmSync(join(destino, nombre), { recursive: true, force: true });
}
cpSync(empaquetado, destino, { recursive: true, force: true });
mkdirSync(join(destino, 'datos'), { recursive: true });
writeFileSync(join(destino, 'version.txt'), version + '\n', 'utf8');

// Se escriben solo si faltan, para no pisar cambios hechos a mano.
for (const [nombre, texto] of [['Actualizar.cmd', actualizarCmd], ['LEEME.txt', leeme]]) {
  const ruta = join(destino, nombre);
  if (!existsSync(ruta)) writeFileSync(ruta, texto, 'utf8');
}

console.log(`\nPortable al dÃ­a: ${destino}`);
console.log('  versiÃ³n ' + version + ' Â· tus datos se han conservado en datos\\');
console.log('  abre Cadence.exe, o usa Actualizar.cmd la prÃ³xima vez.');

