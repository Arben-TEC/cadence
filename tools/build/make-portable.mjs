// tools/build/make-portable.mjs — la versión sin instalar: un .zip con la app dentro.
//
//   uso: node tools/build/make-portable.mjs
//
// Se hace aquí y no con el objetivo `portable` de electron-builder por un motivo
// medido en este equipo: ese objetivo es un stub de NSIS que extrae los 408 MB de
// Electron en %TEMP% en CADA arranque, y aquí se quedaba en un bucle sin llegar a
// lanzar la app (la app en sí no tiene nada: el ejecutable que extrae el propio
// stub, a mano, arranca bien desde %TEMP% y desde el disco). Un .zip con los
// mismos ficheros no hace eso: se descomprime una vez y se ejecuta tal cual.
//
// El .zip se arma con el 7-Zip que ya viene dentro de node_modules (electron-winstaller),
// que escribe a disco porstreaming y no necesita los 430 MB en memoria.

import { spawn } from 'node:child_process';
import { existsSync, rmSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const dist = join(root, 'dist');
const origen = join(dist, 'win-unpacked');
const { version } = require('../../package.json');
const salida = join(dist, `Cadence-${version}-portable.zip`);

if (!existsSync(join(origen, 'Cadence.exe')) || !existsSync(join(origen, 'resources', 'app.asar'))) {
  console.error('make-portable: falta dist/win-unpacked. Ejecuta antes: npx electron-builder --win');
  process.exit(1);
}

const sieteZip = join(root, 'node_modules', 'electron-winstaller', 'vendor', '7z.exe');
if (!existsSync(sieteZip)) {
  console.error('make-portable: no encuentro el 7z de node_modules/electron-winstaller');
  process.exit(1);
}

if (existsSync(salida)) rmSync(salida);

// -mx=1: rápida y suficiente. La app ya viene comprimida dentro (los binarios de
// Electron no tienen nada que ocultar) y lo que se busca es que se descomprima
// deprisa en el PC de destino.
const codigo = await new Promise((resolve) => {
  const hijo = spawn(
    sieteZip,
    ['a', '-tzip', '-mx=1', '-bso0', '-bsp0', salida, join(origen, '*')],
    { cwd: origen, stdio: ['ignore', 'ignore', 'pipe'], shell: false }
  );
  let err = '';
  hijo.stderr.on('data', (b) => (err += String(b)));
  hijo.on('error', () => resolve(1));
  hijo.on('close', (c) => {
    if (c !== 0) console.error(err.trim());
    resolve(c ?? 1);
  });
});

if (codigo !== 0 || !existsSync(salida)) {
  console.error('make-portable: no se pudo crear el .zip');
  process.exit(1);
}
const mb = (statSync(salida).size / (1 << 20)).toFixed(1);
console.log(`make-portable: ${salida} (${mb} MB)`);
console.log('  descomprimir donde quieras y ejecutar Cadence.exe: no instala nada.');
