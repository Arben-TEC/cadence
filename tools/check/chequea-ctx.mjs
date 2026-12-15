// tools/check/chequea-ctx.mjs — comprueba que el `ctx` de cada módulo no repite
// nombres que el módulo declara él mismo.
//
//   uso: node tools/check/chequea-ctx.mjs
//
// Un módulo recibe en `ctx` lo que necesita del resto de la app. Si el mismo
// nombre está en el `ctx` y además lo declara el módulo, al concatenar todo
// en un único ámbito (el bundle) JavaScript dice "Identifier has already been
// declared" y la app no arranca. En la página de desarrollo, que carga los
// módulos sueltos, pasa lo mismo.

import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/**
 * Busca los nombres que un módulo repite: los que pide en `ctx` y además
 * declara él mismo.
 * @param {string} src el código del módulo
 * @returns {string[]} los nombres repetidos
 */
export function repetidosEnCtx(src) {
  const m = src.match(/const\s*\{([^}]*)\}\s*=\s*ctx;/);
  if (!m) return [];
  const ctx = m[1].split(',').map((x) => x.trim().split(':').pop().trim()).filter(Boolean);
  const cuerpo = src.slice(src.indexOf('} = ctx;'));
  return ctx.filter((n) =>
    new RegExp('(^|[^.\\w$])(function\\s+\\*?\\s*' + n + '\\b|(const|let|var)\\s+' + n + '\\b)', 'm').test(cuerpo)
  );
}

/**
 * Comprueba los módulos dados.
 * @param {string[]} ficheros nombres dentro de src/
 * @returns {Promise<string[]>} un texto por cada problema
 */
export async function chequeaCtx(ficheros) {
  const problemas = [];
  for (const f of ficheros) {
    const src = await readFile(join(root, 'src', f), 'utf8');
    const dups = repetidosEnCtx(src);
    if (dups.length) problemas.push(`${f}: repite en el ctx ${dups.join(', ')}`);
  }
  return problemas;
}

// Cuando se ejecuta desde la línea de órdenes, se listan los problemas.
if (process.argv[1] && process.argv[1].endsWith('chequea-ctx.mjs')) {
  const ficheros = process.argv.slice(2);
  if (!ficheros.length) {
    console.error('uso: node tools/check/chequea-ctx.mjs <fichero.js> [...]');
    process.exit(1);
  }
  const problemas = await chequeaCtx(ficheros);
  if (problemas.length) {
    for (const p of problemas) console.error('  · ' + p);
    process.exit(1);
  }
  console.log(`  ${ficheros.length} módulo(s): sin repeticiones en el ctx`);
}
