import test from 'node:test';
import assert from 'node:assert/strict';
import { crc32, escribirZip, abrirZip, extraerEntrada, esZip, nombresZip } from '../src/zip.js';

const proyecto = (extra = {}) =>
  JSON.stringify({ app: 'cadence', name: 'Clase de prueba', points: [{ t: 0, i: 40 }], ...extra });

/** Escribe, lee y devuelve las entradas del ZIP para comparar. */
async function idaYVuelta(entradas) {
  const zip = await escribirZip(entradas);
  const abierto = await abrirZip(zip);
  const salida = {};
  for (const e of abierto.entradas) salida[e.nombre] = await extraerEntrada(abierto, e.nombre);
  return { zip, abierto, salida };
}

test('crc32 da los valores conocidos', () => {
  // Los tres valores de referencia del estándar CRC-32 (IEEE 802.3).
  assert.equal(crc32(new TextEncoder().encode('')), 0x00000000);
  assert.equal(crc32(new TextEncoder().encode('a')), 0xe8b7be43);
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  assert.equal(crc32(new TextEncoder().encode('The quick brown fox jumps over the lazy dog')), 0x414fa339);
});

test('escribe y lee un ZIP con dos entradas', async () => {
  const { abierto, salida } = await idaYVuelta([
    { nombre: 'proyecto.json', datos: proyecto() },
    { nombre: 'audio.mp3', datos: new Uint8Array([0xff, 0xfb, 0x90, 0x00, 1, 2, 3]) }
  ]);
  assert.deepEqual(nombresZip(abierto), ['proyecto.json', 'audio.mp3']);
  assert.equal(await salida['proyecto.json'].text(), proyecto());
  const audio = new Uint8Array(await salida['audio.mp3'].arrayBuffer());
  assert.deepEqual([...audio], [0xff, 0xfb, 0x90, 0x00, 1, 2, 3]);
});

test('el ZIP sale con la firma y el método store', async () => {
  const zip = await escribirZip([{ nombre: 'a.txt', datos: 'hola' }]);
  const bytes = new Uint8Array(await zip.arrayBuffer());
  const v = new DataView(bytes.buffer);
  assert.equal(v.getUint32(0, true), 0x04034b50, 'firma de cabecera local');
  assert.equal(v.getUint16(8, true), 0, 'método 0 = sin compresión');
  assert.equal(v.getUint32(18, true), 4, 'tamaño comprimido');
  assert.equal(v.getUint32(22, true), 4, 'tamaño sin comprimir = comprimido (store)');
  assert.equal(v.getUint32(14, true), crc32(new TextEncoder().encode('hola')), 'CRC en la cabecera');
  assert.ok(await esZip(zip));
});

test('el CRC del directorio central cuadra con los datos', async () => {
  const datos = new TextEncoder().encode('contenido de prueba');
  const zip = await escribirZip([{ nombre: 'x.bin', datos }]);
  const abierto = await abrirZip(zip);
  assert.equal(abierto.entradas[0].crc, crc32(datos));
  assert.equal(abierto.entradas[0].tamano, datos.length);
});

test('detecta los bytes de arranque de un ZIP', async () => {
  assert.equal(await esZip(new Blob([new Uint8Array([0x50, 0x4b, 0x03, 0x04])])), true);
  assert.equal(await esZip(new Blob([new TextEncoder().encode('{"app":"cadence"}')])), false);
});

test('un ZIP con bytes dañados en el proyecto se avisa como dañado', async () => {
  // Se corrompe un byte del contenido del proyecto (no de las cabeceras).
  const zip = await escribirZip([{ nombre: 'proyecto.json', datos: proyecto() }]);
  const bytes = new Uint8Array(await zip.arrayBuffer());
  const abierto = await abrirZip(zip);
  const ini = abierto.entradas[0].offset + 30 + 'proyecto.json'.length;
  bytes[ini] = bytes[ini] ^ 0xff;
  const roto = { blob: new Blob([bytes]), entradas: abierto.entradas };
  await assert.rejects(() => extraerEntrada(roto, 'proyecto.json'), /dañado/);
});

test('pedir una entrada que no está explica qué lleva dentro', async () => {
  const abierto = await abrirZip(await escribirZip([{ nombre: 'proyecto.json', datos: proyecto() }]));
  await assert.rejects(() => extraerEntrada(abierto, 'audio.mp3'), /no trae "audio\.mp3".*proyecto\.json/);
});

test('un fichero que no es ZIP falla con un mensaje claro', async () => {
  await assert.rejects(() => abrirZip(new Blob([new TextEncoder().encode('esto no es un zip')])), /no es un ZIP/i);
});

test('aguanta un audio mayor que el trozo de CRC', async () => {
  // 9 MB: obliga a pasar por tres trozos (4 MB) al calcular el CRC.
  const audio = new Uint8Array(9 << 20);
  for (let i = 0; i < audio.length; i += 997) audio[i] = i & 0xff;
  const { salida } = await idaYVuelta([
    { nombre: 'proyecto.json', datos: proyecto() },
    { nombre: 'audio.mp3', datos: audio }
  ]);
  const vuelto = new Uint8Array(await salida['audio.mp3'].arrayBuffer());
  assert.equal(vuelto.length, audio.length);
  assert.deepEqual([...vuelto.subarray(0, 1000)], [...audio.subarray(0, 1000)]);
  assert.equal(vuelto[vuelto.length - 1], audio[audio.length - 1]);
});

test('acepta audio binario como Blob sin copiarlo', async () => {
  const audio = new Blob([new Uint8Array([0x49, 0x44, 0x33, 0x04, 0, 0, 0, 0, 0, 0x54])]);
  const { salida } = await idaYVuelta([
    { nombre: 'proyecto.json', datos: proyecto() },
    { nombre: 'audio.mp3', datos: audio }
  ]);
  assert.equal(salida['audio.mp3'].size, audio.size);
  assert.deepEqual([...new Uint8Array(await salida['audio.mp3'].arrayBuffer())], [...new Uint8Array(await audio.arrayBuffer())]);
});

test('los nombres con espacios se leen tal cual', async () => {
  const { abierto } = await idaYVuelta([{ nombre: 'proyecto con espacios.json', datos: proyecto() }]);
  assert.equal(abierto.entradas[0].nombre, 'proyecto con espacios.json');
});
