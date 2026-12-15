// src/autoenergia.js — la montaña generada a partir de la música.
//
// Es la función que hace que Cadence compita de verdad con las herramientas
// de las grandes marcas: en vez de que el instructor dibuje la clase a ciegas
// sobre un lienzo en blanco, se **analiza el MP3 que ya ha elegido** y se
// propone un perfil que sigue la energía real de la canción.
//
// Lo que se usa es la envolvente de energía que ya se calcula al cargar el
// audio (src/energia.js): el volumen RMS de cada medio segundo. Con ella se
// sabe dónde entra el drop, dónde se calma la música y dónde hay un hueco
// silencioso (el sitio natural para un descanso o un cambio de tema).
//
// Módulo puro (sin DOM y sin canvas) para poder probarlo en Node.

import { clamp, normalizePoints } from './utils.js';
import { detectaSilencios } from './energia.js';

/**
 * Percentil de una lista ya ordenada.
 * @param {number[]} ordenados
 * @param {number} p entre 0 y 1
 */
function autoPercentil(ordenados, p) {
  if (!ordenados.length) return 0;
  const k = clamp(p, 0, 1) * (ordenados.length - 1);
  const lo = Math.floor(k);
  const hi = Math.ceil(k);
  if (lo === hi) return ordenados[lo];
  return ordenados[lo] + (ordenados[hi] - ordenados[lo]) * (k - lo);
}

/**
 * Media móvil de una serie. Quita los dientes: el RMS de medio segundo sube y
 * baja con cada golpe de bombo, y sin suavizar la montaña generada sería una
 * escalera de ruido en vez de una curva.
 * @param {number[]} serie
 * @param {number} ancho en muestras (0 = sin suavizar)
 */
function autoMediaMovil(serie, ancho) {
  const n = ancho | 0;
  if (n < 2 || serie.length < 2) return serie.slice();
  const mitad = Math.floor(n / 2);
  const out = new Array(serie.length);
  for (let i = 0; i < serie.length; i++) {
    let suma = 0;
    let cuenta = 0;
    for (let k = i - mitad; k <= i + mitad; k++) {
      if (k < 0 || k >= serie.length) continue;
      suma += serie[k];
      cuenta++;
    }
    out[i] = cuenta ? suma / cuenta : serie[i];
  }
  return out;
}

/**
 * Zona de intensidad de un valor (0..100), solo para saber si el nivel ha
 * cambiado de zona aunque el cambio sea pequeño.
 * @param {number} i
 */
function autoZona(i) {
  return Math.min(4, Math.floor(clamp(i, 0, 100) / 20));
}

/**
 * Resumen de lo que se ha encontrado en el audio: sirve para explicar al
 * instructor qué ha hecho la app con su canción.
 *
 * @param {object} env envolvente (ver src/energia.js)
 * @returns {{media:number, pico:number, picoEn:number, huecos:Array, silencio:number}}
 */
export function resumenEnergia(env) {
  const out = { media: 0, pico: 0, picoEn: 0, huecos: [], silencio: 0 };
  if (!env || !Array.isArray(env.valores) || !env.valores.length) return out;
  const v = env.valores;
  let suma = 0;
  let pico = 0;
  let picoIdx = 0;
  for (let i = 0; i < v.length; i++) {
    suma += v[i];
    if (v[i] > pico) {
      pico = v[i];
      picoIdx = i;
    }
  }
  out.media = suma / v.length;
  out.pico = pico;
  out.picoEn = picoIdx * (env.paso || 0.5);
  out.huecos = detectaSilencios(env);
  for (const h of out.huecos) out.silencio += Math.max(0, h.t1 - h.t0);
  return out;
}

/**
 * Genera un perfil de intensidad a partir de la envolvente de energía del
 * audio.
 *
 * Cómo funciona:
 *  1. Normaliza la energía con **percentiles** (5 % y 95 %) en vez de con el
 *     mínimo y el máximo: un solo sample a tope (un golpe de batería) no debe
 *     aplastar toda la curva.
 *  2. Suaviza con una media móvil: la montaña sale con curvas, no con dientes.
 *  3. Muestrea cada `paso` segundos y traduce energía → intensidad entre `min`
 *     y `max`. Un `gamma` > 1 destaca los picos y hunde los trozos tranquilos.
 *  4. Donde hay **silencio**, la intensidad cae al mínimo: es donde cabe un
 *     descanso, y es justo donde no hay música que sostenga el esfuerzo.
 *  5. Solo emite un punto cuando el nivel cambia de verdad (o cambia de zona):
 *     una clase de 45 min no puede tener 500 puntos.
 *
 * @param {object} env envolvente de energía (src/energia.js)
 * @param {number} duracion duración de la clase en segundos
 * @param {object} [opts]
 * @param {number} [opts.min=25] intensidad mínima
 * @param {number} [opts.max=85] intensidad máxima
 * @param {number} [opts.paso=10] segundos entre muestras
 * @param {number} [opts.suavizar=4] anchura de la media móvil (en muestras)
 * @param {number} [opts.gamma=1] >1 destaca los picos
 * @param {number} [opts.delta=4] diferencia mínima para emitir un punto
 * @param {number} [opts.maxPuntos=120] tope de puntos del perfil
 * @param {boolean} [opts.bloques=false] cuantiza a los niveles de zona
 * @returns {Array<{t:number,i:number,note:string,c:number}>}
 */
export function perfilDesdeEnergia(env, duracion, opts = {}) {
  const dur = Math.max(0, Number(duracion) || 0);
  if (!env || !Array.isArray(env.valores) || !env.valores.length || dur <= 0) return [];

  const pasoEnv = Number(env.paso) || 0.5;
  const v = env.valores;

  // 1. Normalización robusta por percentiles.
  const ordenados = [...v].sort((a, b) => a - b);
  const bajo = autoPercentil(ordenados, 0.05);
  const alto = autoPercentil(ordenados, 0.95);
  const rango = alto - bajo;
  // Si la energía es plana (un audio constante, o una envolvente degenerada) no
  // hay forma de distinguir un momento de otro: se pone en el medio del
  // recorrido en vez de en el mínimo, que sería castigar una clase entera.
  const norm =
    rango < 1e-9
      ? v.map(() => 0.5)
      : v.map((x) => clamp((x - bajo) / rango, 0, 1));

  // 2. Suavizado.
  const serie = autoMediaMovil(norm, clamp(Number(opts.suavizar ?? 4), 0, 60));

  // 3. Huecos de silencio: donde no hay música, no hay esfuerzo.
  const huecos = detectaSilencios(env);
  const enSilencio = (t) => huecos.some((h) => t >= h.t0 && t <= h.t1);

  const min = clamp(Number(opts.min ?? 25), 0, 100);
  const max = clamp(Number(opts.max ?? 85), 0, 100);
  const gamma = clamp(Number(opts.gamma ?? 1), 0.3, 4);
  const bloques = !!opts.bloques;

  // 4. Muestreo.
  let paso = Math.max(1, Number(opts.paso) || 10);
  const maxPuntos = Math.max(4, Math.round(Number(opts.maxPuntos) || 120));
  // Si con este paso saldrían demasiados puntos, se ensancha el paso.
  const estimado = Math.ceil(dur / paso) + 1;
  if (estimado > maxPuntos * 2) paso = dur / maxPuntos;

  const muestras = [];
  const nMuestras = Math.max(2, Math.ceil(dur / paso) + 1);
  for (let k = 0; k < nMuestras; k++) {
    const t = Math.min(dur, k * paso);
    const idx = Math.min(serie.length - 1, Math.max(0, Math.floor(t / pasoEnv)));
    let e = serie[idx];
    if (enSilencio(t)) e = 0;
    const curva = Math.pow(clamp(e, 0, 1), gamma);
    let i = min + (max - min) * curva;
    if (bloques) i = Math.round(i / 20) * 20;
    muestras.push({ t, i: Math.round(clamp(i, 0, 100) * 10) / 10 });
  }
  // El último punto cae exactamente en el final de la clase.
  if (muestras[muestras.length - 1].t < dur) {
    muestras.push({ ...muestras[muestras.length - 1], t: dur });
  }

  // 5. Solo se emiten los cambios que importan.
  const delta = clamp(Number(opts.delta ?? 4), 0, 50);
  const puntos = [];
  let ultimo = null;
  for (const m of muestras) {
    const cambia =
      ultimo === null ||
      Math.abs(m.i - ultimo.i) >= delta ||
      autoZona(m.i) !== autoZona(ultimo.i);
    if (cambia) {
      puntos.push({ t: m.t, i: m.i });
      ultimo = m;
    }
  }
  if (!puntos.length) puntos.push({ t: 0, i: muestras[0].i });
  if (puntos[0].t > 0.01) puntos.unshift({ t: 0, i: puntos[0].i });
  const ultimoPunto = puntos[puntos.length - 1];
  if (ultimoPunto.t < dur - 0.01) puntos.push({ t: dur, i: ultimoPunto.i });

  return normalizePoints(puntos).map((p) => ({ t: p.t, i: p.i, note: '', c: 0 }));
}

/**
 * Texto que explica qué se ha hecho con la música, para el instructor.
 * @param {object} env
 * @param {Array} puntos
 * @param {object} [opts]
 * @returns {string}
 */
export function describeAuto(env, puntos, opts = {}) {
  const r = resumenEnergia(env);
  const min = clamp(Number(opts.min ?? 25), 0, 100);
  const max = clamp(Number(opts.max ?? 85), 0, 100);
  const trozos = [];
  if (r.huecos.length) {
    const total = Math.round(r.silencio);
    trozos.push(`${r.huecos.length} ${r.huecos.length === 1 ? 'hueco' : 'huecos'} de silencio (${total} s) puestos a nivel bajo`);
  }
  if (r.picoEn > 0) {
    trozos.push(`el punto más fuerte cae en ${Math.floor(r.picoEn / 60)}:${String(Math.round(r.picoEn % 60)).padStart(2, '0')}`);
  }
  trozos.push(`intensidad entre ${Math.round(min)} % y ${Math.round(max)} %`);
  return `${puntos.length} puntos · ${trozos.join(' · ')}`;
}
