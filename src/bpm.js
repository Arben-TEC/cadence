// bpm.js — estado del detector de BPM y consulta por tiempo.
//
// `bpmTrack.v` es un array de BPM (uno por tramo de `hop` segundos), que es lo que
// devuelve `detectarBpm()`. El resto de campos los usa ese detector: `token` para
// cancelar un análisis en curso, `hop`/`win` para la rejilla de tramos. Al cargar
// otro audio, `analyzeBpm()` pone `v = null`: mientras no haya análisis, `bpmAt()`
// devuelve 0 y la rejilla musical se apaga sola.

import { clamp } from './utils.js';

export const bpmTrack = { v: null, global: 0, busy: false, token: 0, hop: 4, win: 4 };

/** BPM estimado en el segundo `t` (0 si todavía no se ha analizado nada). */
export function bpmAt(t) {
  const v = bpmTrack.v;
  if (!v || !v.length) return 0;
  return v[clamp(Math.floor(t / bpmTrack.hop), 0, v.length - 1)] || 0;
}

/* ---- detección ---------------------------------------------------------- */

const FS = 8000;        // se analiza a 8 kHz: el tempo no vive en los agudos
const FPS = FS / 40;    // una trama de energía cada 40 muestras (200 tramas/s)
const BPM_MIN = 80;
const BPM_MAX = 180;

/** Retarda entre 80 y 180 BPM, en número de tramas de energía. */
function retardosValidos() {
  const lo = Math.floor((60 * FPS) / BPM_MAX);
  const hi = Math.ceil((60 * FPS) / BPM_MIN);
  return { lo, hi };
}

/**
 * Envolvente de energía y fuerza de ataque, que es lo que se autocorrelaciona.
 * Divide por la media local para que un pasaje más fuerte no dominated.
 */
function envolvente(d) {
  const w = 40;
  const n = Math.floor(d.length / w);
  const e = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let q = 0;
    for (let j = i * w; j < i * w + w; j++) q += d[j] * d[j];
    e[i] = Math.sqrt(q / w);
  }
  const cs = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) cs[i + 1] = cs[i] + e[i];
  const o = new Float32Array(n);
  for (let i = 1; i < n; i++) {
    const a = Math.max(0, i - 100), b = Math.min(n, i + 100);
    const m = (cs[b] - cs[a]) / (b - a);
    o[i] = Math.max(0, e[i] - e[i - 1]) / (m + 1e-4);
  }
  return { o, n };
}

/** Autocorrelación de la fuerza de ataque en [a,b) para un retardo L. */
function puntuar(o, a, b, L) {
  let v = 0, v2 = 0;
  for (let i = a; i < b - 2 * L; i++) { v += o[i] * o[i + L]; v2 += o[i] * o[i + 2 * L]; }
  return (v + 0.5 * v2) / Math.max(1, b - a - 2 * L);
}

/** Refina el retardo con interpolación parabólica: los retardos son enteros y eso
 *  solo da precisión de medio pulso, insuficiente para afinar el compás. */
function refinar(o, a, b, L) {
  const p = puntuar(o, a, b, L - 1), q = puntuar(o, a, b, L), r = puntuar(o, a, b, L + 1);
  const den = p - 2 * q + r;
  return L + (den ? (0.5 * (p - r)) / den : 0);
}

/**
 * El retardo con más correlación de todo el audio (el ancla del tempo).
 *
 * La trampa clásica de detectar el tempo está en las octavas: a 160 BPM, el pico
 * del pulso (retardo 75) y el de medio compás (150) valen prácticamente lo mismo
 * —medido: 14,336 contra 14,335—, así que gana el mayor retardo y la canción
 * acaba leída a 80 BPM, la mitad. Al revés que en un dancefloor: aquí se pedalea
 * rápido, así que en el empate gana el retardo más corto, que es el tempo real.
 *
 * @returns {number} retardo refinado, o 0 si no hay un pico claro
 */
function retardoGlobal(o, n) {
  const { lo, hi } = retardosValidos();
  if (n <= 2 * hi + 100) return 0;
  const sc = new Float64Array(hi + 2);
  let best = lo, sum = 0;
  for (let L = lo; L <= hi; L++) { sc[L] = puntuar(o, 0, n, L); sum += sc[L]; if (sc[L] > sc[best]) best = L; }
  const media = sum / (hi - lo + 1);
  if (sc[best] <= media * 1.2) return 0;
  // Octavas del pico (x2, x3 y x4): si puntúan casi igual, el tempo real es el más
  // rápido de la serie. Es el caso normal en música de cuatro tiempos.
  const margen = sc[best] * 0.98;
  for (const f of [2, 3, 4]) {
    const L = Math.round(best / f);
    if (L < 8 || L < lo) break;
    if (puntuar(o, 0, n, L) >= margen) return refinar(o, 0, n, L);
  }
  return refinar(o, 0, n, best);
}

/**
 * Mide el BPM en el entorno de cada punto y lo mantiene hasta el siguiente.
 *
 * Cada punto se mide una vez, en una ventana ancha (±4 s por defecto): al no
 * haber un tramo de al lado con el que promediar, se mira todo lo que hay a su
 * alrededor. El tempo de un punto vale desde él hasta el siguiente punto; el
 * último manda hasta el final de la clase. Antes del primer punto no se mide
 * nada: sin puntos no hay dónde colocar la rejilla.
 *
 * Un punto que cae FUERA del audio (una clase de 45 min con un mix de 8) no se
 * mide: no hay nada que medir ahí. Antes eso devolvía 0 como si no hubiera pulso,
 * y la app avisaba de "sin pulso claro" cuando lo cierto es que ahí no hay
 * canción.
 *
 * @param {number[]} anclas tiempos (s) de los puntos, ya ordenados y sin repetir
 * @param {number[]} v array de salida, a rellenar
 * @param {(a:number,b:number)=>number} medir el retardo más puntuado en [a,b)
 * @param {number} hop segundos por tramo
 * @param {number} K número de tramos
 * @param {number} nFrames número de tramas de energía del audio
 * @param {number} wAncla ancho de la ventana de medida, en segundos
 * @returns {{v:number[], fuera:number}} los tramos y cuántos puntos quedan fuera del audio
 */
function medirPorAnclas(anclas, v, medir, hop, K, nFrames, wAncla) {
  let fuera = 0;
  for (let m = 0; m < anclas.length; m++) {
    const ct = anclas[m];
    const a = Math.max(0, Math.round((ct - wAncla / 2) * FPS));
    const b = Math.min(nFrames, Math.round((ct + wAncla / 2) * FPS));
    // Menos de medio compás medible: el punto cae donde no hay audio.
    if (b - a < (FPS * 60) / 180) { fuera++; continue; }
    const bpm = medir(a, b);
    if (!bpm) continue;
    const desde = Math.floor(ct / hop);
    const hasta = m + 1 < anclas.length ? Math.max(desde + 1, Math.floor(anclas[m + 1] / hop)) : K;
    for (let k = desde; k < Math.min(K, hasta); k++) v[k] = bpm;
  }
  return { v, fuera };
}

/**
 * Detecta el BPM por tramos.
 *
 * El truco importante es que NO se busca el tempo en cada tramo por separado: cada
 * tramo se descifra por separado y se elige el retardo que más puntúa entre 80 y
 * 180 BPM, pero en una canción los picos van y vienen (entrada, drop, coro) y cada
 * tramo se va a un lado: 128, 160, 128, 182… Eso es lo que se veía en pantalla, un
 * BPM que bailaba sin sentido. Aquí primero se calcula UN tempo global con toda la
 * canción, y cada tramo solo busca cerca de ese tempo (±4 %). Como mucho se cuela
 * un tempo que cambia de verdad, y nunca un salto de una octava.
 *
 * Con `anclas` solo se mide lo que de verdad importa: el trozo de audio que hay
 * alrededor de cada punto de la gráfica. Un punto se pone cuando cambia el ritmo o
 * el esfuerzo, así que es justo donde la rejilla tiene que ser correcta; en medio
 * de dos puntos no hay nada que colocar y cualquier valor es ruido. El tempo de
 * cada punto se mantiene hasta el siguiente (el último, hasta el final de la clase)
 * y antes del primer punto no se detecta nada: sin puntos no hay rejilla que
 * colocar. El tempo global de toda la canción se sigue calculando igual, pero solo
 * como referencia para que la medida de cada punto no se vaya a una octava.
 *
 * @param {Float32Array} muestras audio mono
 * @param {number} fs frecuencia de muestreo de esas muestras
 * @param {{hop?:number, win?:number, anclas?:number[]}} [op]
 * @returns {{v:number[], global:number}} BPM por tramo y el global (0 si no hay)
 */
export function detectarBpm(muestras, fs, op = {}) {
  const hop = op.hop ?? bpmTrack.hop;
  const win = op.win ?? bpmTrack.win;
  // se promedia a 8 kHz (o a lo que venga si ya es más lento)
  const paso = Math.max(1, Math.round(fs / FS));
  const fsFinal = fs / paso;
  if (paso > 1) {
    const n2 = Math.floor(muestras.length / paso);
    const d = new Float32Array(n2);
    for (let i = 0; i < n2; i++) { let q = 0; for (let j = 0; j < paso; j++) q += muestras[i * paso + j]; d[i] = q / paso; }
    muestras = d;
  }
  const { o, n } = envolvente(muestras);
  const global = retardoGlobal(o, n);
  // Los tramos van por SEGUNDOS de audio, no por muestras: length / (fs * hop).
  const K = Math.ceil(muestras.length / (fsFinal * hop)) + 1;
  const anclas = Array.isArray(op.anclas)
    ? [...new Set(op.anclas.filter((t) => Number.isFinite(t) && t >= 0).map((t) => Math.round(t)))].sort((a, b) => a - b)
    : null;

  if (anclas) {
    // El tempo global NO es la puerta de entrada: es solo una referencia. Una
    // canción puede no tener un pico global claro (una entrada suave, una ballad,
    // un minuto de percusión que no manda) y aun así cada punto tener un pulso
    // perfectamente detectable a su alrededor. Medir sin esperar al global es
    // justamente lo que arregla las clases en las que antes salía "no se pudo
    // detectar el BPM" con el gráfico lleno de puntos y el audio sonando.
    const { lo, hi } = retardosValidos();
    const v = new Array(K).fill(0);
    // retardoGlobal devuelve el retardo en tramas; el BPM es su inverso.
    const gBpm = global ? Math.round((60 * FPS) / global) : 0;
    if (global) {
      // Con referencia: se busca cerca del tempo de la canción, que evita el salto
      // de octavas (a 160, el pico de medio compás puntúa casi igual que el del pulso).
      const lmin = Math.max(lo, Math.floor(global * 0.96));
      const lmax = Math.min(hi, Math.ceil(global * 1.04));
      const medir = (a, b) => {
        if (b - a <= 2 * lmax + 50) return 0;
        let best = lmin, bv = -1;
        for (let L = lmin; L <= lmax; L++) { const s = puntuar(o, a, b, L); if (s > bv) { bv = s; best = L; } }
        return Math.round((60 * FPS) / refinar(o, a, b, best));
      };
      return { ...medirPorAnclas(anclas, v, medir, hop, K, n, op.winAncla ?? 8), global: gBpm };
    }
    // Sin referencia: cada punto se busca libre en todo el rango 80–180 BPM. Aquí
    // sí puede aparecer el salto de octava, pero es preferible a no dar nada:
    // un tempo a la mitad es un acierto; un 0 es una rejilla apagada.
    const medirLibre = (a, b) => {
      if (b - a <= 2 * hi + 50) return 0;
      let best = lo, bv = -1, suma = 0;
      for (let L = lo; L <= hi; L++) { const s = puntuar(o, a, b, L); suma += s; if (s > bv) { bv = s; best = L; } }
      // Sin referencia no hay con qué comparar: se exige que el pico destaque sobre
      // la MEDIA real de todos los retardos (no el pico dividido por su cantidad,
      // que salía siempre por debajo del umbral y no rechazaba nunca). Un 0 es
      // mejor que un tempo inventado.
      const media = suma / Math.max(1, hi - lo + 1);
      if (bv <= media * 1.15) return 0;
      return Math.round((60 * FPS) / refinar(o, a, b, best));
    };
    return { ...medirPorAnclas(anclas, v, medirLibre, hop, K, n, op.winAncla ?? 8), global: 0 };
  }

  if (!global) return { v: new Array(K).fill(0), global: 0 };

  const gBpm = (60 * FPS) / global;
  const { lo, hi } = retardosValidos();
  const lmin = Math.max(lo, Math.floor(global * 0.96));
  const lmax = Math.min(hi, Math.ceil(global * 1.04));
  const v = new Array(K).fill(0);

  for (let k = 0; k < K; k++) {
    const ct = k * hop;
    const a = Math.max(0, Math.round(ct * FPS - (win / 2) * FPS));
    const b = Math.min(n, Math.round((ct + win / 2) * FPS));
    if (b - a <= 2 * lmax + 50) continue;
    let best = lmin, bv = -1;
    for (let L = lmin; L <= lmax; L++) { const s = puntuar(o, a, b, L); if (s > bv) { bv = s; best = L; } }
    v[k] = Math.round((60 * FPS) / refinar(o, a, b, best));
  }
  // Huecos: se hereda del tramo anterior y, al principio, del global.
  let last = Math.round(gBpm);
  for (let k = 0; k < K; k++) { if (v[k]) last = v[k]; else v[k] = last; }
  for (let k = K - 1, nx = 0; k >= 0; k--) { if (v[k] && !nx) nx = v[k]; if (!v[k]) v[k] = nx; }
  return { v, global: gBpm };
}