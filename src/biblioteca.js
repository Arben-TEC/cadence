// src/biblioteca.js — "Mis clases": dónde están las clases guardadas y cómo se
// listan.
//
// Lo que se puede hacer es distinto en cada plataforma, y no por capricho:
//
//   · En el móvil (Android e iOS) el sistema NO deja que una aplicación liste los
//     archivos sueltos del dispositivo. Cada app vive aislada y solo ve lo suyo.
//     Por eso Cadence se guarda una copia de cada clase en su propia carpeta, que
//     sí puede leer siempre. Funciona igual en Android y en iOS.
//
//   · En el ordenador (Electron) sí se puede leer una carpeta que elija el
//     usuario, con showDirectoryPicker(). Eso permite escanear la carpeta donde
//     uno guarda sus clases y ver también las que no ha guardado Cadence.
//
// Aquí solo vive la lista y las miniaturas. Abrirlas es cosa de main.js.

const BIBLIOTECA_DIR = 'biblioteca';
const INDICE = 'indice.json';
const EXT = '.cadence';

/**
 * Una entrada de la biblioteca: lo mínimo para pintar la miniatura y el nombre
 * sin tener que abrir el ZIP entero.
 * @typedef {Object} Entrada
 * @property {string} id
 * @property {string} nombre
 * @property {number} duracion segundos
 * @property {number} puntos
 * @property {number} fecha ms epoch
 * @property {number} tamano bytes del .cadence
 * @property {boolean} conAudio
 */

/* ------------------------------------------------------------------ */
/* almacenamiento: lo que hay disponible en cada sitio                */
/* ------------------------------------------------------------------ */

/** La carpeta private de la app en el móvil, vía el plugin Filesystem. */
const fsMovil = () => globalThis.Capacitor?.Plugins?.Filesystem ?? null;

/**
 * En qué carpeta del móvil se guarda la biblioteca.
 *
 * Se usa DATA, que es la carpeta privada de la app: siempre funciona, en cualquier
 * Android, sin pedir permisos. Antes se prefería Documents (la carpeta pública de
 * Documentos), pero desde Android 11 el almacenamiento protegido impide leer y
 * escribir ahí sin un permiso que el usuario tendría que conceder a mano, y la app
 * no lo pide. El resultado era que la clase se "guardaba" pero no aparecía en la
 * lista: se escribía en una carpeta que después no se podía leer.
 *
 * La carpeta privada no se ve desde un explorador de archivos, pero da igual: la
 * biblioteca es para abrir las clases desde dentro de la app, que es su cometido.
 */
const DIR_BIBLIOTECA_MOVIL = 'DATA';

/**
 * ¿Se puede escribir un archivo en una carpeta propia sin pedir permiso?
 * En el móvil, con Capacitor. En el navegador y en Electron, con OPFS.
 */
export async function puedeGuardarBiblioteca() {
  if (fsMovil()) return true;
  return !!navigator.storage?.getDirectory;
}

/* ------------------------------------------------------------------ */
/* móvil: carpeta de la app                                            */
/* ------------------------------------------------------------------ */

/**
 * Escribe un blob en la carpeta de la biblioteca del móvil.
 * @param {string} nombre nombre de archivo, con extensión
 * @param {Blob} blob
 * @returns {Promise<boolean>} si se pudo
 */
export async function escribirEnMovil(nombre, blob) {
  const fs = fsMovil();
  if (!fs) return false;
  try {
    await fs.writeFile({
      path: `${BIBLIOTECA_DIR}/${nombre}`,
      data: await blobABase64(blob),
      directory: DIR_BIBLIOTECA_MOVIL,
      recursive: true,
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Borra un .cadence de la carpeta de la biblioteca del móvil.
 * @param {string} nombre
 * @returns {Promise<boolean>} si se pudo borrar
 */
export async function borrarEnMovil(nombre) {
  const fs = fsMovil();
  if (!fs) return false;
  try {
    await fs.deleteFile({
      path: `${BIBLIOTECA_DIR}/${nombre}`,
      directory: DIR_BIBLIOTECA_MOVIL,
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Lista los .cadence de la carpeta de la biblioteca del móvil.
 * @returns {Promise<string[]>} nombres de archivo
 */
export async function listarEnMovil() {
  const fs = fsMovil();
  if (!fs) return [];
  try {
    const res = await fs.readdir({ path: BIBLIOTECA_DIR, directory: DIR_BIBLIOTECA_MOVIL });
    return (res?.files || []).map((f) => f.name).filter((n) => n.endsWith(EXT));
  } catch {
    return [];
  }
}

/**
 * Lee un .cadence de la biblioteca del móvil como File, para abrirlo por el
 * mismo camino que uno que venga de fuera.
 * @param {string} nombre
 * @returns {Promise<File|null>}
 */
export async function leerEnMovil(nombre) {
  const fs = fsMovil();
  if (!fs) return null;
  try {
    const res = await fs.readFile({
      path: `${BIBLIOTECA_DIR}/${nombre}`,
      directory: DIR_BIBLIOTECA_MOVIL,
    });
    const base64 = res.data ?? '';
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new File([bytes], nombre, { type: 'application/octet-stream' });
  } catch {
    return null;
  }
}

/** Un Blob a base64, a trozos: de 32 KB en 32 KB, que de golpe revienta. */
async function blobABase64(blob) {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  const trozo = 0x8000;
  for (let i = 0; i < buf.length; i += trozo) {
    bin += String.fromCharCode.apply(null, buf.subarray(i, i + trozo));
  }
  return btoa(bin);
}

/* ------------------------------------------------------------------ */
/* navegador y Electron: OPFS (el almacenamiento privado del navegador) */
/* ------------------------------------------------------------------ */

/**
 * Carpeta de OPFS donde vive la biblioteca.
 *
 * Se pide una sola vez y se guarda la promesa. En un origen opaco (abrir el
 * index.html con doble clic) el primer `getDirectory()` tarda varios segundos:
 * Chrome tiene que preparar el almacenamiento del origen antes de responder, y
 * hasta que no responde, la biblioteca no se pinta y parece que no hay nada.
 * Con la promesa guardada, el resto de llamadas son inmediatas; y si además se
 * pide al arrancar (preparaAlmacen), el usuario no llega a notar la espera.
 */
let dirPromise = null;

function dirOpfs() {
  if (!dirPromise) {
    dirPromise = (async () => {
      const raiz = await navigator.storage?.getDirectory?.();
      if (!raiz) return null;
      return raiz.getDirectoryHandle(BIBLIOTECA_DIR, { create: true });
    })();
  }
  return dirPromise;
}

/**
 * Prepara el almacenamiento en segundo plano, para que la biblioteca esté
 * lista cuando el usuario la abra. En el móvil no hace falta (allí la
 * biblioteca vive en la carpeta de la app).
 */
export function preparaAlmacen() {
  if (fsMovil()) return;
  void dirOpfs().catch(() => {});
}

export async function escribirEnOpfs(nombre, blob) {
  try {
    const dir = await dirOpfs();
    if (!dir) return false;
    const fh = await dir.getFileHandle(nombre, { create: true });
    const w = await fh.createWritable();
    await w.write(blob);
    await w.close();
    return true;
  } catch {
    return false;
  }
}

export async function listarEnOpfs() {
  try {
    const dir = await dirOpfs();
    if (!dir) return [];
    const nombres = [];
    // En OPFS se recorre con for-await. Según el navegador se obtiene una lista
    // de nombres o de descriptores, y ambos casos valen.
    for await (const item of dir.keys()) {
      const nombre = typeof item === 'string' ? item : item?.name;
      if (nombre?.endsWith(EXT)) nombres.push(nombre);
    }
    return nombres;
  } catch {
    return [];
  }
}

export async function leerEnOpfs(nombre) {
  try {
    const dir = await dirOpfs();
    if (!dir) return null;
    const fh = await dir.getFileHandle(nombre);
    const f = await fh.getFile();
    return new File([f], nombre, { type: 'application/octet-stream' });
  } catch {
    return null;
  }
}

/** Borra un .cadence de OPFS. */
export async function borrarEnOpfs(nombre) {
  try {
    const dir = await dirOpfs();
    if (!dir) return false;
    await dir.removeEntry(nombre);
    return true;
  } catch {
    return false;
  }
}

/** Guarda un blob en la biblioteca, en el sitio que toque para esta plataforma. */
export async function guardarEnBiblioteca(nombre, blob) {
  const fs = fsMovil();
  if (fs) return escribirEnMovil(nombre, blob);
  return escribirEnOpfs(nombre, blob);
}

/** Los nombres de los .cadence guardados por Cadence. */
export async function listarBiblioteca() {
  const fs = fsMovil();
  if (fs) return listarEnMovil();
  return listarEnOpfs();
}

/** Lee un .cadence de la biblioteca propia. */
export async function leerBiblioteca(nombre) {
  const fs = fsMovil();
  if (fs) return leerEnMovil(nombre);
  return leerEnOpfs(nombre);
}

/** Borra un .cadence de la biblioteca propia, en el sitio que toque. */
export async function borrarDeBiblioteca(nombre) {
  const limpio = String(nombre || '').trim();
  if (!limpio || /[\\/]/.test(limpio)) return false;
  const fs = fsMovil();
  if (fs) return borrarEnMovil(limpio);
  return borrarEnOpfs(limpio);
}

/* ------------------------------------------------------------------ */
/* índice: nombre, duración y puntos sin abrir los ZIP                */
/* ------------------------------------------------------------------ */

/**
 * Lee el índice de la biblioteca, que se guarda junto a los archivos. Se escribe
 * cada vez que se guarda una clase, para no tener que abrir todos los ZIP solo
 * para pintar la lista.
 * @returns {Promise<Entrada[]>}
 */
export async function leerIndice() {
  try {
    const res = await leerBiblioteca(INDICE);
    if (!res) return [];
    const datos = JSON.parse(await res.text());
    return Array.isArray(datos?.entradas) ? datos.entradas : [];
  } catch {
    return [];
  }
}

/**
 * Guarda el índice. Si no se puede escribir (OPFS que no lo permite, móvil sin
 * plugin), se ignora: la biblioteca se sigue viendo, solo que Cadence tendrá que
 * abrir cada ZIP para saber cómo se llaman.
 * @param {Entrada[]} entradas
 */
export async function escribirIndice(entradas) {
  const blob = new Blob([JSON.stringify({ app: 'cadence', entradas })], {
    type: 'application/json',
  });
  await guardarEnBiblioteca(INDICE, blob);
}

/**
 * Añade o actualiza una entrada del índice.
 * @param {Entrada} entrada
 */
export async function anotarEnIndice(entrada) {
  const actuales = await leerIndice();
  const resto = actuales.filter((e) => e.id !== entrada.id);
  const entradas = [entrada, ...resto].slice(0, 200);
  await escribirIndice(entradas);
  return entradas;
}

/** Quita una entrada del índice al borrar su .cadence. */
export async function quitarDelIndice(id) {
  const actuales = await leerIndice();
  const entradas = actuales.filter((e) => e.id !== id);
  if (entradas.length !== actuales.length) await escribirIndice(entradas);
  return entradas;
}

/* ------------------------------------------------------------------ */
/* escaneo de carpeta: solo en el ordenador                           */
/* ------------------------------------------------------------------ */

/** Resultado de puedeEscanearCarpetas(), para no recalcularlo en cada repintado.
 * OJO: tiene que estar declarado. Sin esta línea la función lanzaba un
 * ReferenceError y "Mis clases" se quedaba siempre en «0 CLASES». */
let puedeEscanearCache = null;

/** ¿Se puede elegir una carpeta y leerla? Solo en el ordenador. En el móvil el
 * WebView puede declarar showDirectoryPicker y luego no funcionar, así que no se
 * prueba: se mira si estamos en una carcasa nativa y se descarta directamente. */
export async function puedeEscanearCarpetas() {
  if (puedeEscanearCache !== null) return puedeEscanearCache;
  // En el móvil (Capacitor) no se puede escanear carpetas del dispositivo:
  // el almacenamiento está aislado y showDirectoryPicker no funciona sin
  // interacción real del usuario, así que descartamos directamente.
  if (navigator?.capacitor) {
    puedeEscanearCache = false;
    return false;
  }
  // En el escritorio el puente de Electron existe: ahí sí se puede leer la
  // carpeta que elija el usuario. Antes esta rama devolvía siempre false y el
  // botón de «escanear carpeta» no salía nunca, tampoco en el PC.
  puedeEscanearCache = !!globalThis.cadence?.enEscritorio;
  return puedeEscanearCache;
}

/**
 * Pide al usuario una carpeta y devuelve los nombres de los .cadence que hay
 * dentro. Solo en el ordenador: en el móvil el sistema no deja.
 * @returns {Promise<{ok:boolean, nombres?:string[], cancelado?:boolean}>}
 */
export async function escanearCarpeta() {
  if (!(await puedeEscanearCarpetas())) return { ok: false };
  let dir;
  try {
    // Se pide escritura además de lectura: así el icono de basura puede borrar
    // también las clases que se abren desde una carpeta del ordenador.
    dir = await globalThis.showDirectoryPicker({ mode: 'readwrite' });
  } catch (err) {
    // El usuario cierra el diálogo: no es un error, no hay que avisar.
    if (err?.name === 'AbortError') return { ok: false, cancelado: true };
    return { ok: false };
  }
  await recordarCarpeta(dir);
  const nombres = [];
  for await (const [nombre, entrada] of dir.entries()) {
    if (entrada.kind === 'file' && nombre.toLowerCase().endsWith(EXT)) nombres.push(nombre);
  }
  nombres.sort((a, b) => a.localeCompare(b, 'es'));
  // Se devuelve el mango de la carpeta, no solo los nombres: quien pinte la lista
  // necesita volver a leer esos archivos y el permiso puedecaducar entre medias.
  return { ok: true, nombres, dir };
}

/**
 * Lee un .cadence de una carpeta Recordada por el usuario.
 * @param {FileSystemDirectoryHandle} dir
 * @param {string} nombre
 * @returns {Promise<File|null>}
 */
export async function leerDeCarpeta(dir, nombre) {
  try {
    const fh = await dir.getFileHandle(nombre);
    const f = await fh.getFile();
    return new File([f], nombre, { type: 'application/octet-stream' });
  } catch {
    return null;
  }
}

/**
 * Borra un .cadence de una carpeta elegida en el ordenador.
 *
 * La carpeta se eligió antes solo para leer, o el permiso puede haber caducado,
 * así que se pide permiso de escritura en el momento de borrar (dentro del
 * gesto del usuario, que es cuando el navegador lo acepta).
 * @param {FileSystemDirectoryHandle} dir
 * @param {string} nombre
 * @returns {Promise<boolean>} si se pudo borrar
 */
export async function borrarDeCarpeta(dir, nombre) {
  if (!dir?.removeEntry || !nombre) return false;
  try {
    if (typeof dir.queryPermission === 'function') {
      const permiso = await dir.queryPermission({ mode: 'readwrite' });
      if (permiso !== 'granted') {
        const pedido = await dir.requestPermission?.({ mode: 'readwrite' });
        if (pedido !== 'granted') return false;
      }
    }
    await dir.removeEntry(nombre);
    return true;
  } catch {
    return false;
  }
}

/**
 * Recuerda la carpeta elegida, para la próxima vez no tener que buscarla. El
 * navegador guarda el permiso en su propia base de datos; si no lo concede,
 * simplemente la próxima vez se volverá a pedir.
 * @param {FileSystemDirectoryHandle} dir
 */
export async function recordarCarpeta(dir) {
  const db = await abrirDb();
  if (!db) return;
  await nuevoTrato(db, 'readwrite', (st) => st.put(dir, 'carpeta'));
}

/** La carpeta elegida la última vez, si el navegador recuerda el permiso. */
export async function carpetaRecordada() {
  const db = await abrirDb();
  if (!db) return null;
  const dir = await nuevoTrato(db, 'readonly', (st) => st.get('carpeta'));
  if (!dir) return null;
  const permiso = await dir.queryPermission?.({ mode: 'read' });
  return permiso === 'granted' ? dir : null;
}

/**
 * Los .cadence de la carpeta recordada, o una lista vacía. Se usa al abrir "Mis
 * clases" para proponer lo mismo de la última vez sin volver a preguntar.
 * @returns {Promise<string[]>}
 */
export async function listarCarpetaRecordada() {
  const dir = await carpetaRecordada();
  if (!dir) return [];
  const nombres = [];
  try {
    for await (const [nombre, entrada] of dir.entries()) {
      if (entrada.kind === 'file' && nombre.toLowerCase().endsWith(EXT)) nombres.push(nombre);
    }
  } catch {
    return [];
  }
  nombres.sort((a, b) => a.localeCompare(b, 'es'));
  return nombres;
}

/* ------------------------------------------------------------------ */
/* IndexedDB: lo mínimo para recordar una carpeta                    */
/* ------------------------------------------------------------------ */

const NOMBRE_DB = 'cadence';
const VERSION_DB = 1;
const ALMACEN = 'carpetas';

function abrirDb() {
  return new Promise((resolver) => {
    let peticion;
    try {
      peticion = globalThis.indexedDB?.open(NOMBRE_DB, VERSION_DB);
    } catch {
      resolver(null);
      return;
    }
    if (!peticion) {
      resolver(null);
      return;
    }
    peticion.onupgradeneeded = () => {
      const db = peticion.result;
      if (!db.objectStoreNames.contains(ALMACEN)) db.createObjectStore(ALMACEN);
    };
    peticion.onsuccess = () => resolver(peticion.result);
    peticion.onerror = () => resolver(null);
  });
}

/** Una operación sobre el almacén, envuelta en una promesa. */
function nuevoTrato(db, modo, fn) {
  return new Promise((resolver) => {
    try {
      const t = db.transaction(ALMACEN, modo);
      const peticion = fn(t.objectStore(ALMACEN));
      peticion.onsuccess = () => resolver(peticion.result);
      peticion.onerror = () => resolver(null);
    } catch {
      resolver(null);
    }
  });
}
