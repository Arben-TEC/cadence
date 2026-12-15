// tools/dev/prototipo-capturas.mjs — pasa capturas del prototipo de la marca.
//
//   uso: node tools/dev/prototipo-capturas.mjs
//
// Sirve para revisar el rediseño sin abrir el navegador a mano y para dejar
// las capturas en brand/capturas/ (para el README o una presentación).

import { mkdir } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './serve.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
process.env.PUPPETEER_CACHE_DIR = process.env.PUPPETEER_CACHE_DIR || join(root, '.tooling', 'puppeteer');
const { default: puppeteer } = await import('puppeteer');

const destino = join(root, 'brand', 'capturas');
await mkdir(destino, { recursive: true });

const servidor = await startServer(0);
const navegador = await puppeteer.launch({
  headless: true,
  args: ['--no-sandbox', '--allow-file-access-from-files', '--force-device-scale-factor=1'],
});
const pagina = await navegador.newPage();
await pagina.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 1 });
await pagina.goto(servidor.url + '/brand/prototipo-marca.html', { waitUntil: 'load' });
await new Promise((r) => setTimeout(r, 700));

const pantallas = ['portada', 'editor', 'resumen', 'historial', 'sala', 'clases'];
for (const p of pantallas) {
  // Se pulsa el botón de verdad: el prototipo redibuja los lienzos al cambiar
  // de pantalla, y un lienzo oculto no tiene tamaño (se dibujaría vacío).
  await pagina.click(`.maqueta button[data-p="${p}"]`);
  await new Promise((r) => setTimeout(r, 400));
  await pagina.screenshot({ path: join(destino, `marca-${p}.png`), fullPage: false });
  console.log('  captura: marca-' + p + '.png');
}

await navegador.close();
await servidor.cerrar();
console.log('prototipo-capturas: ' + destino);
