// tools/build/dist.mjs — empaqueta Cadence para Windows sin salir del proyecto.
//
//   uso: node tools/build/dist.mjs [tarea]
//        por defecto: dist   (instalador + verificación + portable)
//        pack                (solo la carpeta descomprimida)
//
// Hace lo mismo que la cadena de npm run dist, pero con el entorno preparado:
//
//   · ELECTRON_BUILDER_CACHE y ELECTRON_CACHE dentro de .tooling/, para que
//     las herramientas que se descargan (nsis, winCodeSign, Electron) no se
//     queden en la carpeta del usuario, que está en otro disco.
//   · TEMP y TMP en .tmp-work/temp, por lo mismo.
//
// Y con un detalle que solo aparece cuando la caché está dentro del proyecto:
// electron-builder extrae su generador de iconos (un .js de CommonJS) en la
// caché y lo ejecuta con Node. Como el package.json del proyecto dice
// "type": "module", Node lo tomaba por un módulo ES y reventaba con
// "require is not defined in ES module scope". El arreglo es un package.json
// con "type": "commonjs" en la propia caché: a partir de ahí, lo que se
// descarga ahí se carga como CommonJS, que es lo que es.

import { spawn } from 'node:child_process';
import { mkdir, writeFile, access } from 'node:fs/promises';
import { constants } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const tooling = join(root, '.tooling');
const cacheBuilder = join(tooling, 'electron-builder');
const cacheElectron = join(tooling, 'electron');
const temp = join(root, '.tmp-work', 'temp');
const tarea = process.argv[2] || 'dist';

const existe = async (p) => { try { await access(p, constants.F_OK); return true; } catch { return false; } };

/** Deja las cachés dentro del proyecto y con el tipo de módulo correcto. */
async function prepararCache() {
  for (const dir of [cacheBuilder, cacheElectron, temp]) {
    await mkdir(dir, { recursive: true });
  }
  // Lo que electron-builder extrae en su caché es CommonJS. Sin este fichero,
  // Node lo carga como ESM por el "type": "module" del package.json del
  // proyecto y la conversión a .ico falla.
  await writeFile(
    join(cacheBuilder, 'package.json'),
    JSON.stringify({ type: 'commonjs' }, null, 2) + '\n',
    'utf8'
  );
}

const env = {
  ...process.env,
  ELECTRON_BUILDER_CACHE: cacheBuilder,
  ELECTRON_CACHE: cacheElectron,
  TEMP: temp,
  TMP: temp,
};

/**
 * Lanza un comando y espera a que termine.
 * @param {string} cmd
 * @param {string[]} args
 */
function correr(cmd, args) {
  return new Promise((resolve, reject) => {
    const hijo = spawn(cmd, args, {
      cwd: root,
      env,
      shell: true,
      stdio: 'inherit',
    });
    hijo.on('error', reject);
    hijo.on('close', (code) => (code === 0 ? resolve(code) : reject(new Error(`${cmd} ${args.join(' ')} → código ${code}`))));
  });
}

/** El ejecutable de electron-builder que hay en node_modules. */
async function electronBuilder() {
  const cand = join(root, 'node_modules', '.bin', 'electron-builder.cmd');
  if (await existe(cand)) return cand;
  return 'npx electron-builder';
}

await prepararCache();

const pasos = {
  pack: [
    ['npm', ['run', 'icons']],
    ['npm', ['run', 'build']],
    [await electronBuilder(), ['--dir', '--win']],
  ],
  dist: [
    ['npm', ['run', 'icons']],
    ['npm', ['run', 'build']],
    ['npm', ['test']],
    [await electronBuilder(), ['--win']],
    ['npm', ['run', 'verify:pkg']],
    ['npm', ['run', 'portable']],
  ],
};

if (!pasos[tarea]) {
  console.error(`Tarea desconocida: ${tarea}. Vale: ${Object.keys(pasos).join(', ')}`);
  process.exit(1);
}

console.log(`Empaquetando (${tarea}). Cachés dentro del proyecto:\n  ${cacheBuilder}\n  ${cacheElectron}\n`);

for (const [cmd, args] of pasos[tarea]) {
  console.log(`\n=== ${cmd} ${args.join(' ')} ===`);
  try {
    await correr(cmd, args);
  } catch (err) {
    console.error(`\nFallo: ${err.message}`);
    process.exit(1);
  }
}

console.log('\nListo.');
