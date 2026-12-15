// Constantes compartidas: zonas de intensidad, formato de tiempo, colores,
// funciones puras de interpolación. Sin dependencias del DOM (testeable en Node).

export const MIN_SPAN = 5; // zoom máximo (segundos visibles)
export const STORAGE_KEY = 'spinning.designer.v1';
export const PROJECT_VERSION = 1;

/**
 * Umbrales superior/inferior por zona de intensidad.
 *
 *ESTA LISTA ES LA ÚNICA COPIA DE LA PALETA. Antes de 4315539/84b8d1d la misma
 * paleta vivía también en `styles.css` (--z1..--z5) y en `export.js`, con tres
 * valores distintos: el CSS iba verde, el JS azul→rojo y el export azul→rojo.
 * Ahora CSS y JS se leen de aquí (build-single comprueba que cuadran), así que
 * cambiar un color es cambiarlo una vez.
 *
 * Rampa híbrida: azul y ámbar para el trabajo cómodo (las tres primeras zonas)
 * y ámbar→naranja→rojo para el esfuerzo máximo, donde el color tiene que avisar.
 */
export const ZONES = [
  { lo: 0, hi: 20, color: '#4c7fb8', label: 'Calor', short: '0-20' },
  { lo: 20, hi: 40, color: '#4f9f6d', label: 'Fácil', short: '20-40' },
  { lo: 40, hi: 60, color: '#d4a93c', label: 'Ritmo', short: '40-60' },
  { lo: 60, hi: 80, color: '#e0652a', label: 'Intenso', short: '60-80' },
  { lo: 80, hi: 100, color: '#c23b32', label: 'Máximo', short: '80-100' },
];

/** Zona que contiene la intensidad v (0..100). */
export function zoneOf(v) {
  const x = Math.min(100, Math.max(0, v));
  for (let i = ZONES.length - 1; i >= 0; i--) if (x >= ZONES[i].lo) return ZONES[i];
  return ZONES[0];
}

/**
 * Cadencia objetivo (rpm) de cada zona.
 *
 * La intensidad (0-100) es un abstracto: el instructor piensa en revoluciones
 * por minuto. Estos son los valores que se manejan en indoor, de menos a más
 * esfuerzo: se pedalea más rápido cuando el esfuerzo sube, pero sin llegar a
 * "correr" (por encima de 110 ya no se puede hablar).
 */
export const CADENCIAS = [
  { lo: 0, hi: 20, rpm: 70 },   // Calor
  { lo: 20, hi: 40, rpm: 80 },  // Fácil
  { lo: 40, hi: 60, rpm: 88 },  // Ritmo
  { lo: 60, hi: 80, rpm: 96 },  // Intenso
  { lo: 80, hi: 100, rpm: 104 }, // Máximo
];

/** Rango de cadencias que acepta la app (rpm). */
export const CADENCIA_MIN = 40;
export const CADENCIA_MAX = 160;

/**
 * Cadencia objetivo que corresponde a una intensidad, cuando el punto no lleva
 * una propia.
 * @param {number} i intensidad (0..100)
 * @returns {number} rpm
 */
export function cadenciaPorDefecto(i, bpm = 0) {
  const x = Math.min(100, Math.max(0, Number(i) || 0));
  // Cuando hay BPM del audio, la cadencia es la mitad: BPM / 2 rpm.
  // Ejemplo: canción a 128 BPM → se pedalea a 64 rpm.
  if (bpm > 0) return Math.min(CADENCIA_MAX, Math.max(CADENCIA_MIN, Math.round(bpm / 2)));
  for (let k = CADENCIAS.length - 1; k >= 0; k--) if (x >= CADENCIAS[k].lo) return CADENCIAS[k].rpm;
  return CADENCIAS[0].rpm;
}

/**
 * Cadencia efectiva de un punto: la que lleva puesta, o la que corresponde a
 * su intensidad (o a la mitad del BPM del audio si lo hay).
 * @param {{i:number, c?:number}} p
 * @param {number} [bpm=0] BPM del audio en este momento (0 si no hay)
 * @returns {number} rpm
 */
export function cadenciaDe(p, bpm = 0) {
  const c = Number(p?.c) || 0;
  if (c >= CADENCIA_MIN && c <= CADENCIA_MAX) return Math.round(c);
  return cadenciaPorDefecto(p?.i, bpm);
}

/** '#rrggbb' + alpha -> 'rgba(...)' */
export function withAlpha(hex, a) {
  const h = hex.replace('#', '');
  const n = parseInt(
    h.length === 3
      ? h
          .split('')
          .map((c) => c + c)
          .join('')
      : h,
    16
  );
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/**
 * Formatea segundos como m:ss (o h:mm:ss si supera 1 h).
 * @param {number} sec
 * @param {{forceHours?:boolean, showMillis?:boolean}} [opts]
 */
export function formatTime(sec, opts = {}) {  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  const showMillis = !!opts.showMillis;
  let s = sec;
  let ms = 0;
  if (showMillis) {
    ms = Math.floor((s - Math.floor(s)) * 10);
    s = Math.floor(s);
  }
  const total = Math.floor(s);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec2 = total % 60;
  const pad = (n) => String(n).padStart(2, '0');
  const base = h > 0 || opts.forceHours ? `${h}:${pad(m)}:${pad(sec2)}` : `${m}:${pad(sec2)}`;
  return showMillis ? `${base}.${ms}` : base;
}

/**
 * Tiempo corto, en m:ss. Es el formato que se usa en la interfaz (el readout,
 * las notas de los puntos, la cuenta atrás de la pantalla de reproducción),
 * donde una hora de más no aporta nada y solo ocupa sitio.
 *
 * Vive aquí y no en main.js porque lo usan varios módulos: cuando estaba en
 * main.js, `pantalla.js` lo importaba de utils.js y el build no lo veía (en el
 * bundle todo comparte ámbito) pero la página de desarrollo no arrancaba.
 *
 * @param {number} t segundos
 * @returns {string} m:ss
 */
export const fmt = (t) => formatTime(t);

/**
 * Ajusta (snap) un tiempo al múltiplo de `snap` más cercano.
 * @param {number} t segundos
 * @param {number} snap 0 = libre
 * @param {number} [lo]
 * @param {number} [hi]
 */
export function snapTime(t, snap, lo = -Infinity, hi = Infinity) {
  if (!snap) return clamp(t, lo, hi);
  const snapped = Math.round(t / snap) * snap;
  // Si el redondeo se sale del rango permitido, usa el extremo redondeado interior.
  if (snapped < lo) return Math.ceil(lo / snap) * snap;
  if (snapped > hi) return Math.floor(hi / snap) * snap;
  return snapped;
}

/**
 * Intensidad en el tiempo t.
 *
 * Dos lecturas del mismo perfil, y deben coincidir con lo que se dibuja:
 *  · `line` (montaña): interpolación lineal entre puntos, las rampas suben y
 *    bajan de verdad.
 *  · `step` (bloques): cada punto manda hasta el siguiente, como un bloque de
 *    resistencia constante. Es lo que hace el instructor alantal: "20 segundos
 *    a 6, 40 a 8", no una rampa.
 *
 * Fuera del rango -> valor del extremo.
 * @param {{t:number,i:number}[]} points ordenados por t
 * @param {number} t
 * @param {{step?:boolean}} [opts] `step:true` lee escalón en vez de rampa
 */
export function intensityAt(points, t, opts = {}) {
  if (!points || points.length === 0) return 0;
  if (points.length === 1) return points[0].i;
  if (t <= points[0].t) return points[0].i;
  const last = points[points.length - 1];
  if (t >= last.t) return last.i;

  let lo = 0;
  let hi = points.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (points[mid].t <= t) lo = mid;
    else hi = mid;
  }
  if (opts.step) return points[lo].i; // bloque constante hasta el punto siguiente
  const a = points[lo];
  const b = points[hi];
  const dt = b.t - a.t;
  if (dt <= 0) return b.i;
  return a.i + ((b.i - a.i) * (t - a.t)) / dt;
}

/** Niveles de intensidad de los bloques: el borde superior de cada zona. */
export const BLOCK_LEVELS = [0, 20, 40, 60, 80, 100];

/**
 * Intensidad de un bloque: al nivel de zona más cercano. Los bloques no suben
 * "un poco": o están en una zona o en la siguiente.
 * @param {number} i intensidad arbitraria 0..100
 * @returns {number} uno de BLOCK_LEVELS
 */
export function toBlockLevel(i) {
  const x = clamp(Number(i) || 0, 0, 100);
  let best = BLOCK_LEVELS[0];
  for (const lv of BLOCK_LEVELS) if (Math.abs(lv - x) < Math.abs(best - x)) best = lv;
  return best;
}

/**
 * Sube o baja `levels` bloques desde `i`. En el perfil de bloques las flechas
 * moves de zona en zona (no de punto en punto), y `⇧` mueve `steps` zonas.
 * @param {number} i intensidad actual 0..100
 * @param {number} levels dirección: +1 sube, -1 baja
 * @param {number} [steps] cuántas zonas (⇧ = 5)
 * @returns {number} nivel de bloque resultante
 */
export function stepBlockLevel(i, levels, steps = 1) {
  const at = Math.max(0, BLOCK_LEVELS.indexOf(toBlockLevel(i)));
  const next = clamp(at + Math.sign(levels) * Math.max(1, steps), 0, BLOCK_LEVELS.length - 1);
  return BLOCK_LEVELS[next];
}

/**
 * Un punto de la montaña.
 *
 * Es lo que se guarda, lo que se exporta y lo que viaja en el `.cadence`. Los
 * campos de aquí son los que devuelve `normalizePoints`, y el build lo
 * comprueba (tools/check/chequea-tipos.mjs): si se añade un campo sin documentarlo
 * o se documenta uno que no existe, el build para.
 *
 * @typedef {Object} Punto
 * @property {number} t    tiempo en segundos
 * @property {number} i    intensidad, de 0 a 100
 * @property {string} note nota del punto (vacía si no tiene)
 * @property {number} c    cadencia objetivo en rpm (0 = la que toque por la intensidad)
 */

/** Ordena por tiempo y normaliza valores (t finito >=0, i 0..100). Conserva la nota y la cadencia. */
export function normalizePoints(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((p) => p && typeof p === 'object')
    .map((p) => ({
      t: clamp(Number(p.t) || 0, 0, Number.MAX_SAFE_INTEGER),
      i: clamp(Number(p.i) || 0, 0, 100),
      note: typeof p.note === 'string' && p.note.trim() ? p.note.trim().slice(0, 60) : '',
      // Cadencia objetivo en rpm. 0 = "la que toque por la intensidad".
      c: Math.round(clamp(Number(p.c) || 0, 0, CADENCIA_MAX)),
    }))
    .filter((p) => Number.isFinite(p.t) && Number.isFinite(p.i))
    .sort((a, b) => a.t - b.t)
    .filter((p, idx, arr) => idx === 0 || p.t - arr[idx - 1].t > 1e-6);
}

/**
 * Nota del segmento actual: la del último punto con nota en o antes de t
 * (cada punto con nota describe la fase que comienza en su tiempo).
 * @param {{t:number,i:number,note?:string}[]} points ordenados por t
 * @param {number} t segundos
 * @returns {string} nota (vacía si no hay ninguna aplicable)
 */
export function noteAt(points, t) {
  if (!Array.isArray(points) || points.length === 0 || !Number.isFinite(t)) return '';
  let note = '';
  for (let i = 0; i < points.length; i++) {
    if (points[i].t > t) break;
    if (points[i].note) note = points[i].note;
  }
  return note;
}

/**
 * Entorno del cursor dentro de la montaña: el punto anterior, el próximo cambio
 * de intensidad y los segundos que faltan para llegar a él. Es la misma cuenta
 * que necesitan el modo instructor, las tarjetas del monitor del vídeo y el
 * resumen, así que vive aquí para que no diverja entre los tres.
 *
 * `lead` evita que un punto situado casi en t cuente como "próximo cambio": el
 * cambio se anuncia cuando ya se ha pasado, no justo en el mismo instante.
 * @param {{t:number,i:number,note?:string}[]} points ordenados por t
 * @param {number} t segundos
 * @param {number} [lead] margen para descartar un punto que empieza en t
 * @returns {{prev:object|null, next:object|null, secs:number|null}}
 */
export function nextChange(points, t, lead = 0.05) {
  const empty = { prev: null, next: null, secs: null };
  if (!Array.isArray(points) || points.length === 0 || !Number.isFinite(t)) return empty;
  let prev = null;
  for (const p of points) {
    if (p.t > t) break;
    prev = p;
  }
  const next = points.find((p) => p.t > t + lead) || null;
  return { prev, next, secs: next ? next.t - t : null };
}

/**
 * Flecha de dirección de un cambio de intensidad: ▲ sube, ▼ baja y ▶ mantiene.
 * El margen de 1 punto evita que la flecha parpadee con ruido de un decimal.
 * @param {number} from intensidad actual
 * @param {number} to intensidad siguiente
 * @returns {'▲'|'▼'|'▶'}
 */
export const trendArrow = (from, to) => (to > from + 1 ? '▲' : to < from - 1 ? '▼' : '▶');

/** Factor de zoom/paneo para la vista. */
export function clampView(view, duration) {
  const dur = Math.max(MIN_SPAN, duration || MIN_SPAN);
  let { start, end } = view;
  let span = clamp(end - start, MIN_SPAN, dur);
  if (!Number.isFinite(start)) start = 0;
  if (start < 0) start = 0;
  if (start + span > dur) start = dur - span;
  return { start, end: start + span };
}

/** Construye la vista `span` segundos centrada en t, dentro de [0,duration]. */
export function viewAround(duration, t, span) {
  const dur = Math.max(MIN_SPAN, duration || MIN_SPAN);
  const s = clamp(span, MIN_SPAN, dur);
  return clampView({ start: t - s / 2, end: t + s / 2 }, dur);
}

/** Aplica un zoom manteniendo fijo `anchorT` en la misma posición relativa. */
export function zoomView(view, factor, anchorRatio, duration) {
  const span = view.end - view.start;
  const dur = Math.max(MIN_SPAN, duration || MIN_SPAN);
  const nextSpan = clamp(span * factor, MIN_SPAN, dur);
  const t = view.start + span * anchorRatio;
  return clampView({ start: t - nextSpan * anchorRatio, end: t + nextSpan * (1 - anchorRatio) }, dur);
}

/**
 * Suaviza la curva de intensidad: cada punto se acerca a la media de sus
 * vecinos. Los extremos quedan fijos (son los anclajes de la clase) y los
 * tiempos y las notas no se tocan.
 * @param {{t:number,i:number,note?:string}[]} points
 * @param {number} [strength] 0 = sin cambios, 1 = curva muy plana
 * @returns {object[]} copia suavizada (mismos tiempos y notas)
 */
export function smoothPoints(points, strength = 0.6) {
  const pts = normalizePoints(points);
  const s = clamp(Number(strength) || 0, 0, 1);
  if (pts.length < 3 || s <= 0) return pts.map((p) => ({ ...p }));
  const wSelf = 1 - 0.7 * s;
  const wN = (0.7 * s) / 2;
  const out = pts.map((p, k) => ({ ...p }));
  for (let k = 1; k < pts.length - 1; k++) {
    const v = wSelf * pts[k].i + wN * (pts[k - 1].i + pts[k + 1].i);
    out[k].i = Math.round(v * 10) / 10;
  }
  return out;
}

/**
 * Gasto energético del spinning en interior, en MET, según el esfuerzo (0..100).
 *
 * Los MET NO se reparten en línea recta: el calentamiento apenas mueve el gasto y
 * el salto grande llega en Ritmo/Intenso. Los anclajes salen del *Compendium of
 * Physical Activities* (entradas de bicicleta estática / spinning):
 *
 *   esfuerzo 0   →  3,5 MET   reposo o movimiento muy ligero
 *   esfuerzo 20  →  4,3 MET   calentamiento a baja resistencia
 *   esfuerzo 40  →  5,9 MET   llaneo suave a resistencia moderada
 *   esfuerzo 60  →  7,6 MET   esfuerzo moderado
 *   esfuerzo 80  →  9,6 MET   esfuerzo vigoroso
 *   esfuerzo 100 → 12,0 MET   esprint / muy intenso
 *
 * Encima se aplica el ajuste por sexo: a igual porcentaje de esfuerzo las mujeres
 * muestran un consumo de O₂ absoluto algo menor (menor masa muscular y menor
 * VO2máx), una diferencia medida de ~5-10 % que crece con la intensidad. Aquí se
 * aplica de forma gradual: nada en el calentamiento y hasta -9 % en el máximo.
 *
 * @param {number} i esfuerzo 0..100
 * @param {'m'|'f'|''} [sex] 'm' masculino, 'f' femenino, '' sin ajuste
 */
const MET_ANCHORS = [[0, 3.5], [20, 4.3], [40, 5.9], [60, 7.6], [80, 9.6], [100, 12]];
export function metOf(i, sex = 'm') {
  const x = clamp(Number(i) || 0, 0, 100);
  let met = MET_ANCHORS[0][1];
  for (let k = 1; k < MET_ANCHORS.length; k++) {
    const [x1, y1] = MET_ANCHORS[k];
    if (x <= x1) {
      const [x0, y0] = MET_ANCHORS[k - 1];
      met = y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
      break;
    }
    met = y1;
  }
  return met * sexMetFactor(sex, x);
}

/** Multiplicador por sexo: 1 en calentamiento, 0,91 en el máximo para mujeres. */
function sexMetFactor(sex, i = 100) {
  if (sex !== 'f') return 1;
  return 1 - 0.09 * clamp(Number(i) || 0, 0, 100) / 100;
}

/**
 * kcal/min del gasto bruto según la ecuación de ACSM: MET × 3,5 × kg / 200
 * (3,5 ml de O₂ por kg y minuto y por MET). Es la única definición de la
 * fórmula, para que el resumen y cualquier otra estimación no diverjan.
 * @param {number} met
 * @param {number} weightKg
 */
const kcalPerMinute = (met, weightKg) => ((met * 3.5 * weightKg) / 200) || 0;

/**
 * Resumen de la clase: tiempo exacto en cada zona (integral de la línea que
 * une los puntos), intensidad media, máximo, MET medio y una estimación de
 * carga (TSS) y calorías a partir del peso.
 * @param {{t:number,i:number}[]} points
 * @param {number} duration segundos de la clase
 * @param {number} [weightKg] peso para la estimación de calorías
 * @param {{step?:boolean}} [opts] `step:true` cuenta cada tramo como bloque
 *   constante (perfil de bloques) en vez de como rampa, para que el reparto por
 *   zonas sea el de lo que se ve dibujado
 */
export function classSummary(points, duration, weightKg = 70, opts = {}) {
  const pts = normalizePoints(points);
  const dur = Math.max(0, Number(duration) || 0);
  const kg = clamp(Number(weightKg) || 70, 30, 200);
  const zoneTime = ZONES.map(() => 0);
  let area = 0; // intensidad · tiempo
  let metArea = 0;

  const add = (a, b, v) => {
    if (!(b > a)) return;
    zoneTime[ZONES.indexOf(zoneOf(v))] += b - a;
    area += v * (b - a);
    metArea += metOf(v) * (b - a);
  };

  if (pts.length && dur > 0) {
    if (pts.length === 1) {
      add(0, dur, pts[0].i);
    } else {
      add(0, Math.min(dur, pts[0].t), pts[0].i);
      for (let k = 1; k < pts.length; k++) {
        const a = pts[k - 1].t, b = pts[k].t;
        if (a >= dur) break;
        const ia = pts[k - 1].i, ib = pts[k].i;
        const end = Math.min(b, dur);
        if (!(end > a)) continue;
        // en bloques el valor no cambia hasta el punto siguiente: todo el tramo
        // cuenta a la intensidad del punto anterior
        if (opts.step) { add(a, end, ia); continue; }
        // corta el tramo en cada frontera de zona y acumula cada trozo
        const cuts = [a];
        for (const z of ZONES) {
          for (const L of [z.lo, z.hi]) {
            if (L <= 0 || L >= 100) continue;
            if ((ia < L && ib > L) || (ia > L && ib < L)) cuts.push(a + ((L - ia) * (end - a)) / (ib - ia));
          }
        }
        cuts.push(end);
        cuts.sort((x, y) => x - y);
        for (let c = 0; c < cuts.length - 1; c++) {
          const mid = (cuts[c] + cuts[c + 1]) / 2;
          add(cuts[c], cuts[c + 1], ia + ((ib - ia) * (mid - a)) / (end - a));
        }
      }
      const last = pts[pts.length - 1];
      if (last.t < dur) add(last.t, dur, last.i);
    }
  }

  const hours = dur / 3600;
  const avg = dur > 0 ? area / dur : 0;
  const met = dur > 0 ? metArea / dur : 0;
  // Solo cuentan los puntos que caen dentro de la clase. Al cargar un audio más
  // corto que la montaña que había, los puntos del final quedan fuera y no deben
  // ensuciar el resumen: si no, el "máximo" y el recuento de puntos no cuadran con
  // lo que se ve en la gráfica. `dropped` dice cuántos se han dejado fuera.
  const inside = dur > 0 ? pts.filter((p) => p.t <= dur) : pts;
  const max = dur > 0 ? inside.reduce((m, p) => Math.max(m, p.i), 0) : 0;
  return {
    duration: dur,
    segments: inside.length,
    dropped: pts.length - inside.length,
    avg,
    max,
    met,
    // TSS: horas × intensidad media normalizada × 100 (escala TrainingPeaks)
    tss: hours * avg,
    kcal: kcalPerMinute(met, kg) * (dur / 60),
    zones: ZONES.map((z, i) => ({
      ...z,
      seconds: zoneTime[i],
      pct: dur > 0 ? (zoneTime[i] / dur) * 100 : 0,
    })),
  };
}
