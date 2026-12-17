// tools/build/make-icons.mjs — genera los iconos que necesita el instalador de Windows.
//
//   uso: node tools/build/make-icons.mjs
//
// Windows exige un .ico con varias resoluciones dentro, y electron-builder lo
// construye a partir de un PNG de 512×512. El isotipo de marca es un SVG
// (`brand/icon.svg`), así que hay que rasterizarlo.
//
// Se usa el Chromium que ya está en node_modules (puppeteer) para dibujar el SVG
// sobre el fondo oscuro de la app. Es la única dependencia ya presente en el
// proyecto: así no hace falta ImageMagick ni sharp, que no están instalados.

import { readFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

if (!existsSync(join(root, 'node_modules', 'puppeteer'))) {
  console.error('make-icons: falta puppeteer. Instálalo con: npm i --no-save puppeteer');
  process.exit(1);
}

// El Chrome de puppeteer vive en .tooling/puppeteer (ver setup-browser.mjs).
process.env.PUPPETEER_CACHE_DIR ||= join(root, '.tooling', 'puppeteer');
const { default: puppeteer } = await import('puppeteer');
const svg = await readFile(join(root, 'brand', 'icon.svg'), 'utf8');

/**
 * Monta el icono: fondo de la app y el isotipo centrado, algo reducido para que
 * a 16 px (lista de programas) no se lea como una mancha.
 * @param {number} px lado del lienzo
 */
const pageFor = (px) => `<!doctype html><meta charset="utf-8">
<style>
  html,body{margin:0;padding:0;background:#0a0e14}
  .box{width:${px}px;height:${px}px;display:grid;place-items:center;
       background:radial-gradient(circle at 50% 38%,#13202a 0%,#0a0e14 72%)}
  svg{width:${Math.round(px * 0.78)}px;height:${Math.round(px * 0.78)}px}
</style>
<div class="box">${svg}</div>`;

const browser = await puppeteer.launch({
  headless: true,
  args: ['--no-sandbox', '--force-device-scale-factor=1', '--hide-scrollbars'],
});

try {
  await mkdir(join(root, 'build'), { recursive: true });
  await mkdir(join(root, 'electron'), { recursive: true });

  for (const [destino, px] of [
    [join(root, 'build', 'icon.png'), 512], // fuente del .ico del instalador
    [join(root, 'electron', 'icon.png'), 256], // icono de la ventana
  ]) {
    const page = await browser.newPage();
    await page.setViewport({ width: px, height: px, deviceScaleFactor: 1 });
    await page.setContent(pageFor(px), { waitUntil: 'load' });
    await page.screenshot({ path: destino });
    console.log(`${destino.replace(root + '\\', '')} generado (${px}×${px})`);
  }
} finally {
  await browser.close();
}