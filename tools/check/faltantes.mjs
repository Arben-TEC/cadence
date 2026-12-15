// tools/check/faltantes.mjs — qué nombres usa un módulo sin tenerlos de serie.
//
//   uso: node tools/check/faltantes.mjs src/estado.js [src/otro.js ...]
//
// Lista los identificadores que un módulo usa y no declara: son los que
// tendría que importar de otro módulo (o los que son un error). Es una
// herramienta de trabajo para repartir main.js en varios ficheros sin dejar
// referencias colgando: en el bundle no se notan (todo comparte ámbito) pero
// en la página de desarrollo sí.

import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const ficheros = process.argv.slice(2);

// Nombres que existen en el navegador y no hay que importar.
const GLOBALES = new Set([
  'window', 'document', 'console', 'Math', 'JSON', 'Object', 'Array', 'String', 'Number', 'Boolean',
  'Date', 'RegExp', 'Error', 'TypeError', 'RangeError', 'Map', 'Set', 'WeakMap', 'WeakSet', 'Promise',
  'Symbol', 'BigInt', 'Function', 'Infinity', 'NaN', 'undefined', 'null', 'true', 'false',
  'parseInt', 'parseFloat', 'isNaN', 'isFinite', 'encodeURIComponent', 'decodeURIComponent',
  'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'requestAnimationFrame',
  'cancelAnimationFrame', 'requestIdleCallback', 'queueMicrotask', 'fetch', 'structuredClone',
  'performance', 'navigator', 'location', 'history', 'localStorage', 'sessionStorage', 'indexedDB',
  'File', 'FileReader', 'Blob', 'URL', 'URLSearchParams', 'TextEncoder', 'TextDecoder', 'AbortController',
  'Event', 'CustomEvent', 'KeyboardEvent', 'MouseEvent', 'PointerEvent', 'MessageChannel', 'MessagePort',
  'Image', 'ImageData', 'ImageBitmap', 'createImageBitmap', 'OffscreenCanvas',
  'Audio', 'AudioContext', 'OfflineAudioContext', 'AudioWorklet', 'AudioDecoder',
  'VideoEncoder', 'VideoDecoder', 'VideoFrame', 'VideoTrack', 'Worker', 'WebSocket',
  'Headers', 'Request', 'Response', 'FormData', 'DOMParser', 'XMLSerializer', 'crypto', 'alert',
  'confirm', 'prompt', 'Intl', 'Reflect', 'Proxy', 'WeakRef', 'FinalizationRegistry', 'Atomics',
  'SharedArrayBuffer', 'ArrayBuffer', 'DataView', 'Int8Array', 'Uint8Array', 'Float32Array', 'Float64Array',
  'atob', 'btoa', 'globalThis', 'IntersectionObserver', 'MutationObserver', 'ResizeObserver',
  'PerformanceObserver', 'BigInt64Array', 'Uint8ClampedArray', 'TextDecoderStream',
]);

const PALABRAS = new Set([
  'if', 'for', 'while', 'switch', 'catch', 'return', 'typeof', 'instanceof', 'new', 'delete', 'void',
  'do', 'else', 'try', 'finally', 'throw', 'yield', 'await', 'async', 'of', 'in', 'this', 'super',
  'class', 'extends', 'import', 'export', 'default', 'from', 'as', 'const', 'let', 'var', 'function',
  'break', 'continue', 'case', 'switch', 'with', 'debugger', 'static', 'get', 'set',
]);

/** Nombres declarados en el módulo (a cualquier nivel: una variable de una
 *  función también cuenta). */
function declarados(src) {
  const out = new Set();
  // Lista de declaradores: const a = 1, b = 2, c = 3 (coge todos, no solo el
  // primero: en el bundle, los que faltan dan un ReferenceError).
  for (const m of src.matchAll(/(?:^|[;{}\n])\s*(?:const|let|var)\s+([^;\n]+)/gm)) {
    for (const part of m[1].split(',')) {
      const t = part.trim();
      if (t.startsWith('{') || t.startsWith('[')) continue; // desestructuring
      const id = t.split('=')[0].trim().match(/^([A-Za-z_$][\w$]*)/);
      if (id) out.add(id[1]);
    }
  }
  for (const m of src.matchAll(/\b(?:async\s+)?(?:function\*?|class)\s+([A-Za-z_$][\w$]*)/g)) out.add(m[1]);
  // Desestructuring: const { a, b } = ...  /  const [a, b] = ...
  for (const m of src.matchAll(/(?:const|let|var)\s*\{([^}]*)\}\s*(?:=\s*|of\s+)/g)) {
    for (const part of m[1].split(',')) {
      const id = part.trim().split(':').pop().trim().match(/^([A-Za-z_$][\w$]*)/);
      if (id) out.add(id[1]);
    }
  }
  for (const m of src.matchAll(/(?:const|let|var)\s*\[([^\]]*)\]\s*(?:=\s*|of\s+)/g)) {
    for (const part of m[1].split(',')) {
      const id = part.trim().match(/^([A-Za-z_$][\w$]*)/);
      if (id) out.add(id[1]);
    }
  }
  // Parámetros de función: function f(a, b) / (a, b) =>
  for (const m of src.matchAll(/\bfunction\s*\*?\s*[A-Za-z_$][\w$]*\s*\(([^)]*)\)/g)) {
    for (const part of m[1].split(',')) {
      const id = part.trim().replace(/=.*$/, '').trim().match(/^([A-Za-z_$][\w$]*)/);
      if (id) out.add(id[1]);
    }
  }
  for (const m of src.matchAll(/\(([^()]*)\)\s*=>/g)) {
    for (const part of m[1].split(',')) {
      const t = part.trim().replace(/=.*$/, '').trim();
      // Parámetro desestructurado: ({ a, b }) => ...
      const des = t.match(/^\{([^}]*)\}$/);
      if (des) {
        for (const p of des[1].split(',')) {
          const id = p.trim().split(':').pop().trim().match(/^([A-Za-z_$][\w$]*)/);
          if (id) out.add(id[1]);
        }
        continue;
      }
      const id = t.match(/^([A-Za-z_$][\w$]*)/);
      if (id) out.add(id[1]);
    }
  }
  // Capturas de catch
  for (const m of src.matchAll(/catch\s*\(\s*([A-Za-z_$][\w$]*)/g)) out.add(m[1]);
  return out;
}

/** Nombres importados por el módulo. */
function importados(src) {
  const out = new Set();
  for (const m of src.matchAll(/import\s+([^;]*?)\s*from\s*['"][^'"]+['"]/gs)) {
    const braced = m[1].match(/\{([^}]*)\}/);
    if (braced) {
      for (const part of braced[1].split(',')) {
        const id = part.trim().match(/^(?:([A-Za-z_$][\w$]*)\s+as\s+)?([A-Za-z_$][\w$]*)/);
        if (id) out.add(id[2]);
      }
    }
    const simple = m[1].trim().match(/^([A-Za-z_$][\w$]*)/);
    if (simple && !m[1].includes('{')) out.add(simple[1]);
  }
  return out;
}

/** Identificadores que se usan en el código (aproximación: palabras clave y
 *  miembros de objeto fuera). */
function usados(src) {
  // Se quitan los comentarios y las cadenas para no contar lo que está
  // dentro de un texto.
  const limpio = src
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n]*/g, ' ')
    .replace(/`(?:\\.|[^`\\])*`/g, '``')
    .replace(/'(?:\\.|[^'\\])*'/g, "''")
    .replace(/"(?:\\.|[^"\\])*"/g, '""');
  // Los miembros de un objeto (algo.metodo) no son nombres libres: se quitan.
  const sinMiembros = limpio.replace(/\.\s*([A-Za-z_$][\w$]*)/g, '.');
  // Los métodos de una clase tampoco: `dibujar() {` no usa "dibujar".
  const sinMetodos = sinMiembros.replace(
    /^[ \t]*(?:static\s+)?(?:async\s+)?(?:get\s+|set\s+)?([A-Za-z_$][\w$]*)\s*\(/gm,
    '  ('
  );
  // Las claves de un objeto literal ({ clave: valor }) tampoco.
  const sinClaves = sinMetodos.replace(/(^|[{,\n(])\s*([A-Za-z_$][\w$]*)\s*:/g, '$1:');
  const out = new Set();
  for (const m of sinClaves.matchAll(/[A-Za-z_$][\w$]*/g)) out.add(m[0]);
  return out;
}

/**
 * Los nombres que un módulo usa y no tiene: los que debería importar de
 * otro módulo.
 * @param {string} src
 * @returns {string[]}
 */
export function faltantesDe(src) {
  const decl = declarados(src);
  const imp = importados(src);
  const uso = usados(src);
  const faltan = [];
  for (const n of uso) {
    if (decl.has(n) || imp.has(n) || GLOBALES.has(n) || PALABRAS.has(n)) continue;
    // Solo cuenta los que parecen nombres de valor (no propiedades tras un
    // punto ni claves de objeto).
    faltan.push(n);
  }
  return faltan.sort();
}

// Cuando se ejecuta desde la línea de órdenes, se listan los módulos.
if (process.argv[1] && process.argv[1].endsWith('faltantes.mjs')) {
  if (!ficheros.length) {
    console.error('uso: node tools/check/faltantes.mjs <fichero.js> [...]');
    process.exit(1);
  }
  for (const f of ficheros) {
    const src = await readFile(join(root, f), 'utf8');
    console.log(`\n=== ${f} ===`);
    console.log(faltantesDe(src).join(' '));
  }
}

