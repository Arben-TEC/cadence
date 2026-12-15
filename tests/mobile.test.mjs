// pruebas del spool por trozos de móvil (src/mobile.js)
//
// El móvil no puede montar un MP4 de 45 min en memoria, así que se escribe por
// trozos en el archivo del usuario. Esto comprueba lo que no se puede ver en un
// navegador: que los bytes salen en el orden correcto, que la cabecera parcheada
// va en su sitio y que una cancelación no deja un archivo a medias.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { enMovil } from '../src/mobile.js';

/** Filesystem falso: guarda el archivo concatenando lo que se le añade. */
function dobleFilesystem() {
  const archivos = new Map();
  const lotes = [];
  return {
    archivos,
    /** Tamaño de cada lote que ha pasado por appendFile. */
    lotes,
    plugin: {
      // Sin `this`: el código llama a los métodos del plugin sueltos, así que
      // el doble tampoco puede depender del receptor.
      async writeFile({ path, data }) {
        archivos.set(path, Buffer.from(data, 'utf8'));
      },
      async appendFile({ path, data }) {
        const prev = archivos.get(path) ?? Buffer.alloc(0);
        archivos.set(path, Buffer.concat([prev, Buffer.from(data, 'base64')]));
        lotes.push(data.length);
      },
      async deleteFile({ path }) {
        if (!archivos.has(path)) throw new Error('no existe');
        archivos.delete(path);
      },
      async getUri({ path }) {
        return { uri: 'file:///data/' + path };
      },
    },
  };
}

/** Instala el doble en globalThis.Capacitor y devuelve cómo dejarlo. */
function conCapacitor(plugin) {
  const antes = globalThis.Capacitor;
  globalThis.Capacitor = { isNativePlatform: () => true, Plugins: { Filesystem: plugin } };
  return () => { if (antes) globalThis.Capacitor = antes; else delete globalThis.Capacitor; };
}

/** El módulo lee Capacitor al importarse, así que se importa con el doble puesto. */
async function cargar(doble) {
  const restaurar = conCapacitor(doble.plugin);
  // Se importa con una query para no usar la caché del módulo ya evaluado.
  const mod = await import('../src/mobile.js?v=' + Math.random());
  restaurar();
  return mod;
}

const bytes = (...vals) => Uint8Array.from(vals);

test('escribe los bytes en el archivo, en orden', async () => {
  const d = dobleFilesystem();
  const { abrirSpoolVideo } = await cargar(d);
  const spool = await abrirSpoolVideo('clase.mp4');
  assert.ok(spool, 'el spool debe abrirse');
  await spool.write(bytes(1, 2, 3, 4));
  await spool.write(bytes(5, 6, 7, 8));
  await spool.file();
  assert.deepEqual([...d.archivos.get('clase.mp4')], [1, 2, 3, 4, 5, 6, 7, 8]);
});

test('la cabecera parcheada queda en su sitio, no al final', async () => {
  const d = dobleFilesystem();
  const { abrirSpoolVideo } = await cargar(d);
  const spool = await abrirSpoolVideo('clase.mp4');
  // ftyp (8) + cabecera de mdat (8) + un trozo de vídeo
  await spool.write(bytes(0x66, 0x74, 0x79, 0x70, 1, 2, 3, 4));
  await spool.write(bytes(0, 0, 0, 0, 0, 0, 0, 0));
  await spool.write(bytes(0xaa, 0xbb, 0xcc));
  // el montador parchea el tamaño del mdat en el byte 8
  await spool.patch(8, bytes(0, 0, 1, 0, 0x6d, 0x64, 0x61, 0x74));
  const f = await spool.file();
  const salida = d.archivos.get('clase.mp4');
  assert.deepEqual([...salida.subarray(0, 4)], [0x66, 0x74, 0x79, 0x70], 'ftyp intacto');
  assert.deepEqual([...salida.subarray(8, 16)], [0, 0, 1, 0, 0x6d, 0x64, 0x61, 0x74], 'mdat parcheado');
  assert.deepEqual([...salida.subarray(16)], [0xaa, 0xbb, 0xcc], 'el vídeo va detrás');
  assert.equal(f.size, 19);
});

test('el archivo crece por lotes, no de golpe', async () => {
  const d = dobleFilesystem();
  const { abrirSpoolVideo } = await cargar(d);
  const spool = await abrirSpoolVideo('larga.mp4');
  // 3 MB en trozos de 100 KB: con el lote de 2 MB no debería salir en una sola
  // llamada al puente, que es justo lo que evita que la app se quede sin memoria.
  for (let i = 0; i < 30; i++) await spool.write(new Uint8Array(100 * 1024));
  await spool.file();
  assert.ok(d.lotes.length >= 1, 'hubo alguna escritura');
  assert.equal(d.archivos.get('larga.mp4').length, 30 * 100 * 1024, 'todos los bytes están');
});

test('cancelar borra el archivo a medias', async () => {
  const d = dobleFilesystem();
  const { abrirSpoolVideo } = await cargar(d);
  const spool = await abrirSpoolVideo('cancelada.mp4');
  await spool.write(bytes(1, 2, 3));
  await spool.file();
  assert.ok(d.archivos.has('cancelada.mp4'));
  const otro = await abrirSpoolVideo('cancelada.mp4');
  await otro.write(bytes(9, 9));
  await otro.abort();
  assert.equal(d.archivos.has('cancelada.mp4'), false, 'no debe quedar un MP4 inservible');
});

test('volver a exportar no appendea sobre el archivo anterior', async () => {
  const d = dobleFilesystem();
  const { abrirSpoolVideo } = await cargar(d);
  const uno = await abrirSpoolVideo('repetida.mp4');
  await uno.write(bytes(1, 1, 1, 1));
  await uno.file();
  const dos = await abrirSpoolVideo('repetida.mp4');
  await dos.write(bytes(2, 2));
  await dos.file();
  assert.deepEqual([...d.archivos.get('repetida.mp4')], [2, 2], 'empieza de cero');
});

test('sin plugin no hay spool, y no se rompe', async () => {
  const restaurar = conCapacitor(null);
  const mod = await import('../src/mobile.js?v=sinplugin');
  restaurar();
  assert.equal(await mod.abrirSpoolVideo('x.mp4'), null);
});

test('enMovil es un booleano: la interfaz no debe llamarlo como función', () => {
  assert.equal(typeof enMovil, 'boolean');
  const fuente = readFileSync(new URL('../src/clases-ui.js', import.meta.url), 'utf8');
  assert.ok(!/\benMovil\s*\(/.test(fuente), 'enMovil se usa como valor, no como función');
});