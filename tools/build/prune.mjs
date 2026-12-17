// tools/build/prune.mjs — quita de dist/win-unpacked lo que Electron empaqueta pero
// Cadence no usa, antes de que electron-builder arme el instalador.
//
//   uso: node tools/build/prune.mjs [--agresivo]
//
// Se ejecuta como hook `afterPack` de electron-builder (ver electron-builder.yml)
// y también a mano. Importa el orden: afterPack va DESPUÉS de copiar la app a
// win-unpacked y ANTES de que NSIS empaquete el instalador. Ejecutado suelto
// después de `electron-builder --win`, es tarde: el .exe ya está hecho y solo
//ciallyse aprovecharía el portable. Por eso está en `dist` como hook y no como un
// paso suelto del script.
//
// Por qué hace falta: electron-builder copia el runtime de Electron entero
// (Chromium + Node) sin mirar qué usa la app. En este caso son ficheros que no se
// ejecutan nunca en el PC de un cliente. No es una suposición: son ficheros cuya
// función se puede señalar uno a uno.

import { readdir, rm, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const dir = join(root, 'dist', 'win-unpacked');

/**
 * Lo que se quita siempre: ficheros cuya función se puede señalar y que nada
 * de Cadence toca. Chromium trae su propio lector de PDF por si acaso (y Cadence
 * no abre PDFs), y `dotnet` figura como dependencia transitiva del árbol de
 * electron-builder, así que se cuela una carpeta Microsoft.NET que no es de
 * nuestra app. Cada entrada dice QUÉ es y POR QUÉ se puede quitar.
 */
const BASURA_SEGURA = [
  { archivo: 'chrome_100_percent.pak', motivo: 'recursos de un visor PDF que no se usa' },
  { archivo: 'chrome_200_percent.pak', motivo: 'recursos de un visor PDF que no se usa' },
  { carpeta: 'Microsoft.NET', motivo: 'restos de .NET, dependencia ajena a la app' },
];

/**
 * Lo que se puede quitar pero NO se quita por defecto.
 *
 * Son 31 MB (el 10 % del paquete), pero los carga Chromium por su cuenta y no
 * solo cuando hacen falta: son la red de seguridad de la GPU. En un equipo sin
 * aceleración por hardware (portátil antiguo, máquina virtual, controlador en
 * modo "pantalla básica") quitarlos cambia el renderizado a software o deja la
 * ventana en negro. Cadence es una hoja de cálculo con un canvas, así que casi
 * nunca se nota; pero un cliente queInstalled esto y luego reporta una ventana
 * vacía vale más que 31 MB.
 *
 * Para quitarlos explícitamente: node tools/build/prune.mjs --agresivo
 */
const OPCIONAL = [
  { archivo: 'vk_swiftshader.dll', motivo: 'rasterizador Vulkan por software (respaldo sin GPU)' },
  { archivo: 'vk_swiftshader_icd.json', motivo: 'lo carga vk_swiftshader.dll' },
  { archivo: 'dxcompiler.dll', motivo: 'compilador HLSL del ANGLE (respaldo sin GPU)' },
  { archivo: 'dxil.dll', motivo: 'librería de DXIL, pareja de dxcompiler.dll' },
];

/** Tamaño en bytes de un archivo o carpeta (recursivo). */
async function tamano(destino) {
  const s = await stat(destino);
  if (s.isFile()) return s.size;
  let total = 0;
  for (const e of await readdir(destino, { withFileTypes: true })) {
    total += await tamano(join(destino, e.name));
  }
  return total;
}

const MB = (b) => (b / (1 << 20)).toFixed(1);

/**
 * Poda una carpeta win-unpacked.
 *
 * @param {string} dir carpeta ya empaquetada por electron-builder
 * @param {{agresivo?: boolean}} opciones con --agresivo quita también los respaldos de GPU
 * @returns {Promise<{antes: number, despues: number, quitado: number}>} bytes
 */
export async function prune(dir, { agresivo = false } = {}) {
  const antes = await tamano(dir);
  let quitado = 0;

  /** Borra una entrada de la lista si existe, y dice cuánto ha liberado. */
  async function quitar(b, etiqueta) {
    const destino = b.archivo ? join(dir, b.archivo) : join(dir, b.carpeta);
    if (!existsSync(destino)) return;
    const bytes = await tamano(destino);
    await rm(destino, { recursive: true, force: true });
    quitado += bytes;
    console.log(
      `  - ${etiqueta.padEnd(30)} ${MB(bytes).padStart(6)} MB  ${b.motivo}`
    );
  }

  for (const b of BASURA_SEGURA) await quitar(b, b.archivo || b.carpeta + '/');

  // Los .pak de idioma que no sean español/inglés. electronLanguages ya los
  // quita, pero esto cubre el caso de que se construya con una config anterior:
  // mejor un programa que sabe lo que borra que confiar en una bandera.
  let bytesLocales = 0;
  const locales = join(dir, 'locales');
  if (existsSync(locales)) {
    for (const f of await readdir(locales)) {
      if (f === 'es.pak' || f === 'en-US.pak') continue;
      const destino = join(locales, f);
      const bytes = await tamano(destino);
      await rm(destino, { force: true });
      bytesLocales += bytes;
    }
    if (bytesLocales) {
      quitado += bytesLocales;
      console.log(
        `  - ${'locales/ (menos es, en-US)'.padEnd(30)} ${MB(bytesLocales).padStart(6)} MB  idiomas que la app no usa`
      );
    }
  }

  if (agresivo) {
    console.log('\n  --agresivo: se quitan también los respaldos de GPU.');
    for (const b of OPCIONAL) await quitar(b, b.archivo);
  } else {
    let pendiente = 0;
    for (const b of OPCIONAL) {
      const destino = join(dir, b.archivo);
      if (existsSync(destino)) pendiente += await tamano(destino);
    }
    if (pendiente) {
      console.log(
        `\n  Se quedan ${MB(pendiente)} MB de respaldos de GPU (vk_swiftshader, dxcompiler).` +
          `\n  Se quitan con: node tools/build/prune.mjs --agresivo`
      );
    }
  }

  const despues = await tamano(dir);
  console.log(
    `\nprune: ${MB(antes)} MB → ${MB(despues)} MB (ahorro ${MB(quitado)} MB, ` +
      `${((quitado / antes) * 100).toFixed(1)} %)`
  );
  return { antes, despues, quitado };
}

// Hook de electron-builder (afterPack). Recibe el contexto con appOutDir, que es
// la carpeta win-unpacked recién creada. Si no se puede podar, el build para: es
// preferible un error a publicar un instalador que lleva lo que se iba a quitar y
// que nadie ha comprobado que siga funcionando.
export async function afterPack(context) {
  const dir = context?.appOutDir;
  if (!dir || !existsSync(join(dir, 'Cadence.exe'))) return;
  console.log(`\nprune (afterPack): ${dir}`);
  try {
    await prune(dir);
  } catch (e) {
    throw new Error(`prune: no se pudo limpiar ${dir}: ${e.message || e}`);
  }
}

// Uso directo: node tools/build/prune.mjs [--agresivo]
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  if (!existsSync(join(dir, 'Cadence.exe'))) {
    console.error('prune: falta dist/win-unpacked. Ejecuta antes: npx electron-builder --win');
    process.exit(1);
  }
  await prune(dir, { agresivo: process.argv.includes('--agresivo') });
}

// NO se borra LICENSES.chromium.html pese a sus 19,5 MB. Chromium va bajo
// licencias BSD/MIT que obligan a acompañar el binario del aviso de copyright.
// Adelgazar el .exe quitando el aviso legal es ganar 19 MB y perder el derecho a
// distribuir el programa; no es una decisión de tamaño, es una decisión legal.
// Si algún día hay que adelgazar, el camino es un LICENSES.txt corto que cite
// las licencias completas, no borrar el fichero.