// export.js — exportación PNG 1920×1080, JSON y persistencia en localStorage.

import { normalizePoints, formatTime, STORAGE_KEY, PROJECT_VERSION, ZONES } from './utils.js';
import { renderProfile, THEME, DEFAULT_FONT } from './render.js';
import { guardaArchivo } from './mobile.js';
import { escribirZip } from './zip.js';
import { guardaCombo, leeLocal, leeTexto } from './almacen.js';

const PNG_W = 1920;
const PNG_H = 1080;

/* ------------------------------------------------------------------ */
/* Guardar un archivo                                                   */
/* ------------------------------------------------------------------ */

/**
 * Guarda un blob con nombre, por el camino que toque en cada plataforma:
 * descarga en navegador, diálogo del sistema en Tauri/Electron y escritura con
 * ruta exacta en la APK.
 * @param {Blob} blob
 * @param {string} filename
 * @returns {Promise<{modo:'guardado'|'compartido'|'descarga'|'cancelado'|'fallo', ruta?:string, error?:string}>}
 */
export function download(blob, filename) {
  return guardaArchivo(blob, filename);
}

function downloadCanvas(canvas, filename, type = 'image/png') {
  return new Promise((resolve) => {
    canvas.toBlob(async (blob) => {
      resolve(blob ? await download(blob, filename) : null);
    }, type);
  });
}

/* ------------------------------------------------------------------ */
/* PNG 1920×1080                                                        */
/* ------------------------------------------------------------------ */

/**
 * Dibuja la gráfica en un canvas 1920×1080 con título, duración, ejes con
 * marcas cada 5 minutos, bandas de zona, área y puntos.
 * @returns {HTMLCanvasElement}
 */
export function renderPNGCanvas({ name, duration, points, fileName = '', shape = 'line' }) {
  const canvas = document.createElement('canvas');
  canvas.width = PNG_W;
  canvas.height = PNG_H;
  const ctx = canvas.getContext('2d');
  const dur = Math.max(1, duration || 0);
  const plot = { left: 190, right: PNG_W - 90, top: 210, bottom: 880 };

  const pts = normalizePoints(points);
  const blocks = shape === 'blocks';
  const markerEvery = 300; // 5 minutos
  const subtitle = [
    `Duración: ${formatTime(dur, { forceHours: true })}`,
    `${Math.round(dur / 60)} min`,
    blocks ? `${pts.length} bloques` : `${pts.length} puntos`,
    fileName ? `· ${fileName}` : '',
  ]
    .filter(Boolean)
    .join('  ·  ');

  renderProfile(ctx, {
    width: PNG_W,
    height: PNG_H,
    plot,
    duration: dur,
    view: { start: 0, end: dur },
    points: pts,
    timeStep: markerEvery,
    header: true,
    title: name || 'Clase de Cadence',
    subtitle,
    titleSize: 54,
    subtitleSize: 22,
    labelSize: 16,
    pointRadius: 6,
    zoneLabels: true,
    shape,
    markers: Array.from({ length: Math.floor(dur / markerEvery) + 1 }, (_, k) => k * markerEvery),
    footer: `${blocks ? 'Perfil por bloques' : 'Perfil de intensidad'} · generado ${new Date().toLocaleString('es-ES')}`,
    footerRight: 'Cadence · Arben-Tec',
    footerSize: 17,
    theme: THEME,
  });

  // leyenda de zonas (arriba a la derecha)
  const legend = ctx;
  drawLegend(legend, { right: plot.right, top: 96 });
  return canvas;
}

function drawLegend(ctx, { right, top }) {
  // La paleta sale de ZONES: antes vivía una copia literal aquí y el PNG
  // exportado se desincronizaba de la gráfica en cuanto se tocaba un color.
  const zones = ZONES.map((z) => [z.color, `${z.label} ${z.short}`]);
  ctx.save();
  ctx.font = DEFAULT_FONT(18, 600);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  let x = right;
  for (let i = zones.length - 1; i >= 0; i--) {
    const [color, label] = zones[i];
    const w = ctx.measureText(label).width;
    ctx.fillStyle = color;
    ctx.fillRect(x - w - 34, top - 8, 22, 16);
    ctx.fillStyle = THEME.label;
    ctx.fillText(label, x - w - 26, top);
    x -= w + 52;
  }
  ctx.restore();
}

/** Exporta la gráfica a PNG y descarga el archivo. */
export async function exportPNG(opts) {
  const canvas = renderPNGCanvas(opts);
  const name = fileBase(opts?.name) || 'clase-cadence';
  const guardado = await downloadCanvas(canvas, `${name}.png`);
  return { canvas, guardado };
}

/* ------------------------------------------------------------------ */
/* JSON                                                                 */
/* ------------------------------------------------------------------ */

export function buildProject({ name, duration, points, snap, fileName, snapMode, tsig, shape, ftp, desc }) {
  return {
    app: 'cadence',
    version: PROJECT_VERSION,
    name: name || 'Clase sin título',
    duration: Math.max(0, Number(duration) || 0),
    fileName: fileName || '',
    desc: String(desc || '').slice(0, 200),
    snap: Number(snap) || 0,
    snapMode: normalizeSnapMode(snapMode),
    tsig: normalizeTsig(tsig),
    shape: normalizeShape(shape),
    ftp: Math.max(0, Math.min(600, Math.round(Number(ftp) || 0))),
    points: normalizePoints(points).map((p) => ({
      t: round2(p.t),
      i: round2(p.i),
      note: p.note || '',
      c: p.c || 0,
    })),
    exportedAt: new Date().toISOString(),
  };
}

/**
 * Exporta el proyecto en JSON: los puntos, las notas, la rejilla y el nombre del
 * MP3. Sin audio: es la versión ligera de la clase, la que se pasa por correo o
 * la que se guarda en el móvil.
 */
export function exportJSON(project) {
  const json = JSON.stringify(buildProject(project), null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  return download(blob, `${fileBase(project?.name) || 'clase-cadence'}.json`);
}

/**
 * Un proyecto: la clase guardada, la que se exporta en JSON y la que va
 * dentro del `.cadence`.
 *
 * Los campos de aquí son los que devuelve `buildProject`, y el build lo
 * comprueba (tools/check/chequea-tipos.mjs).
 *
 * @typedef {Object} Proyecto
 * @property {string} app      siempre 'cadence' (dice de dónde viene el fichero)
 * @property {number} version  versión del formato de proyecto
 * @property {string} name     nombre de la clase
 * @property {number} duration duración en segundos
 * @property {string} fileName nombre del MP3 cargado (vacío si no hay)
 * @property {string} desc     descripción breve de la clase
 * @property {number} snap     ajuste de la rejilla en segundos (0 = libre)
 * @property {string} snapMode modo de rejilla: 'free', 'beat', 'half_beat', '2_beat' o 'compas'
 * @property {string} tsig     compás: '4/4', '3/4', '6/8' o '2/4'
 * @property {string} shape    'line' (montaña) o 'blocks' (bloques)
 * @property {number} ftp      FTP del instructor en vatios (0 si no se ha puesto)
 * @property {Punto[]} points  los puntos de la montaña
 * @property {string} exportedAt cuándo se exportó (ISO)
 */

/**
 * Empaqueta la clase y su audio en un único fichero `.cadence`.
 *
 * Es lo que hace falta para llevarse la clase a otro sitio: un solo fichero con
 * la montaña, las notas y el MP3, que se abre en cualquier versión de Cadence y
 * se reproduce sin exportar nada y sin internet.
 *
 * @param {object} project
 * @param {Blob|null} audio el MP3 original; si no hay audio, la clase se guarda solo con la gráfica
 * @param {(hecho:number,total:number)=>void} [alProgresar]
 * @returns {Promise<Blob>}
 */
export function buildCadence(project, audio, alProgresar) {
  const partes = [
    { nombre: 'proyecto.json', datos: JSON.stringify(buildProject(project), null, 2) }
  ];
  if (audio && audio.size) partes.push({ nombre: 'audio.mp3', datos: audio });
  return escribirZip(partes, alProgresar);
}

/** Nombre del fichero de una clase. */
export function nombreCadence(name) {
  return `${fileBase(name) || 'clase-cadence'}.cadence`;
}

/**
 * Valida y normaliza un proyecto JSON.
 * @throws {Error} si el formato no es válido
 */
export function parseProject(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('El archivo no es un JSON válido');
  }
  if (!data || typeof data !== 'object') throw new Error('JSON inesperado');
  const rawPoints = Array.isArray(data.points) ? data.points : [];
  if (!Array.isArray(data.points) && data.mountain) {
    throw new Error('Formato antiguo no soportado (falta "points")');
  }
  const points = normalizePoints(
    rawPoints.map((p) => ({
      t: typeof p?.t === 'string' ? parseTimeString(p.t) : p?.t,
      i: typeof p?.i === 'string' ? parseFloat(p.i) : p?.i,
      note: p?.note,
      c: p?.c,
    }))
  );
  return {
    name: String(data.name || 'Clase importada').slice(0, 120),
    duration: Math.max(0, Number(data.duration) || 0),
    fileName: String(data.fileName || ''),
    desc: String(data.desc || '').slice(0, 200),
    snap: [0, 1, 2, 5, 10].includes(Number(data.snap)) ? Number(data.snap) : 5,
    snapMode: normalizeSnapMode(data.snapMode),
    tsig: normalizeTsig(data.tsig),
    shape: normalizeShape(data.shape),
    ftp: Math.max(0, Math.min(600, Math.round(Number(data.ftp) || 0))),
    points,
  };
}

/** Acepta "12:34", "1:02:03" o "754" -> segundos. */
export function parseTimeString(s) {
  if (typeof s === 'number') return s;
  const str = String(s).trim();
  if (/^\d+(\.\d+)?$/.test(str)) return parseFloat(str);
  const parts = str.split(':').map((p) => parseFloat(p));
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parseFloat(str) || 0;
}

/* ------------------------------------------------------------------ */
/* localStorage                                                         */
/* ------------------------------------------------------------------ */

export function saveProject(project) {
  const texto = JSON.stringify({
    name: project.name,
    duration: project.duration,
    snap: project.snap,
    snapMode: normalizeSnapMode(project.snapMode),
    tsig: normalizeTsig(project.tsig),
    shape: normalizeShape(project.shape),
    points: normalizePoints(project.points),
    fileName: project.fileName || '',
    desc: project.desc || '',
    ftp: Math.max(0, Math.min(600, Math.round(Number(project.ftp) || 0))),
    bike: project.bike || null,
    savedAt: Date.now(),
  });
  // Se escribe en el localStorage (síncrono, sobrevive al cierre) y a la vez en
  // el respaldo: si el navegador bloquea el localStorage o el usuario lo limpia,
  // la clase sigue ahí. `guardaCombo` devuelve si ha quedado en algún sitio.
  return guardaCombo(STORAGE_KEY, texto);
}

export function loadProject() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return parseProjectLocal(raw);
  } catch {
    return null;
  }
}

/**
 * Carga el proyecto malgré que el localStorage no esté disponible.
 *
 * Es el camino del arranque: primero se mira el localStorage (rápido) y, si no
 * hay nada, se pregunta al respaldo (IndexedDB). Con el almacenamiento
 * bloqueado —modo privado, WebView con cookies de terceros bloqueadas, perfil
 * de empresa— la clase sigue ahí.
 *
 * @returns {Promise<object|null>}
 */
export async function loadProjectSeguro() {
  const directo = loadProject();
  if (directo) return directo;
  try {
    // Si el localStorage tiene JSON corrupto, `loadProject()` ya devolvió null.
    // Probar solo `leeCombo()` no sirve: devuelve ese texto inválido y nunca
    // se consulta la copia buena de IndexedDB.
    const local = leeLocal(STORAGE_KEY);
    const desdeLocal = parseProjectLocal(local);
    if (desdeLocal) return desdeLocal;
    const crudo = await leeTexto(STORAGE_KEY);
    return crudo ? parseProjectLocal(crudo) : null;
  } catch {
    return null;
  }
}

/** Convierte el JSON guardado en un proyecto normalizado. */
function parseProjectLocal(raw) {
  try {
    if (!raw) return null;
    const d = JSON.parse(raw);
    if (!d || !Array.isArray(d.points)) return null;
    return {
      name: d.name || 'Clase sin título',
      duration: Number(d.duration) || 0,
      snap: [0, 1, 2, 5, 10].includes(Number(d.snap)) ? Number(d.snap) : 10,
      snapMode: normalizeSnapMode(d.snapMode),
      tsig: normalizeTsig(d.tsig),
      shape: normalizeShape(d.shape),
      fileName: d.fileName || '',
      desc: typeof d.desc === 'string' ? d.desc : '',
      ftp: Math.max(0, Math.min(600, Math.round(Number(d.ftp) || 0))),
      bike: (d.bike && typeof d.bike === 'string') ? d.bike : null,
      points: normalizePoints(d.points),
      savedAt: d.savedAt,
    };
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* utilidades                                                           */
/* ------------------------------------------------------------------ */

/** Modos válidos de la rejilla musical y compases que la app ofrece. */
export const SNAP_MODES = ['free', 'beat', 'half_beat', '2_beat', 'compas'];
const TSIGS = ['4/4', '3/4', '6/8', '2/4'];

export function normalizeSnapMode(m) {
  return SNAP_MODES.includes(m) ? m : 'free';
}
export function normalizeTsig(t) {
  return TSIGS.includes(t) ? t : '4/4';
}

/** 'blocks' = bloques de resistencia constante; 'line' = rampa (montaña). */
export function normalizeShape(s) {
  return s === 'blocks' ? 'blocks' : 'line';
}

export function fileBase(name) {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9-_ ]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .toLowerCase()
    .slice(0, 60);
}

const round2 = (n) => Math.round(n * 100) / 100;
