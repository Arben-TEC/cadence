// tools/smoke.mjs — smoke test en navegador real (requiere puppeteer instalado).
//   npm install && node tools/dev/setup-browser.mjs && node tools/smoke.mjs
//
// El smoke está partido en secciones (tools/smoke/*.mjs), cada una con su
// propia página de Chrome. Por defecto se lanzan todas en paralelo (tardan
// menos de dos minutos en vez de cuatro) y se puede pedir una sola:
//
//   node tools/smoke.mjs                # todas, en paralelo
//   node tools/smoke.mjs --solo editor  # una sola
//   node tools/smoke.mjs --secuencial   # una detrás de otra
//   node tools/smoke.mjs --dev          # contra src/dev.html (módulos sueltos)
//
// Cada sección es independiente: monta su propia página y deja la app con una
// clase de ejemplo, así que se puede probar solo la parte que se ha tocado.

import { creaContexto, cierra, preparaClase, preparaClaseConAudio } from './smoke/compartido.mjs';

const DEV = process.argv.includes('--dev');
const SECUENCIAL = process.argv.includes('--secuencial');
const iSolo = process.argv.indexOf('--solo');
const SOLO = iSolo >= 0 ? process.argv[iSolo + 1] : null;

const SECCIONES = ['editor', 'botones', 'clase', 'exportar', 'entrega', 'auto'];
const elegidas = SOLO ? SECCIONES.filter((s) => s === SOLO) : SECCIONES;
if (!elegidas.length) {
  console.error(`Sección desconocida: ${SOLO}. Hay: ${SECCIONES.join(', ')}`);
  process.exit(1);
}

const resultados = [];
const fallos = [];

/**
 * Corre una sección: monta su página, la deja como toca y hace sus
 * comprobaciones.
 * @param {string} nombre
 */
async function correSeccion(nombre) {
  const seccion = await import('./smoke/' + nombre + '.mjs');
  const ctx = await creaContexto({ nombre, dev: DEV, resultados });
  try {
    if (nombre === 'exportar' || nombre === 'entrega' || nombre === 'botones' || nombre === 'auto') {
      await preparaClaseConAudio(ctx);
    } else if (nombre !== 'editor') await preparaClase(ctx);
    await seccion.corre(ctx);
  } catch (err) {
    console.error(`  ERROR en la sección "${nombre}": ${err.message}`);
    fallos.push(`${nombre}: ${err.message}`);
  }
  await cierra(ctx);
}

if (SECUENCIAL) {
  for (const nombre of elegidas) await correSeccion(nombre);
} else {
  // En paralelo: cada sección con su navegador. Tardan lo que la más lenta,
  // no la suma.
  await Promise.all(elegidas.map((n) => correSeccion(n)));
}

const bad = resultados.filter((r) => !r.ok);
console.log(`\n${resultados.length - bad.length}/${resultados.length} comprobaciones OK`);
if (bad.length) {
  console.log('\nFallan:');
  for (const r of bad) console.log(`  · [${r.seccion}] ${r.name}`);
}
if (fallos.length) {
  console.log('\nSecciones que se quedaron a medias:');
  for (const f of fallos) console.log('  · ' + f);
}
process.exit(bad.length || fallos.length ? 1 : 0);
