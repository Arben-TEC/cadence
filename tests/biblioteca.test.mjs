// pruebas del borrado en "Mis clases" (src/biblioteca.js)
//
// Aquí se comprueba lo que no se ve en la pantalla: que el .cadence se borra
// del sitio correcto (carpeta de la app en el móvil, carpeta elegida en el PC),
// que su entrada desaparece del índice y que un nombre con barras no puede
// escaparse de la biblioteca.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  borrarDeBiblioteca,
  quitarDelIndice,
  borrarDeCarpeta,
} from '../src/biblioteca.js';

const INDICE = 'biblioteca/indice.json';
const originalCapacitor = globalThis.Capacitor;

function indiceBase64(entradas) {
  return Buffer.from(JSON.stringify({ app: 'cadence', entradas })).toString('base64');
}

function archivosBase64(archivos) {
  return JSON.parse(Buffer.from(archivos.get(INDICE) || '', 'base64').toString('utf8'));
}

function conFilesystem(archivos, borrados = []) {
  const plugin = {
    async writeFile({ path, data }) {
      archivos.set(path, data);
      return { uri: path };
    },
    async readFile({ path }) {
      if (!archivos.has(path)) throw new Error('no existe');
      return { data: archivos.get(path) };
    },
    async deleteFile({ path }) {
      borrados.push(path);
      archivos.delete(path);
    },
  };
  globalThis.Capacitor = { Plugins: { Filesystem: plugin } };
  return plugin;
}

function sinCapacitor() {
  if (originalCapacitor === undefined) delete globalThis.Capacitor;
  else globalThis.Capacitor = originalCapacitor;
}

test('borrarDeBiblioteca quita el .cadence de la carpeta privada del móvil', async () => {
  const archivos = new Map([['biblioteca/mi-clase.cadence', 'Y29uZW5pZG8=']]);
  const borrados = [];
  conFilesystem(archivos, borrados);
  try {
    assert.equal(await borrarDeBiblioteca('mi-clase.cadence'), true);
    assert.deepEqual(borrados, ['biblioteca/mi-clase.cadence']);
    assert.equal(archivos.has('biblioteca/mi-clase.cadence'), false);
  } finally {
    sinCapacitor();
  }
});

test('borrarDeBiblioteca no acepta rutas que salgan de la biblioteca', async () => {
  const archivos = new Map();
  const borrados = [];
  conFilesystem(archivos, borrados);
  try {
    assert.equal(await borrarDeBiblioteca('../otra.cadence'), false);
    assert.equal(await borrarDeBiblioteca(''), false);
    assert.deepEqual(borrados, []);
  } finally {
    sinCapacitor();
  }
});

test('quitarDelIndice conserva las demás clases', async () => {
  const archivos = new Map([
    [INDICE, indiceBase64([
      { id: 'funa', nombre: 'Una' },
      { id: 'fdos', nombre: 'Dos' },
    ])],
  ]);
  conFilesystem(archivos);
  try {
    const quedan = await quitarDelIndice('funa');
    assert.deepEqual(quedan.map((e) => e.id), ['fdos']);
    assert.deepEqual(archivosBase64(archivos).entradas.map((e) => e.id), ['fdos']);
  } finally {
    sinCapacitor();
  }
});

test('borrarDeCarpeta pide permiso de escritura y elimina el archivo', async () => {
  const permisos = [];
  const borrados = [];
  const dir = {
    async queryPermission(o) { permisos.push(['query', o.mode]); return 'prompt'; },
    async requestPermission(o) { permisos.push(['request', o.mode]); return 'granted'; },
    async removeEntry(nombre) { borrados.push(nombre); },
  };

  assert.equal(await borrarDeCarpeta(dir, 'clase-del-pc.cadence'), true);
  assert.deepEqual(permisos, [['query', 'readwrite'], ['request', 'readwrite']]);
  assert.deepEqual(borrados, ['clase-del-pc.cadence']);
});

test('borrarDeCarpeta no borra nada si no dan permiso de escritura', async () => {
  const borrados = [];
  const dir = {
    async queryPermission() { return 'prompt'; },
    async requestPermission() { return 'denied'; },
    async removeEntry(nombre) { borrados.push(nombre); },
  };

  assert.equal(await borrarDeCarpeta(dir, 'clase-del-pc.cadence'), false);
  assert.deepEqual(borrados, []);
});
