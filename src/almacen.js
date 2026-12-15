// src/almacen.js — almacenamiento que no se rompe.
//
// La app guarda el proyecto (y el historial de sesiones) en el localStorage del
// navegador. Eso falla por dos motivos reales:
//
//  1. Cuota agotada. Una clase con muchos puntos y notas ocupa poco, pero si el
//     usuario guarda muchas clases con la copia del audio o si el navegador está
//     lleno, `setItem` lanza QuotaExceededError.
//  2. Almacenamiento bloqueado. En modo privado de Firefox, en un WebView con las
//     cookies de terceros bloqueadas o en un perfil de empresa, `localStorage`
//     existe pero **cualquier** operación lanza.
//
// En los dos casos el proyecto se perdía en silencio: la app seguía funcionando
// como si nada y, al cerrar, no había nada que recuperar.
//
// Aquí se añade un segundo escalón: IndexedDB. Si el localStorage falla, se
// escribe allí. Y además se guarda una **copia** en IndexedDB siempre, para que
// si el localStorage se borra (el usuario lo limpia desde el navegador, o la
// WebView lo vacía) la clase siga ahí.
//
// Es un módulo sin DOM obligatorio: en Node (las pruebas) no hay indexedDB y las
// funciones devuelven `null`/`false` sin romperse.

// OJO con el nombre: la biblioteca (src/biblioteca.js) ya abre una base llamada
// 'cadence' en la versión 1 con el almacén 'carpetas'. Si esta usara el mismo
// nombre y la misma versión, la segunda apertura no dispara 'onupgradeneeded'
// (la versión no ha cambiado) y el almacén 'kv' no existiría nunca. Por eso
// aquí van nombre y versión propios.
const DB_NOMBRE = 'cadence-datos';
const DB_VERSION = 1;
const STORE = 'kv';

/** @type {Promise<IDBDatabase|null>|null} */
let dbPromesa = null;

/**
 * Abre (o reutiliza) la base de datos de respaldo.
 * @returns {Promise<IDBDatabase|null>} null si IndexedDB no está disponible
 */
function abreDB() {
  if (dbPromesa) return dbPromesa;
  dbPromesa = new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined' || !indexedDB) {
        resolve(null);
        return;
      }
      const req = indexedDB.open(DB_NOMBRE, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      };
      req.onsuccess = () => resolve(req.result);
      // Si la base no abre (modo privado, perfil bloqueado), no es un fallo
      // crítico: la app sigue con el localStorage.
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromesa;
}

/**
 * Escribe un texto en el respaldo (IndexedDB).
 * @param {string} clave
 * @param {string} texto
 * @returns {Promise<boolean>} si se ha escrito
 */
export async function guardaTexto(clave, texto) {
  const db = await abreDB();
  if (!db) return false;
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(String(texto), clave);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Lee un texto del respaldo.
 * @param {string} clave
 * @returns {Promise<string|null>}
 */
export async function leeTexto(clave) {
  const db = await abreDB();
  if (!db) return null;
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).get(clave);
      req.onsuccess = () => resolve(typeof req.result === 'string' ? req.result : null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

/**
 * Borra una clave del respaldo.
 * @param {string} clave
 * @returns {Promise<boolean>}
 */
export async function borraTexto(clave) {
  const db = await abreDB();
  if (!db) return false;
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(clave);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    return true;
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* localStorage                                                        */
/* ------------------------------------------------------------------ */

/**
 * Escribe en el localStorage sin dejar que una excepción reviente al llamante.
 * @param {string} clave
 * @param {string} texto
 * @returns {boolean} si se ha escrito
 */
export function escribeLocal(clave, texto) {
  try {
    localStorage.setItem(clave, texto);
    return true;
  } catch {
    return false;
  }
}

/**
 * Lee del localStorage sin dejar que una excepción reviente al llamante.
 * @param {string} clave
 * @returns {string|null}
 */
export function leeLocal(clave) {
  try {
    return localStorage.getItem(clave);
  } catch {
    return null;
  }
}

/**
 * Borra del localStorage sin dejar que una excepción reviente al llamante.
 * @param {string} clave
 * @returns {boolean}
 */
export function borraLocal(clave) {
  try {
    localStorage.removeItem(clave);
    return true;
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* combo: localStorage + respaldo                                     */
/* ------------------------------------------------------------------ */

/**
 * Guarda un texto en los dos sitios.
 *
 * Se escribe primero en el localStorage (que es síncrono y sobrevive a un
 * cierre inmediato de la ventana) y después en el respaldo. Devuelve `true`
 * si ha quedado guardado en cualquiera de los dos: antes se avisaba de un
 * fallo aunque IndexedDB sí hubiera funcionado.
 *
 * @param {string} clave
 * @param {string} texto
 * @returns {Promise<boolean>} si ha quedado guardado en algún sitio
 */
export async function guardaCombo(clave, texto) {
  const local = escribeLocal(clave, texto);
  const respaldo = await guardaTexto(clave, texto);
  return local || respaldo;
}

/**
 * Lee un texto: primero del localStorage y, si no está, del respaldo.
 * @param {string} clave
 * @returns {Promise<string|null>}
 */
export async function leeCombo(clave) {
  const local = leeLocal(clave);
  if (local != null) return local;
  return leeTexto(clave);
}

/**
 * Estado del almacenamiento: lo que el usuario necesita saber cuando algo
 * falla (por ejemplo, que el proyecto no se puede guardar).
 * @returns {{local:boolean, respaldo:boolean}}
 */
export function estadoAlmacen() {
  let local = false;
  try {
    const k = '__cadence_prueba__';
    localStorage.setItem(k, '1');
    localStorage.removeItem(k);
    local = true;
  } catch {
    local = false;
  }
  return { local, respaldo: typeof indexedDB !== 'undefined' };
}
