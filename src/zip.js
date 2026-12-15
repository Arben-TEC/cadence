// zip.js — el contenedor del fichero `.cadence`.
//
// Un `.cadence` es un ZIP con dos cosas dentro: `proyecto.json` (los puntos, las
// notas, la rejilla) y `audio.mp3`. Se eligió ZIP y no un invento propio por una
// razón práctica: si el fichero se corrompe, el usuario puede abrirlo con el
// explorador de archivos (o con cualquier herramienta de ZIP) y rescatar el MP3.
// Un formato proprietary lo dejaría sin salida.
//
// Se escribe SIN compresión (el método "store" del formato): un MP3 ya está
// comprimido, así que comprimirlo solo gasta CPU y no ahorra un byte. A cambio no
// hace falta ningún compresor en el código, que es lo que importa aquí.
//
// Dos detalles que no son negociables en un móvil:
//   · El CRC se calcula por trozos de 4 MB, así que un MP3 de 50 MB no se copia
//     entero en memoria para poder firmarlo.
//   · Al escribir, el audio entra en el ZIP como `Blob`, no como bytes: el
//     resultado se monta por partes y el MP3 nunca se duplica.

const TROZO_CRC = 4 << 20; // 4 MB
const FIRMA_LOCAL = 0x04034b50;
const FIRMA_CENTRAL = 0x02014b50;
const FIRMA_FINAL = 0x06054b50;
const MAXIMO_ZIP = 0xffffffff; // 4 GiB: a partir de aquí hace falta ZIP64

/* ------------------------------------------------------------------ */
/* CRC32                                                               */
/* ------------------------------------------------------------------ */

const TABLA_CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

/** Actualiza un CRC con un bloque de bytes. `crc` entra y sale sin finalizar. */
function crcActualiza(crc, bytes) {
  for (let i = 0; i < bytes.length; i++) crc = TABLA_CRC[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return crc;
}

/** CRC32 de un Uint8Array, ya finalizado (el XOR final va dentro). */
export function crc32(bytes) {
  return (crcActualiza(0xffffffff, bytes) ^ 0xffffffff) >>> 0;
}

/** CRC32 de un Blob leyéndolo por trozos, para no copiarlo entero en memoria. */
async function crc32DeBlob(blob, alProgresar) {
  let crc = 0xffffffff;
  for (let i = 0; i < blob.size; i += TROZO_CRC) {
    const trozo = new Uint8Array(await blob.slice(i, i + TROZO_CRC).arrayBuffer());
    crc = crcActualiza(crc, trozo);
    alProgresar?.(Math.min(i + TROZO_CRC, blob.size), blob.size);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/* ------------------------------------------------------------------ */
/* fechas y lectura                                                    */
/* ------------------------------------------------------------------ */

/** La fecha del ZIP es peculiar: cuenta los años desde 1980 y el tiempo cada 2 s. */
function fechaDos(d) {
  const anio = Math.max(1980, d.getFullYear());
  return {
    hora: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    fecha: ((anio - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()
  };
}

const utf8 = new TextEncoder();
const utf8Dec = new TextDecoder('utf-8');

const le16 = (v, o) => v.getUint16(o, true);
const le32 = (v, o) => v.getUint32(o, true);

/** Bytes de un dato de entrada: `Blob`, `ArrayBuffer`, `Uint8Array` o texto. */
function aBytes(datos) {
  if (datos instanceof Uint8Array) return datos;
  if (datos instanceof ArrayBuffer) return new Uint8Array(datos);
  return utf8.encode(String(datos));
}

/* ------------------------------------------------------------------ */
/* escribir                                                            */
/* ------------------------------------------------------------------ */

/**
 * Empaqueta entradas en un ZIP sin compresión.
 * @param {Array<{nombre:string, datos:Blob|Uint8Array|ArrayBuffer|string}>} entradas
 * @param {(hecho:number, total:number)=>void} [alProgresar]
 * @returns {Promise<Blob>}
 */
export async function escribirZip(entradas, alProgresar = () => {}) {
  const piezas = [];
  const central = [];
  const { hora, fecha } = fechaDos(new Date());
  let desplazamiento = 0;
  let hechos = 0;
  const total = entradas.reduce((s, e) => s + (e.datos instanceof Blob ? e.datos.size : aBytes(e.datos).length), 0);

  for (const entrada of entradas) {
    const nombre = utf8.encode(entrada.nombre);
    const esBlob = entrada.datos instanceof Blob;
    const bytes = esBlob ? null : aBytes(entrada.datos);
    const tamano = esBlob ? entrada.datos.size : bytes.length;
    if (tamano > MAXIMO_ZIP) {
      throw new Error(`"${entrada.nombre}" no cabe en un ZIP normal (${tamano} bytes).`);
    }
    const crc = esBlob
      ? await crc32DeBlob(entrada.datos, (h, t) => alProgresar(hechos + h, total))
      : crc32(bytes);

    // Cabecera local: 30 bytes fijos + el nombre.
    const cab = new Uint8Array(30 + nombre.length);
    const v = new DataView(cab.buffer);
    v.setUint32(0, FIRMA_LOCAL, true);
    v.setUint16(4, 20, true); // versión necesaria
    v.setUint16(6, 0x0800, true); // el nombre va en UTF-8
    v.setUint16(8, 0, true); // método 0: store
    v.setUint16(10, hora, true);
    v.setUint16(12, fecha, true);
    v.setUint32(14, crc, true);
    v.setUint32(18, tamano, true); // comprimido = original (store)
    v.setUint32(22, tamano, true);
    v.setUint16(26, nombre.length, true);
    v.setUint16(28, 0, true); // sin campos extra
    cab.set(nombre, 30);

    piezas.push(cab, entrada.datos);
    central.push({ nombre, crc, tamano, desplazamiento });
    desplazamiento += cab.length + tamano;
    hechos += tamano;
    alProgresar(hechos, total);
  }

  // Directorio central: un registro por entrada, con su desplazamiento.
  const inicioCentral = desplazamiento;
  for (const e of central) {
    const cab = new Uint8Array(46 + e.nombre.length);
    const v = new DataView(cab.buffer);
    v.setUint32(0, FIRMA_CENTRAL, true);
    v.setUint16(4, 20, true); // versión que creó el archivo
    v.setUint16(6, 20, true); // versión necesaria
    v.setUint16(8, 0x0800, true);
    v.setUint16(10, 0, true);
    v.setUint16(12, hora, true);
    v.setUint16(14, fecha, true);
    v.setUint32(16, e.crc, true);
    v.setUint32(20, e.tamano, true);
    v.setUint32(24, e.tamano, true);
    v.setUint16(28, e.nombre.length, true);
    v.setUint16(30, 0, true); // extra
    v.setUint16(32, 0, true); // comentario
    v.setUint16(34, 0, true); // disco
    v.setUint16(36, 0, true); // atributos internos
    v.setUint32(38, 0, true); // atributos externos
    v.setUint32(42, e.desplazamiento, true);
    cab.set(e.nombre, 46);
    piezas.push(cab);
    desplazamiento += cab.length;
  }

  // Final del directorio central.
  const fin = new Uint8Array(22);
  const fv = new DataView(fin.buffer);
  fv.setUint32(0, FIRMA_FINAL, true);
  fv.setUint16(4, 0, true);
  fv.setUint16(6, 0, true);
  fv.setUint16(8, central.length, true);
  fv.setUint16(10, central.length, true);
  fv.setUint32(12, desplazamiento - inicioCentral, true);
  fv.setUint32(16, inicioCentral, true);
  fv.setUint16(20, 0, true);
  piezas.push(fin);

  return new Blob(piezas, { type: 'application/zip' });
}

/* ------------------------------------------------------------------ */
/* leer                                                                */
/* ------------------------------------------------------------------ */

/** ¿Estos primeros bytes son un ZIP? (los .cadence lo son) */
export async function esZip(datos) {
  const cab = new Uint8Array(await datos.slice(0, 4).arrayBuffer());
  return le32(new DataView(cab.buffer), 0) === FIRMA_LOCAL;
}

/**
 * Lee el directorio central de un ZIP.
 * @param {Blob} blob
 * @returns {Promise<{blob:Blob, entradas:Array<{nombre:string,metodo:number,crc:number,tamano:number,comprimido:number,offset:number}>}>}
 */
export async function abrirZip(blob) {
  // El final del directorio está al final del fichero, pero puede haber detrás un
  // comentario de hasta 64 KB. Se mira solo esa cola, en vez de todo el fichero.
  const cola = Math.min(blob.size, 66 * 1024);
  const fin = cola < 22 ? 0 : cola - 22;
  const colaBuf = new DataView(await blob.slice(blob.size - cola).arrayBuffer());
  let donde = -1;
  for (let i = fin; i >= 0; i--) {
    if (le32(colaBuf, i) === FIRMA_FINAL) { donde = i; break; }
  }
  if (donde < 0) {
    throw new Error('No es un ZIP válido: no se encuentra el final del directorio.');
  }
  const cuantas = le16(colaBuf, donde + 10);
  const tamCentral = le32(colaBuf, donde + 12);
  const posCentral = le32(colaBuf, donde + 16);
  if (cuantas === 0xffff || posCentral === MAXIMO_ZIP) {
    throw new Error('Este ZIP usa ZIP64 (más de 4 GB) y esta versión no lo lee.');
  }

  const cd = new DataView(await blob.slice(posCentral, posCentral + tamCentral).arrayBuffer());
  const entradas = [];
  let p = 0;
  for (let k = 0; k < cuantas; k++) {
    if (p + 46 > cd.byteLength || le32(cd, p) !== FIRMA_CENTRAL) break;
    const lnom = le16(cd, p + 28);
    const lextra = le16(cd, p + 30);
    const lcom = le16(cd, p + 32);
    const off = le32(cd, p + 42);
    if (off + 30 > blob.size) break;
    entradas.push({
      nombre: utf8Dec.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, lnom)),
      metodo: le16(cd, p + 10),
      crc: le32(cd, p + 16),
      comprimido: le32(cd, p + 20),
      tamano: le32(cd, p + 24),
      offset: off
    });
    p += 46 + lnom + lextra + lcom;
  }
  if (!entradas.length) throw new Error('El ZIP no contiene ninguna entrada.');
  return { blob, entradas };
}

/** Nombres de lo que lleva dentro, para dar un error que diga qué falta. */
export function nombresZip(zip) {
  return zip.entradas.map((e) => e.nombre);
}

async function descomprimir(bruto, alProgresar) {
  if (typeof DecompressionStream !== 'function') {
    throw new Error('Este navegador no sabe descomprimir ZIP comprimidos.');
  }
  const flujo = bruto.stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Response(flujo).blob();
}

/**
 * Saca una entrada del ZIP.
 * @param {{blob:Blob, entradas:Array}} zip
 * @param {string} nombre
 * @param {(hecho:number, total:number)=>void} [alProgresar]
 * @returns {Promise<Blob>}
 */
export async function extraerEntrada(zip, nombre, alProgresar = () => {}) {
  const entrada = zip.entradas.find((e) => e.nombre === nombre);
  if (!entrada) {
    throw new Error(`El fichero no trae "${nombre}". Lleva: ${nombresZip(zip).join(', ')}.`);
  }
  const cab = new DataView(await zip.blob.slice(entrada.offset, entrada.offset + 30).arrayBuffer());
  if (le32(cab, 0) !== FIRMA_LOCAL) throw new Error('El ZIP está dañado (cabecera local ilegible).');
  const inicio = entrada.offset + 30 + le16(cab, 26) + le16(cab, 28);
  const bruto = zip.blob.slice(inicio, inicio + entrada.comprimido);

  if (entrada.metodo === 0) {
    // El proyecto es un fichero pequeño: se verifica el CRC para poder decir
    // "está dañado" en vez de fallar más abajo con un error de JSON.
    if (entrada.tamano <= 2 << 20) {
      const bytes = new Uint8Array(await bruto.arrayBuffer());
      if (crc32(bytes) !== entrada.crc) throw new Error(`"${nombre}" está dañado (no cuadra el CRC).`);
    }
    alProgresar(entrada.tamano, entrada.tamano);
    return bruto;
  }
  if (entrada.metodo === 8) return descomprimir(bruto, alProgresar);
  throw new Error(`"${nombre}" usa un método de compresión que no se lee aquí (${entrada.metodo}).`);
}
