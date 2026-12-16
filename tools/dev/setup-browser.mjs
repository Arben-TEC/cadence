import { spawn } from 'node:child_process';
import { access, mkdir } from 'node:fs/promises';
import { constants } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const tooling = join(root, '.tooling');
const cache = join(tooling, 'puppeteer');

const existe = async (p) => { try { await access(p, constants.F_OK); return true; } catch { return false; } };

// El CLI de puppeteer cambia de ruta según versión; probamos las conocidas.
const candidatos = [
  join(root, 'node_modules', 'puppeteer', 'lib', 'esm', 'puppeteer', 'node', 'cli.js'),
  join(root, 'node_modules', 'puppeteer', 'lib', 'cjs', 'puppeteer', 'node', 'cli.js'),
  join(root, 'node_modules', 'puppeteer', 'lib', 'puppeteer', 'node', 'cli.js'),
];
let cli = null;
for (const c of candidatos) { if (await existe(c)) { cli = c; break; } }
if (!cli) {
  throw new Error(
    'puppeteer no está instalado o su CLI no se encontró. Antes: npm install\n' +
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
