// tools/build/inline-fonts.mjs — incrusta las tipografías de marca en un HTML.
//
//   uso: node tools/build/inline-fonts.mjs <fichero.html>
//
// El prototipo de la marca (brand/prototipo-marca.html) tiene marcadores
// PLACEHOLDER_VT323, PLACEHOLDER_MONO400, ... donde va cada @font-face. Este
// script los sustituye por el woff2 en base64 de brand/fonts/arben-mono.css,
// para que el fichero sea un HTML solo y se pueda abrir sin internet.
//
// En la app (src/index.template.html) lo mismo se hace incrustando el CSS de
// las fuentes en el <style> del template, que es lo que hace
// tools/build/build-single.mjs.

import { readFile, writeFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const destino = process.argv[2] || join(root, 'brand', 'prototipo-marca.html');

const css = await readFile(join(root, 'brand', 'fonts', 'arben-mono.css'), 'utf8');

/** base64 de cada (familia, peso). */
const base64 = new Map();
for (const bloque of css.split('@font-face').slice(1)) {
  const fam = (bloque.match(/font-family:\s*'([^']+)'/) || [])[1];
  const peso = (bloque.match(/font-weight:\s*(\d+)/) || [])[1];
  const b64 = (bloque.match(/base64,([A-Za-z0-9+/=]+)\)/) || [])[1];
  if (fam && peso && b64) base64.set(`${fam}|${peso}`, b64);
}

const MAPA = {
  PLACEHOLDER_VT323: 'ArbenDisplay|400',
  PLACEHOLDER_MONO400: 'ArbenMono|400',
  PLACEHOLDER_MONO600: 'ArbenMono|600',
  PLACEHOLDER_MONO700: 'ArbenMono|700',
};

let html = await readFile(destino, 'utf8');
let faltan = [];
for (const [marcador, clave] of Object.entries(MAPA)) {
  const b64 = base64.get(clave);
  if (!b64) {
    faltan.push(clave);
    continue;
  }
  html = html.split(marcador).join(b64);
}
if (faltan.length) {
  console.error('inline-fonts: faltan las fuentes: ' + faltan.join(', '));
  process.exit(1);
}
await writeFile(destino, html, 'utf8');
console.log(`inline-fonts: ${destino} (${(html.length / 1024).toFixed(0)} kB, sin marcadores)`);
