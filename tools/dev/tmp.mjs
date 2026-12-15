// tools/dev/tmp.mjs — las carpetas temporales de las pruebas, dentro del proyecto.
//
// El sistema tiene su carpeta temporal (C:\Users\...\AppData\Local\Temp), que
// está en otro disco y desaparece de vez en cuando. Este proyecto no deja
// nada fuera de su carpeta: los temporales de las pruebas van a
// <proyecto>/.tmp-work/, que ya queda fuera del repositorio porque
// .gitignore excluye `.tmp-*`.
//
// Uso:
//
//   const { dirTrabajo, dirTemporal } = await import('./tmp.mjs');
//   const perfil = await dirTemporal('cadence-verify');   // carpeta nueva
//   const descargas = await dirTrabajo('descargas');       // carpeta fija

import { mkdtemp, mkdir } from 'node:fs/promises';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const base = join(root, '.tmp-work');

/** Carpeta temporal fija dentro del proyecto. Se crea si no existe. */
export async function dirTrabajo(nombre = 'trabajo') {
  const dir = join(base, nombre);
  await mkdir(dir, { recursive: true });
  return dir;
}

/** Carpeta temporal fija, versión síncrona. */
export function dirTrabajoSync(nombre = 'trabajo') {
  const dir = join(base, nombre);
  mkdirSync(dir, { recursive: true });
  return dir;
}

/** Carpeta temporal nueva y única dentro del proyecto (como mkdtemp). */
export async function dirTemporal(nombre = 'cadence') {
  await mkdir(base, { recursive: true });
  return mkdtemp(join(base, nombre + '-'));
}

/** Carpeta temporal nueva y única, versión síncrona. */
export function dirTemporalSync(nombre = 'cadence') {
  mkdirSync(base, { recursive: true });
  return mkdtempSync(join(base, nombre + '-'));
}

export { base as dirBase };

/**
 * La caché del Chrome de puppeteer.
 *
 * Puppeteer guarda el navegador que descarga en la caché del usuario, que
 * está en otro disco. Aquí se guarda en .tooling/puppeteer, dentro del
 * proyecto. La variable de entorno tiene que estar puesta ANTES de importar
 * puppeteer (que la lee al arrancar), así que en las herramientas que lo usan
 * la importación es dinámica.
 */
export const cacheNavegador = join(root, '.tooling', 'puppeteer');

