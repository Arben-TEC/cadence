/**
 * Snap to Beat: la rejilla musical de la clase.
 *
 * Aquí vive solo la rejilla (qué intervalo corresponde a cada modo de compás y
 * cómo se redondea un tiempo a esa rejilla). El ajuste al vecino más cercano, con
 * sus límites, es el de utils.js; este módulo no lo repite.
 *
 * Módulo puro, sin dependencias del DOM.
 */

/** Intervalo, en segundos, entre marcas de la rejilla. null si no hay rejilla. */
export function getSnapInterval(bpm, timeSignature = '4/4', mode = 'beat') {
  if (!Number.isFinite(bpm) || bpm <= 0) return null;
  const beatSec = 60 / bpm;
  if (mode === 'free') return null;
  if (mode === 'beat') return beatSec;
  if (mode === 'half_beat') return beatSec / 2;
  if (mode === '2_beat') return beatSec * 2;
  if (mode === 'compas' || mode === 'measure') {
    const m = String(timeSignature).match(/^(\d+)\/(\d+)$/);
    const num = m ? parseInt(m[1], 10) : 4;
    return beatSec * num;
  }
  return beatSec;
}

/**
 * Ajusta t al múltiplo del intervalo de la rejilla más cercano.
 * @param {number} t segundos
 * @param {number} interval segundos entre marcas (0/null = sin ajuste)
 */
export function snapToGrid(t, interval) {
  if (!(interval > 0)) return t;
  const s = Math.round(t / interval) * interval;
  return Number.isFinite(s) ? s : t;
}

/**
 * Marcas de la rejilla entre `start` y `end`, ambos inclusive. Solo genera los
 * números: si la rejilla no se distingue en pantalla, el llamador no la pide.
 * @returns {number[]} tiempos en segundos
 */
export function getBeatGrid(start, end, interval) {
  if (!(interval > 0) || !Number.isFinite(start) || !Number.isFinite(end) || end < start) return [];
  const out = [];
  for (let t = Math.ceil(start / interval - 1e-6) * interval; t <= end + 1e-6; t += interval) {
    out.push(t === 0 ? 0 : t); // ceil() devuelve -0 y -0 !== 0 al comparar
  }
  return out;
}
