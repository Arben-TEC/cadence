// src/sesiones.js — el historial de clases impartidas.
//
// Las grandes herramientas de indoor (BestCycling y compañía) no solo dibujan
// la clase: guardan **la carga de trabajo** que el instructor ha hecho en la
// semana. Eso es lo que convierte una app de dibujo en una herramienta de
// trabajo.
//
// Aquí se guarda una entrada por cada clase terminada: cuánto duró, qué
// esfuerzo hubo, cuántas calorías y qué TSS dio. Con eso se responde a las
// tres preguntas que un instructor se hace: "cuánto he hecho esta semana", "en
// qué día me he saltado el entrenamiento" y "cuánto me estoy recuperando".
//
// Módulo puro (sin DOM) para poder probarlo en Node.

/** Clave del almacenamiento donde vive el historial. */
export const SESIONES_KEY = 'spinning.sesiones.v1';

/**
 * Normaliza una entrada del historial: numeros finitos, fechas ISO y textos
 * recortados. Nunca lanza: un registro corrupto se salta, no rompe la app.
 * @param {object} raw
 * @returns {object|null} null si no sirve
 */
export function normalizaSesion(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const duracion = Number(raw.duracion);
  if (!Number.isFinite(duracion) || duracion <= 0) return null;
  const fecha = typeof raw.fecha === 'string' && raw.fecha ? raw.fecha : new Date().toISOString();
  const d = new Date(fecha);
  if (Number.isNaN(d.getTime())) return null;
  return {
    id: String(raw.id || `${d.getTime()}-${Math.random().toString(36).slice(2, 8)}`),
    nombre: String(raw.nombre || 'Clase sin título').slice(0, 80),
    duracion: Math.round(duracion),
    avg: Math.round(clampNum(raw.avg, 0, 100)),
    max: Math.round(clampNum(raw.max, 0, 100)),
    tss: Math.round(clampNum(raw.tss, 0, 2000)),
    kcal: Math.round(clampNum(raw.kcal, 0, 5000)),
    fecha: d.toISOString(),
  };
}

function clampNum(v, lo, hi) {
  const n = Number(v);
  if (!Number.isFinite(n)) return lo;
  return Math.min(hi, Math.max(lo, n));
}

/**
 * Normaliza una lista de sesiones: quita las corruptas y las ordena de más
 * reciente a más antigua.
 * @param {any} lista
 * @returns {object[]}
 */
export function normalizaSesiones(lista) {
  if (!Array.isArray(lista)) return [];
  const out = [];
  for (const raw of lista) {
    const s = normalizaSesion(raw);
    if (s) out.push(s);
  }
  out.sort((a, b) => new Date(b.fecha) - new Date(a.fecha));
  return out;
}

/**
 * Añade una sesión al historial, sin duplicados (misma id) y con un tope de
 * entradas para que no crezca sin límite.
 * @param {object[]} lista
 * @param {object} sesion
 * @param {number} [maximo=400]
 * @returns {object[]} la lista nueva
 */
export function agregaSesion(lista, sesion, maximo = 400) {
  const s = normalizaSesion(sesion);
  const base = normalizaSesiones(lista);
  if (!s) return base;
  const sinDuplicados = base.filter((x) => x.id !== s.id);
  sinDuplicados.push(s);
  sinDuplicados.sort((a, b) => new Date(b.fecha) - new Date(a.fecha));
  return sinDuplicados.slice(0, Math.max(1, maximo));
}

/**
 * Quita una sesión por su id.
 * @param {object[]} lista
 * @param {string} id
 * @returns {object[]}
 */
export function quitaSesion(lista, id) {
  return normalizaSesiones(lista).filter((s) => s.id !== id);
}

/**
 * Totales del historial.
 * @param {object[]} lista
 * @returns {{sesiones:number,minutos:number,tss:number,kcal:number,mejorTss:number}}
 */
export function totalesSesiones(lista) {
  const l = normalizaSesiones(lista);
  let minutos = 0;
  let tss = 0;
  let kcal = 0;
  let mejorTss = 0;
  for (const s of l) {
    minutos += s.duracion / 60;
    tss += s.tss;
    kcal += s.kcal;
    if (s.tss > mejorTss) mejorTss = s.tss;
  }
  return {
    sesiones: l.length,
    minutos: Math.round(minutos),
    tss: Math.round(tss),
    kcal: Math.round(kcal),
    mejorTss: Math.round(mejorTss),
  };
}

/**
 * Lunes de la semana a la que pertenece una fecha (hora local).
 * @param {Date} d
 * @returns {Date}
 */
function inicioSemana(d) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dia = x.getDay(); // 0 = domingo
  const delta = dia === 0 ? -6 : 1 - dia;
  x.setDate(x.getDate() + delta);
  return x;
}

/** Clave de día local (aaaammdd) para agrupar. */
function claveDia(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`;
}

/**
 * Reparto por semana (de lunes a domingo) de las últimas `semanas` semanas.
 * @param {object[]} lista
 * @param {number} [semanas=8]
 * @param {Date} [hoy] para poder probarlo sin depender del día real
 * @returns {Array<{clave:string, etiqueta:string, desde:number, sesiones:number, minutos:number, tss:number, kcal:number}>}
 */
export function resumenSemanal(lista, semanas = 8, hoy = new Date()) {
  const l = normalizaSesiones(lista);
  const n = Math.max(1, Math.round(semanas));
  const lunes = inicioSemana(hoy);
  const salida = [];
  for (let k = n - 1; k >= 0; k--) {
    const desde = new Date(lunes);
    desde.setDate(lunes.getDate() - k * 7);
    const hasta = new Date(desde);
    hasta.setDate(desde.getDate() + 7);
    const deEsa = l.filter((s) => {
      const t = new Date(s.fecha);
      return t >= desde && t < hasta;
    });
    const p = (x) => String(x).padStart(2, '0');
    salida.push({
      clave: claveDia(desde),
      etiqueta: `${p(desde.getDate())}/${p(desde.getMonth() + 1)}`,
      desde: desde.getTime(),
      sesiones: deEsa.length,
      minutos: Math.round(deEsa.reduce((a, s) => a + s.duracion / 60, 0)),
      tss: Math.round(deEsa.reduce((a, s) => a + s.tss, 0)),
      kcal: Math.round(deEsa.reduce((a, s) => a + s.kcal, 0)),
    });
  }
  return salida;
}

/**
 * Racha de días consecutivos con al menos una clase.
 * @param {object[]} lista
 * @param {Date} [hoy]
 * @returns {{actual:number, mejor:number}}
 */
export function rachaSesiones(lista, hoy = new Date()) {
  const l = normalizaSesiones(lista);
  if (!l.length) return { actual: 0, mejor: 0 };
  const dias = new Set(l.map((s) => claveDia(new Date(s.fecha))));
  // La racha cuenta hacia atrás desde hoy; si hoy no hay clase pero sí ayer,
  // la racha sigue viva (todavía se puede hacer la de hoy).
  const cursor = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  if (!dias.has(claveDia(cursor))) cursor.setDate(cursor.getDate() - 1);
  let actual = 0;
  while (dias.has(claveDia(cursor))) {
    actual++;
    cursor.setDate(cursor.getDate() - 1);
  }
  // La mejor racha: se recorren los días ordenados y se buscan tramos seguidos.
  const ordenados = [...dias].sort();
  let mejor = 0;
  let run = 0;
  let prev = null;
  for (const k of ordenados) {
    const d = new Date(
      Number(k.slice(0, 4)),
      Number(k.slice(4, 6)) - 1,
      Number(k.slice(6, 8))
    );
    if (prev) {
      const esperado = new Date(prev);
      esperado.setDate(prev.getDate() + 1);
      run = claveDia(esperado) === k ? run + 1 : 1;
    } else {
      run = 1;
    }
    if (run > mejor) mejor = run;
    prev = d;
  }
  return { actual, mejor };
}

/**
 * Un texto corto para el panel: lo que el instructor quiere ver de un vistazo.
 * @param {object[]} lista
 * @param {Date} [hoy]
 * @returns {string}
 */
export function fraseCarga(lista, hoy = new Date()) {
  const semanas = resumenSemanal(lista, 1, hoy)[0];
  const r = rachaSesiones(lista, hoy);
  const partes = [];
  if (semanas.sesiones) {
    partes.push(
      `${semanas.sesiones} ${semanas.sesiones === 1 ? 'clase' : 'clases'} esta semana · ${semanas.minutos} min`
    );
  } else {
    partes.push('Todavía no hay clases registradas esta semana');
  }
  if (r.actual > 1) partes.push(`racha de ${r.actual} días`);
  return partes.join(' · ');
}
