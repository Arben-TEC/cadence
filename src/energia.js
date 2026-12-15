// src/energia.js — la envolvente de energía del audio: dónde suena y dónde
// no suena nada.
//
// Al cargar un MP3, la app ya lo decodifica a mono 8 kHz para medir el BPM.
// Con esas mismas muestras se puede ver cómo de fuerte es la música en cada
// momento, que es justo lo que hace falta para diseñar una clase encima de un
// mix: poner el calentamiento donde entra la canción, el descanso donde se
// calma y el esfuerzo donde va el drop.
//
// Son funciones puras (sin DOM y sin canvas) para poder probarlas sin
// navegador.

/**
 * @typedef {Object} Envolvente
 * @property {number[]} valores  energía (0..1) de cada tramo
 * @property {number} paso       segundos que dura cada tramo
 * @property {number} dur        duración total cubierta (s)
 */

/**
 * Calcula la envolvente de energía: el volumen RMS de cada tramo del audio.
 *
 * @param {Float32Array} muestras audio mono
 * @param {number} fs frecuencia de muestreo
 * @param {{paso?:number}} [op] `paso` son los segundos de cada tramo (0,5 por defecto)
 * @returns {Envolvente|null} null si no hay audio
 */
export function calculaEnvolvente(muestras, fs, op = {}) {
  if (!muestras || !muestras.length || !fs) return null;
  const paso = Math.max(0.05, Number(op.paso) || 0.5);
  const porTramo = Math.max(1, Math.round(fs * paso));
  const n = Math.ceil(muestras.length / porTramo);
  const valores = new Array(n);
  let max = 0;
  for (let t = 0; t < n; t++) {
    const ini = t * porTramo;
    const fin = Math.min(muestras.length, ini + porTramo);
    let suma = 0;
    for (let i = ini; i < fin; i++) suma += muestras[i] * muestras[i];
    const rms = Math.sqrt(suma / Math.max(1, fin - ini));
    valores[t] = rms;
    if (rms > max) max = rms;
  }
  // Normalizado a 0..1: lo que importa es la forma, no el volumen absoluto
  // (que depende de cómo se grabó el mix).
  if (max > 0) for (let t = 0; t < n; t++) valores[t] = Math.min(1, valores[t] / max);
  return { valores, paso, dur: n * paso };
}

/**
 * Detecta los huecos: los tramos donde no suena (o suena muy flojo) el audio.
 *
 * Son los sitios donde cabe un descanso o un cambio de tema, y donde el
 * instructor no puede poner el esfuerzo porque no hay música que lo sostenga.
 *
 * @param {Envolvente} env
 * @param {{minDur?:number, factor?:number}} [op]
 *   minDur: segundos mínimos para darlo por hueco (2 por defecto)
 *   factor: por debajo de qué parte de la mediana se considera silencio (0,15)
 * @returns {Array<{t0:number,t1:number}>} los huecos, en orden
 */
export function detectaSilencios(env, op = {}) {
  if (!env || !env.valores || !env.valores.length) return [];
  const minDur = Number(op.minDur ?? 2);
  const factor = Number(op.factor ?? 0.15);
  const v = env.valores;

  // La mediana es el "nivel normal" de la canción: por debajo de una fracción
  // de la mediana, lo que suena es un hueco y no una parte tranquila.
  const sorted = [...v].sort((a, b) => a - b);
  const mediana = sorted[Math.floor(sorted.length / 2)] || 0;
  const umbral = mediana * factor;

  const huecos = [];
  let desde = -1;
  for (let t = 0; t < v.length; t++) {
    if (v[t] <= umbral) {
      if (desde < 0) desde = t;
    } else if (desde >= 0) {
      if ((t - desde) * env.paso >= minDur) {
        huecos.push({ t0: desde * env.paso, t1: t * env.paso });
      }
      desde = -1;
    }
  }
  if (desde >= 0 && (v.length - desde) * env.paso >= minDur) {
    huecos.push({ t0: desde * env.paso, t1: v.length * env.paso });
  }
  return huecos;
}
