// tools/check/chequea-tipos.mjs — que los tipos documentados y el código cuadren.
//
//   uso: node tools/check/chequea-tipos.mjs
//
// Los tipos de los datos que se guardan y se exportan están documentados con
// JSDoc (Punto, Proyecto). Esta herramienta los lee del código y los compara
// con lo que el código devuelve de verdad: si se añade un campo al punto y
// no se documenta (o al revés), el build para.
//
// Es la versión barata de un comprobador de tipos: no mira el código entero,
// solo las formas de datos que se guardan, se exportan y se comparan entre
// equipos (el proyecto, el punto y el `.cadence`).

import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/**
 * Lee los `@typedef {Object} Nombre` de un fichero y sus `@property`.
 * @param {string} src
 * @returns {Map<string, string[]>} nombre del tipo → campos
 */
export function typedefsDe(src) {
  const tipos = new Map();
  const bloques = src.match(/\/\*\*[\s\S]*?\*\//g) || [];
  for (const b of bloques) {
    const m = b.match(/@typedef\s*\{Object\}\s*([A-Za-z_$][\w$]*)/);
    if (!m) continue;
    const campos = [];
    for (const p of b.matchAll(/@property\s+(?:\{[^}]*\}\s+)?([A-Za-z_$][\w$]*)/g)) campos.push(p[1]);
    if (campos.length) tipos.set(m[1], campos);
  }
  return tipos;
}

/**
 * Compara los campos documentados con los de verdad.
 * @param {string} tipo
 * @param {string[]} documentados
 * @param {object} ejemplo un objeto real con la forma que tiene
 * @returns {string[]} los problemas (vacío si todo cuadra)
 */
export function comparaCampos(tipo, documentados, ejemplo) {
  const problemas = [];
  const reales = Object.keys(ejemplo);
  for (const c of documentados) {
    if (!reales.includes(c)) problemas.push(`el tipo ${tipo} documenta "${c}", pero el objeto no lo tiene`);
  }
  for (const c of reales) {
    if (!documentados.includes(c)) problemas.push(`el objeto tiene "${c}", pero el tipo ${tipo} no lo documenta`);
  }
  return problemas;
}

/**
 * Comprueba los tipos de los datos que se guardan y se exportan.
 * @returns {Promise<string[]>} un texto por cada problema
 */
export async function chequeaTipos() {
  const problemas = [];

  const srcUtils = await readFile(join(root, 'src', 'utils.js'), 'utf8');
  const srcExport = await readFile(join(root, 'src', 'export.js'), 'utf8');
  const tiposUtils = typedefsDe(srcUtils);
  const tiposExport = typedefsDe(srcExport);

  const { normalizePoints } = await import('../../src/utils.js');
  const { buildProject } = await import('../../src/export.js');

  // Punto: lo que devuelve normalizePoints.
  const punto = normalizePoints([{ t: 1, i: 50, note: 'x', c: 90 }])[0];
  if (!tiposUtils.has('Punto')) problemas.push('no está documentado el tipo Punto (en src/utils.js)');
  else problemas.push(...comparaCampos('Punto', tiposUtils.get('Punto'), punto));

  // Proyecto: lo que devuelve buildProject.
  const proyecto = buildProject({ name: 'x', duration: 60, points: [{ t: 0, i: 50 }] });
  if (!tiposExport.has('Proyecto')) problemas.push('no está documentado el tipo Proyecto (en src/export.js)');
  else problemas.push(...comparaCampos('Proyecto', tiposExport.get('Proyecto'), proyecto));

  return problemas;
}

if (process.argv[1] && process.argv[1].endsWith('chequea-tipos.mjs')) {
  const problemas = await chequeaTipos();
  if (problemas.length) {
    for (const p of problemas) console.error('  · ' + p);
    process.exit(1);
  }
  console.log('  los tipos documentados cuadran con el código');
}
