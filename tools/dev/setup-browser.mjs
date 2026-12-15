// tools/dev/setup-browser.mjs — deja el Chrome de puppeteer dentro del proyecto.
//
//   uso: node tools/dev/setup-browser.mjs
//
// El smoke test y las pruebas de vídeo necesitan un Chrome de verdad, y
// puppeteer lo descarga solo… pero en la carpeta de caché del usuario, que
// está en otro disco. Aquí se descarga en .tooling/puppeteer/, dentro del
// proyecto, para no dejar nada fuera.
//
// Qué instala:
//   · Chrome (el que puppeteer pide) en .tooling/puppeteer
//
// Con el caché en su sitio, el smoke se lanza con:
//
//   set PUPPETEER_CACHE_DIR=%CD%\.tooling\puppeteer
//   npm run smoke

import { spawn } from 'node:child_process';
import { access, mkdir } from 'node:fs/promises';
import { constants } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const tooling = join(root, '.tooling');
const cache = join(tooling, 'puppeteer');

const existe = async (p) => { try { await access(p, constants.F_OK); return true; } catch { return false; } };

// El binario de puppeteer: node_modules/puppeteer/... o el que trae la
// dependencia. Se usa su CLI, que es quien sabe qué versión de Chrome pedir.
const cli = join(root, 'node_modules', 'puppeteer', 'lib', 'esm', 'puppeteer', 'node', 'cli.js');
if (!(await existe(cli))) {
  throw new Error(
    'puppeteer no está instalado. Antes: npm install\n' +
    '(se necesita para el smoke y para las pruebas de vídeo)'
  );
}

await mkdir(tooling, { recursive: true });

console.log('Descargando el Chrome de puppeteer en ' + cache);
const hijo = spawn(process.execPath, [cli, 'browsers', 'install', 'chrome'], {
  stdio: 'inherit',
  env: { ...process.env, PUPPETEER_CACHE_DIR: cache },
});
const codigo = await new Promise((r) => hijo.on('close', r));
if (codigo !== 0) throw new Error('la instalación de Chrome terminó con código ' + codigo);

console.log(`
Chrome listo.

  PUPPETEER_CACHE_DIR=${cache}

Para lanzar el smoke:

  set PUPPETEER_CACHE_DIR=%CD%\\.tooling\\puppeteer
  npm run smoke
`);
