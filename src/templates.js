/**
 * Plantillas de clase predefinidas para generar perfiles de intensidad rápidamente.
 * Módulo puro: no depende del DOM. Todas las funciones devuelven arrays normalizados.
 */
import { clamp, normalizePoints } from './utils.js';
import { snapToGrid } from './beatsnap.js';

function lerp(a, b, t) {
  return a + (b - a) * t;
}

/** Coloca t en la rejilla de `stepBeats` beats; sin BPM, lo deja como está. */
function snapBeats(t, bpm, stepBeats = 1) {
  if (!Number.isFinite(bpm) || bpm <= 0) return t;
  return snapToGrid(t, (60 / bpm) * stepBeats);
}

function buildFromSegments(dur, segments, opts = {}) {
  const bpm = opts.bpm || 0;
  const step = opts.stepBeats || 1;
  const pts = [];
  let acc = 0;
  for (const seg of segments) {
    const len = seg.len;
    if (len <= 0) continue;
    const n = Math.max(2, Math.ceil(len / 2));
    for (let i = 0; i <= n; i++) {
      const tt = acc + (len * i) / n;
      const k = i / n;
      let v = seg.f(k);
      v = clamp(Math.round(v * 10) / 10, 0, 100);
      let tSnap = tt;
      if (bpm > 0) tSnap = snapBeats(tt, bpm, step);
      pts.push({ t: tSnap, i: v, note: seg.note });
    }
    acc += len;
  }
  if (pts.length === 0) {
    pts.push({ t: 0, i: 40 });
    pts.push({ t: dur, i: 40 });
  }
  if (pts[0].t > 0.01) pts.unshift({ t: 0, i: pts[0].i });
  if (pts[pts.length - 1].t < dur - 0.01) pts.push({ t: dur, i: pts[pts.length - 1].i });
  return normalizePoints(pts).map((p) => ({ t: p.t, i: p.i, note: p.note }));
}

export const templates = {
  powerBuilding: {
    name: 'Power Building',
    desc: 'Rampa gradual 0% → 25% → 50% → 75% → 90% → 100%',
    category: 'power',
    typical: 45,
    kcal: 'Alta',
  },
  tabata: {
    name: 'Tabata',
    desc: 'Intervalos 40s esfuerzo / 20s recuperación',
    category: 'hiit',
    typical: 8,
    kcal: 'Muy alta',
  },
  endurance: {
    name: 'Endurance',
    desc: 'Steady state estable (±5%)',
    category: 'endurance',
    typical: 45,
    kcal: 'Media',
  },
  fartlek: {
    name: 'Fartlek',
    desc: 'Cambios aleatorios entre zonas altas/bajas',
    category: 'mixed',
    typical: 45,
    kcal: 'Alta',
  },
  pyramid: {
    name: 'Pyramid',
    desc: 'Sube y baja simétricamente con pico central',
    category: 'power',
    typical: 45,
    kcal: 'Alta',
  },
  hills: {
    name: 'Hills',
    desc: 'Simula terreno montañoso (valles/colinas)',
    category: 'endurance',
    typical: 45,
    kcal: 'Media-alta',
  },
  recovery: {
    name: 'Recovery',
    desc: 'Muy estable y baja intensidad (30–40%)',
    category: 'recovery',
    typical: 25,
    kcal: 'Baja',
  },
  intervalos: {
    name: 'Intervalos',
    desc: 'Trabajo y recuperación a medida: eliges los segundos de cada uno',
    category: 'hiit',
    typical: 30,
    kcal: 'Alta',
    // La duración la marcan los parámetros, no el instructor: 5 min de
    // calentamiento + las repeticiones + 5 min de vuelta a la calma.
    autoDuracion: true,
    params: [
      { key: 'work', label: 'Trabajo (s)', min: 10, max: 600, step: 5, value: 45 },
      { key: 'rest', label: 'Recuperación (s)', min: 0, max: 300, step: 5, value: 15 },
      { key: 'reps', label: 'Repeticiones', min: 1, max: 40, step: 1, value: 8 },
      { key: 'high', label: 'Intensidad en el trabajo', min: 40, max: 100, step: 5, value: 90 },
      { key: 'low', label: 'Intensidad en la recuperación', min: 0, max: 60, step: 5, value: 40 },
    ],
  },
  custom: {
    name: 'Custom',
    desc: 'Genera un perfil suave basado en intensidad media',
    category: 'mixed',
    typical: 45,
    kcal: 'Variable',
  },
};

function genPowerBuilding(duration, bpm = 0) {
  const d = duration;
  const s1 = d * 0.16, s2 = d * 0.16, s3 = d * 0.16, s4 = d * 0.16, s5 = d * 0.16, s6 = d * 0.2;
  return buildFromSegments(d, [
    { len: s1, f: (k) => lerp(20, 30, k) },
    { len: s2, f: (k) => lerp(30, 50, k) },
    { len: s3, f: (k) => lerp(50, 65, k) },
    { len: s4, f: (k) => lerp(65, 80, k) },
    { len: s5, f: (k) => lerp(80, 90, k) },
    { len: s6, f: (k) => lerp(90, 100, k) },
  ], { bpm, stepBeats: 2 });
}

export function genTabata(duration, bpm = 0) {
  const work = 40, rest = 20, cycle = work + rest;
  const n = Math.max(1, Math.floor(duration / cycle));
  const pts = [{ t: 0, i: 30 }];
  let t = 0;
  for (let c = 0; c < n; c++) {
    const tw = t + work;
    const tr = Math.min(duration, t + cycle);
    let tws = tw, trs = tr;
    if (bpm > 0) { tws = snapBeats(tw, bpm, 0.5); trs = snapBeats(tr, bpm, 0.5); }
    pts.push({ t: tws, i: 95, note: `Tabata ${c + 1}` });
    pts.push({ t: trs, i: 35, note: 'Recuperación' });
    t += cycle;
    if (t >= duration) break;
  }
  if (pts[pts.length - 1].t < duration - 0.1) pts.push({ t: duration, i: 30 });
  return normalizePoints(pts);
}

export function genEndurance(duration, bpm = 0) {
  const base = 55;
  const pts = [{ t: 0, i: base }, { t: duration * 0.5, i: base + 2 }, { t: duration, i: base }];
  return buildFromSegments(duration, [{ len: duration, f: () => base }], { bpm, stepBeats: 4 });
}

function genFartlek(duration, bpm = 0) {
  const blocks = 7;
  const len = duration / blocks;
  const seq = [0.7, 0.35, 0.85, 0.4, 0.75, 0.45, 0.6];
  const segments = seq.map((h) => ({ len, f: () => clamp(h * 100, 30, 90) }));
  return buildFromSegments(duration, segments, { bpm, stepBeats: 2 });
}

function genPyramid(duration, bpm = 0) {
  const half = duration / 2;
  const up = [
    { len: half * 0.25, f: (k) => lerp(30, 50, k) },
    { len: half * 0.25, f: (k) => lerp(50, 70, k) },
    { len: half * 0.25, f: (k) => lerp(70, 90, k) },
    { len: half * 0.25, f: (k) => lerp(90, 95, k) },
  ];
  const down = [
    { len: half * 0.25, f: (k) => lerp(95, 70, k) },
    { len: half * 0.25, f: (k) => lerp(70, 50, k) },
    { len: half * 0.25, f: (k) => lerp(50, 40, k) },
    { len: half * 0.25, f: (k) => lerp(40, 30, k) },
  ];
  return buildFromSegments(duration, [...up, ...down], { bpm, stepBeats: 2 });
}

function genHills(duration, bpm = 0) {
  const hill = duration / 4;
  const segs = [
    { len: hill * 0.4, f: () => 35 },
    { len: hill * 0.6, f: (k) => lerp(35, 70, k) },
    { len: hill * 0.5, f: (k) => lerp(70, 35, k) },
    { len: hill * 0.5, f: () => 35 },
    { len: hill * 0.6, f: (k) => lerp(35, 75, k) },
    { len: hill * 0.5, f: (k) => lerp(75, 40, k) },
    { len: hill * 0.4, f: () => 40 },
  ];
  return buildFromSegments(duration, segs, { bpm, stepBeats: 2 });
}

function genRecovery(duration, bpm = 0) {
  return buildFromSegments(duration, [{ len: duration, f: () => 35 }], { bpm, stepBeats: 4 });
}

function genCustom(duration, bpm = 0, base = 60, varPct = 0.15) {
  const v = clamp(varPct, 0, 0.4);
  const mid = clamp(base, 20, 90);
  const a = clamp(mid * (1 - v), 20, 95);
  const b = clamp(mid * (1 + v), 20, 95);
  return buildFromSegments(duration, [
    { len: duration * 0.25, f: (k) => lerp(mid, a, k) },
    { len: duration * 0.5, f: (k) => lerp(a, b, Math.sin(k * Math.PI)) },
    { len: duration * 0.25, f: (k) => lerp(b, mid, k) },
  ], { bpm, stepBeats: 2 });
}

/**
 * Duración que pide una plantilla de intervals: calentamiento + repeticiones
 * + vuelta a la calma. Sirve para que el instructor no tenga que calcularla.
 * @param {object} [opts]
 * @returns {number} segundos
 */
export function duracionIntervalos(opts = {}) {
  const work = clamp(Number(opts.work) || 45, 5, 600);
  const rest = clamp(Number(opts.rest) || 0, 0, 300);
  const reps = clamp(Math.round(Number(opts.reps) || 1), 1, 60);
  return 300 + reps * (work + rest) + 300;
}

/**
 * Intervalos a medida: N repeticiones de "trabajo" a una intensidad y
 * "recuperación" a otra, con calentamiento y vuelta a la calma.
 *
 * @param {number} duration segundos de la clase
 * @param {number} bpm
 * @param {object} [opts] work, rest, reps, high, low
 */
function genIntervalos(duration, bpm = 0, opts = {}) {
  const work = clamp(Number(opts.work) || 45, 5, 600);
  const rest = clamp(Number(opts.rest) || 0, 0, 300);
  const reps = clamp(Math.round(Number(opts.reps) || 8), 1, 60);
  const high = clamp(Number(opts.high) || 90, 20, 100);
  const low = clamp(Number(opts.low) || 40, 0, 100);
  const dur = Math.max(10, Number(duration) || 0);
  const cycle = work + rest;

  const pts = [{ t: 0, i: low, note: 'Calentamiento' }];
  let t = 0;
  for (let c = 0; c < reps; c++) {
    const finTrabajo = t + work;
    const finCiclo = t + cycle;
    if (finTrabajo >= dur) {
      // El último trabajo se recorta si la clase se acaba antes.
      if (finTrabajo > dur) break;
      pts.push({ t: finTrabajo, i: high, note: `Trabajo ${c + 1}` });
      break;
    }
    pts.push({ t: finTrabajo, i: high, note: `Trabajo ${c + 1}` });
    if (finCiclo > dur) {
      t = dur;
      break;
    }
    pts.push({ t: finCiclo, i: low, note: 'Recuperación' });
    t = finCiclo;
  }
  // Lo que queda al final es la vuelta a la calma.
  if (pts[pts.length - 1].t < dur) {
    pts.push({ t: dur, i: low, note: 'Vuelta a la calma' });
  }
  return normalizePoints(pts);
}

export function generateTemplate(name, duration, bpm = 0, opts = {}) {
  const d = Math.max(10, Number(duration) || 0);
  const map = {
    powerBuilding: genPowerBuilding,
    tabata: genTabata,
    endurance: genEndurance,
    fartlek: genFartlek,
    pyramid: genPyramid,
    hills: genHills,
    recovery: genRecovery,
    intervalos: genIntervalos,
    custom: genCustom,
  };
  const fn = map[name] || map.custom;
  const pts = fn(d, bpm, opts);
  return pts;
}
