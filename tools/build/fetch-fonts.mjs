// tools/build/fetch-fonts.mjs — trae las tipografías de marca y las deja embebidas.
//
//   uso: node tools/build/fetch-fonts.mjs
//
// La marca (brand/README.md) usa dos fuentes: VT323 (display, la de terminal)
// e IBM Plex Mono (texto). La app no puede depender de internet —es una de sus
// reglas de oro—, así que no vale con enlazar a Google Fonts: los ficheros
// woff2 se descargan una vez y se meten dentro del propio CSS en base64.
//
// Solo se baja el subconjunto "latin" (el que incluye español con las
// tildes y la ñ): los demásUFFERENTES no se usan en la app y multiplicarían
// el peso del fichero.
//
// Lo que escribe: brand/fonts/arben-mono.css, con @font-face y los woff2 en
// base64. Ese CSS se puede enlazar (el prototipo) o incrustar (la app).

import { mkdir, writeFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

/** Las fuentes que se quieren, con el nombre local y el peso. */
const FUENTES = [
  { familia: 'VT323', consulta: 'family=VT323', nombre: 'ArbenDisplay', peso: 400 },
  { familia: 'IBM Plex Mono', consulta: 'family=IBM+Plex+Mono:wght@400', nombre: 'ArbenMono', peso: 400 },
  { familia: 'IBM Plex Mono', consulta: 'family=IBM+Plex+Mono:wght@600', nombre: 'ArbenMono', peso: 600 },
  { familia: 'IBM Plex Mono', consulta: 'family=IBM+Plex+Mono:wght@700', nombre: 'ArbenMono', peso: 700 },
];

/** Solo el subconjunto que incluye el español. */
const LATIN = 'U+0000-00FF';

async function textoDe(url) {
  const r = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!r.ok) throw new Error(`${url} → ${r.status}`);
  return r.text();
}

async function binDe(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url} → ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

let css = `/* brand/fonts/arben-mono.css — tipografías de Arben-Tec embebidas.
   Generado por tools/build/fetch-fonts.mjs. No editar a mano: se regenera.
   VT323 e IBM Plex Mono son open source (SIL Open Font License 1.1). */\n\n`;
let total = 0;

for (const f of FUENTES) {
  const cssGoogle = await textoDe(`https://fonts.googleapis.com/css2?${f.consulta}&display=swap`);
  // Cada bloque @font-face trae sus subconjuntos; se queda el "latin".
  const bloques = cssGoogle.split('@font-face').slice(1);
  const elegido = bloques.find((b) => b.includes(LATIN));
  if (!elegido) {
    console.warn(`  aviso: no se ha encontrado el subconjunto latin de ${f.familia} ${f.peso}`);
    continue;
  }
  const url = (elegido.match(/url\((https:[^)]+\.woff2)\)/) || [])[1];
  if (!url) {
    console.warn(`  aviso: no se ha encontrado el woff2 de ${f.familia} ${f.peso}`);
    continue;
  }
  const bin = await binDe(url);
  total += bin.length;
  console.log(`  ${f.familia} ${f.peso}: ${(bin.length / 1024).toFixed(1)} kB`);
  css += `@font-face {
  font-family: '${f.nombre}';
  font-style: normal;
  font-weight: ${f.peso};
  font-display: swap;
  src: url(data:font/woff2;base64,${bin.toString('base64')}) format('woff2');
}
`;
}

const destino = join(root, 'brand', 'fonts', 'arben-mono.css');
await mkdir(dirname(destino), { recursive: true });
await writeFile(destino, css, 'utf8');
console.log(
  `arben-mono.css: ${(css.length / 1024).toFixed(1)} kB en total (fuentes: ${(total / 1024).toFixed(1)} kB)`
);
