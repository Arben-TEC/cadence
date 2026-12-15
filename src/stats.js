/**
 * Estadísticas y analytics de clase (módulo puro).
 * Extiende classSummary con intensidad mediana/desviación y una nota de dificultad.
 */
import { clamp, intensityAt, normalizePoints, classSummary } from './utils.js';

/** Muestras por segundo para las estadísticas globales. */
const SAMPLE_HZ = 1;

function median(arr) {
  if (!arr.length) return 0;
  const a = arr.slice().sort((x, y) => x - y);
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

function stdDev(arr) {
  if (arr.length < 2) return 0;
  const mean = arr.reduce((s, x) => s + x, 0) / arr.length;
  const v = arr.reduce((s, x) => s + (x - mean) ** 2, 0) / (arr.length - 1);
  return Math.sqrt(v);
}

/**
 * Etiquetas de dificultad con el corte de la puntuación, para que la UI y el
 * JSON exportado no se contradigan. Los cortes están calibrados sobre la fórmula
 * de abajo: una clase de 45 min plana en 45/100 sale ~5,3 (moderada) y una con
 * picos y valles marcados ~9 (extrema).
 */
const DIFFICULTIES = [
  { min: 8.5, key: 'extrema', label: 'Extrema' },
  { min: 6.5, key: 'dura', label: 'Dura' },
  { min: 4.5, key: 'moderada', label: 'Moderada' },
  { min: 0, key: 'suave', label: 'Suave' },
];

export function difficultyOf(diffScore) {
  return DIFFICULTIES.find((d) => diffScore >= d.min) || DIFFICULTIES[DIFFICULTIES.length - 1];
}

/**
 * Resumen ampliado de la clase.
 * @param {{t:number,i:number}[]} points
 * @param {number} duration segundos
 * @param {{weightKg?:number, sex?:'m'|'f', step?:boolean, ftp?:number}} [opts]
 *   `step:true` para el perfil de bloques (cada punto manda hasta el siguiente);
 *   `ftp` en vatios, para traducir la intensidad a porcentaje del FTP.
 */
export function classStats(points, duration, opts = {}) {
  const pts = normalizePoints(points);
  const dur = Math.max(0, Number(duration) || 0);
  const base = classSummary(pts, dur, opts.weightKg || 70, { step: !!opts.step });
  const kg = clamp(Number(opts.weightKg) || 70, 30, 200);
  const sex = opts.sex || 'm';
  // FTP del instructor, en vatios. Con él, la intensidad abstracta (0-100) se
  // traduce a porcentaje del FTP, que es como piensa un instructor de verdad:
  // "esta clase es un 65 % de mi FTP". 0 = no se ha puesto.
  const ftp = Number(opts.ftp) > 0 ? clamp(Number(opts.ftp), 50, 600) : 0;

  // Una muestra por segundo: suficiente para mediana y desviación sin que una
  // clase de 2 h genere más de 7200 valores.
  const samples = [];
  if (dur > 0) {
    const step = 1 / SAMPLE_HZ;
    const read = { step: !!opts.step };
    for (let t = 0; t <= dur + 1e-6; t += step) samples.push(clamp(intensityAt(pts, t, read), 0, 100));
  }

  const iAvg = samples.length ? samples.reduce((s, x) => s + x, 0) / samples.length : 0;
  const iStd = stdDev(samples);

  // dificultad 0-10: carga media + variación (los picos son lo que la hace
  // dura) + duración, con topes para que ni 10 min ni 2 h dominates el score.
  const varFactor = clamp(iStd / 20, 0, 1);
  const durFactor = clamp(dur / 3600, 0, 0.4);
  const diffScore = Math.round(clamp(iAvg / 10 + varFactor * 3 + durFactor * 2, 0, 10) * 10) / 10;
  const diff = difficultyOf(diffScore);

  // Traducción a FTP. La escala de intensidad va de 0 a 100 y se empareja con
  // el 0-100 % del FTP: intensidad 60 es "el 60 % de mi FTP".
  const ifMedio = ftp > 0 ? iAvg / 100 : 0;
  const tssFtp = ftp > 0 ? (dur / 3600) * ifMedio * 100 : 0;
  const vatiosMedios = ftp > 0 ? ftp * ifMedio : 0;

  return {
    ...base,
    samples,
    intensity: {
      min: samples.length ? Math.min(...samples) : 0,
      max: samples.length ? Math.max(...samples) : 0,
      avg: iAvg,
      median: median(samples),
      std: iStd,
    },
    difficulty: diff.label,
    difficultyKey: diff.key,
    diffScore,
    weightKg: kg,
    sex,
    ftp,
    ifMedio,
    tssFtp,
    vatiosMedios,
  };
}