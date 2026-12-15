// src/transferencia.js — las clases viajan del PC al móvil por la wifi.
//
// El PC ya no tiene que exportar un .cadence y pasarlo a mano: publica su
// biblioteca en la red local y la app del móvil la encuentra sola. Aquí viven
// las dos mitades:
//
//   · el PC publica (publicarBibliotecaEnRed), llamado al arrancar y cada vez
//     que se guarda una clase;
//   · el móvil busca (buscarPc), pide la lista (listaDelPc) y se trae las clases
//     (descargarDelPc).
//
// En el navegador y en el móvil no hay puente `window.cadence`, así que publicar
// no hace nada. Buscar solo funciona dentro de la APK: el descubrimiento por UDP
// lo hace un plugin nativo (DescubrirPc).

import { listarBiblioteca, leerBiblioteca, leerIndice } from './biblioteca.js';

/* ------------------------------------------------------------------ */
/* PC: publicar la biblioteca para el móvil                            */
/* ------------------------------------------------------------------ */

/** La publicación se hace de una en una: guardar dos clases seguidas no debe
 *  mandar dos listas a la vez ni copiar el mismo archivo dos veces. */
let colaPublicar = Promise.resolve();

/**
 * Copia la lista y los .cadence de la biblioteca a la carpeta que sirve el
 * proceso nativo (Tauri en el escritorio; Electron sigue compatible). Es
 * idempotente: los archivos que ya están no se vuelven a mandar.
 * @returns {Promise<{ok:boolean, total?:number, motivo?:string}>}
 */
export function publicarBibliotecaEnRed() {
  colaPublicar = colaPublicar.then(publicarAhora).catch(() => ({ ok: false }));
  return colaPublicar;
}

async function publicarAhora() {
  const puente = globalThis.cadence;
  if (!puente?.compartirIndice) return { ok: false, motivo: 'solo-escritorio' };

  const indice = new Map((await leerIndice()).map((e) => [e.id, e]));
  const nombres = await listarBiblioteca();
  const entradas = nombres.map((archivo) => {
    const id = idDeArchivo(archivo);
    const e = indice.get(id);
    return {
      id,
      archivo,
      nombre: e?.nombre || archivo.replace(/\.cadence$/i, ''),
      cancion: e?.cancion || '',
      duracion: e?.duracion || 0,
      puntos: e?.puntos || 0,
      fecha: e?.fecha || 0,
      // Si el índice no lo sabe, un tamaño 0 hace que el PC mande el archivo.
      tamano: e?.tamano || 0,
      conAudio: e ? !!e.conAudio : true,
    };
  });

  const res = await puente.compartirIndice(entradas);
  if (!res?.ok) return { ok: false, motivo: 'sin-servidor' };

  for (const archivo of res.necesita || []) {
    const file = await leerBiblioteca(archivo);
    if (!file) continue;
    const bytes = new Uint8Array(await file.arrayBuffer());
    await puente.compartirArchivo(archivo, bytes);
  }
  return { ok: true, total: entradas.length };
}

function idDeArchivo(nombre) {
  return 'f' + nombre.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
}

/* ------------------------------------------------------------------ */
/* móvil: encontrar el PC y traerse las clases                         */
/* ------------------------------------------------------------------ */

/** El plugin nativo que manda el UDP de descubrimiento. */
function pluginDescubrir() {
  return globalThis.Capacitor?.Plugins?.DescubrirPc || null;
}

/** ¿Se puede buscar un PC desde aquí? */
export function puedeTraerDelPc() {
  return !!pluginDescubrir();
}

/**
 * Busca el Cadence del ordenador en la misma wifi.
 * @returns {Promise<{ok:boolean, pc?:{ip:string,puerto:number,token:string,equipo:string}, error?:string}>}
 */
export async function buscarPc() {
  const plugin = pluginDescubrir();
  if (!plugin) {
    return {
      ok: false,
      error: 'Traer clases del PC solo está disponible en la app del móvil.',
    };
  }
  let r;
  try {
    r = await plugin.buscar();
  } catch (err) {
    return { ok: false, error: mensajeDeError(err) };
  }
  let info;
  try {
    info = JSON.parse(r?.respuesta || '{}');
  } catch {
    return { ok: false, error: 'El PC contestó algo que Cadence no entiende.' };
  }
  if (!r?.ip || !info?.puerto) {
    return { ok: false, error: 'El PC contestó, pero no dijo dónde están las clases.' };
  }
  return {
    ok: true,
    pc: {
      ip: r.ip,
      puerto: Number(info.puerto),
      token: String(info.token || ''),
      equipo: String(info.equipo || 'PC'),
    },
  };
}

/** Dirección del servidor del PC, con el token de esta sesión. */
function urlPc(pc, ruta) {
  const token = encodeURIComponent(pc.token || '');
  return `http://${pc.ip}:${pc.puerto}${ruta}${ruta.includes('?') ? '&' : '?'}token=${token}`;
}

/**
 * Conecta con un PC cuya dirección ha escrito el usuario (por ejemplo
 * "192.168.1.20"). Sirve cuando el descubrimiento automático no funciona
 * por el firewall o la red.
 * @param {string} direccion
 */
export async function conectarDireccion(direccion) {
  const base = normalizaDireccion(direccion);
  if (!base) {
    return { ok: false, error: 'Escribe la dirección del PC, por ejemplo 192.168.1.20' };
  }
  let res;
  try {
    res = await conTiempo((signal) => fetch(base + '/ping', { cache: 'no-store', signal }), 6000);
  } catch (err) {
    return { ok: false, error: mensajeManual(err, base) };
  }
  if (!res.ok) {
    return { ok: false, error: `Ese PC no contestó como Cadence (código ${res.status}).` };
  }
  let info;
  try {
    info = await res.json();
  } catch {
    return { ok: false, error: 'Ese PC contestó, pero no parece Cadence.' };
  }
  if (info?.app !== 'cadence' || !info?.token) {
    return { ok: false, error: 'Ahí no hay un Cadence compartiendo clases.' };
  }
  const url = new URL(base);
  return {
    ok: true,
    pc: {
      ip: url.hostname,
      puerto: Number(info.puerto) || Number(url.port) || 47812,
      token: String(info.token),
      equipo: String(info.equipo || url.hostname),
    },
  };
}

function normalizaDireccion(texto) {
  let t = String(texto || '').trim();
  if (!t) return null;
  // "192.168.1.5 47812" o "192.168.1.5:47812"
  t = t.replace(/\s+/g, ':');
  if (!/^[a-z]+:\/\//i.test(t)) t = 'http://' + t;
  let url;
  try {
    url = new URL(t);
  } catch {
    return null;
  }
  if (!url.port) url.port = '47812';
  // Quitamos rutas accidentales; el token va aparte.
  url.pathname = '';
  url.search = '';
  url.hash = '';
  return url.toString().replace(/\/$/, '');
}

function mensajeManual(err, base) {
  const texto = String(err?.message || err || '');
  if (/abort/i.test(texto)) {
    return `El PC no contestó en ${base}. Comprueba la IP, que Cadence esté abierto en el PC y que el firewall lo permita.`;
  }
  if (/network|fetch|failed|conectar|load/i.test(texto)) {
    return `No se pudo conectar con ${base}. Comprueba la IP, la wifi y el firewall de Windows.`;
  }
  return texto || `No se pudo conectar con ${base}.`;
}

/** Pide al PC la lista de clases publicadas. */
export async function listaDelPc(pc) {
  let res;
  try {
    res = await conTiempo(
      (signal) => fetch(urlPc(pc, '/lista'), { cache: 'no-store', signal }),
      12000
    );
  } catch (err) {
    return { ok: false, error: mensajeDeError(err) };
  }
  if (!res.ok) {
    return { ok: false, error: 'El PC no dejó ver sus clases (código ' + res.status + ').' };
  }
  let datos;
  try {
    datos = await res.json();
  } catch {
    return { ok: false, error: 'El PC mandó una lista que Cadence no entiende.' };
  }
  const clases = Array.isArray(datos?.clases) ? datos.clases : [];
  return { ok: true, equipo: datos?.equipo || pc.equipo, clases };
}

/**
 * Se trae un .cadence del PC.
 * @returns {Promise<{ok:boolean, blob?:Blob, error?:string}>}
 */
export async function descargarDelPc(pc, archivo) {
  let res;
  try {
    res = await conTiempo(
      (signal) => fetch(urlPc(pc, '/clase/' + encodeURIComponent(archivo)), {
        cache: 'no-store',
        signal,
      }),
      120000
    );
  } catch (err) {
    return { ok: false, error: mensajeDeError(err) };
  }
  if (!res.ok) {
    return { ok: false, error: `El PC no pudo mandar «${archivo}» (código ${res.status}).` };
  }
  const blob = await res.blob();
  if (!blob.size) return { ok: false, error: `«${archivo}» llegó vacío.` };
  return { ok: true, blob };
}

/** Un fetch con límite de tiempo; sin esto, un PC apagado deja la app colgada. */
async function conTiempo(fn, ms) {
  const control = new AbortController();
  const reloj = setTimeout(() => control.abort(), ms);
  try {
    return await fn(control.signal);
  } finally {
    clearTimeout(reloj);
  }
}

/** Traduce los fallos de red a algo que se pueda leer en pantalla. */
function mensajeDeError(err) {
  const texto = String(err?.message || err || '');
  if (/abort/i.test(texto)) {
    return 'El PC tardó demasiado en contestar. Comprueba que sigue abierto y en la misma wifi.';
  }
  if (/no se encontr|not found|reject/i.test(texto)) {
    return 'No se encontró ningún PC con Cadence. Enciéndelo, abre Cadence y que los dos estén en la misma wifi.';
  }
  if (/network|fetch|failed|conectar/i.test(texto)) {
    return 'No se pudo conectar con el PC. Comprueba la wifi y que Cadence siga abierto.';
  }
  return texto || 'No se pudo hablar con el PC.';
}
