// video.js — exportación a vídeo: dibujo de fotogramas de la gráfica animada
// (vista completa o siguiendo el cursor) y códecs soportados por MediaRecorder.
//
// La grabación se hace "en vivo": los fotogramas se dibujan en un canvas y se
// capturan con captureStream(0) + requestFrame(), mientras el <audio> avanza en
// tiempo real capturado por un MediaStreamDestination. Por eso 1 minuto de clase
// ≈ 1 minuto de grabación, pero queda garantizada la sincronía audio/vídeo.

import { ZONES, clamp, formatTime, intensityAt, noteAt, nextChange, trendArrow, zoneOf, withAlpha } from './utils.js';
import { renderProfile, THEME, DEFAULT_FONT, MONO_FONT, roundRect } from './render.js';

/**
 * Formatos candidatos, en orden de preferencia.
 *  · 'web-mp4' → MP4 con códecs web (VP9/Opus dentro): Chrome/Edge y Firefox.
 *    Contenedor .mp4 pero los códecs no son H.264 (VLC, navegadores y Windows
 *    modernos sí; iPhone/QuickTime puede rechazarlo). Es lo más fiable si se
 *    quiere un .mp4: Firefox (desde v138) y Chrome lo graban de verdad.
 *  · 'h264aac' → MP4 real (H.264 + AAC): solo si el navegador lo afirma y lo
 *    codifica (Safari prácticamente siempre; Chrome/Firefox pueden anunciarlo
 *    sin poder codificarlo si falta el códec propietario del sistema).
 *  · 'webm'    → WEBM (VP8/VP9 + Opus): último recurso (Firefox antiguo).
 */
const CANDIDATES = [
  ['video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'mp4', 'h264aac'],
  ['video/mp4;codecs=avc1.64001F,mp4a.40.2', 'mp4', 'h264aac'],
  ['video/mp4;codecs=vp9,opus', 'mp4', 'web-mp4'],
  ['video/mp4;codecs=vp8,opus', 'mp4', 'web-mp4'],
  ['video/mp4', 'mp4', 'web-mp4'],
  ['video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'mp4', 'h264aac'],
  ['video/mp4;codecs=avc1.64001F,mp4a.40.2', 'mp4', 'h264aac'],
  ['video/webm;codecs=vp9,opus', 'webm', 'webm'],
  ['video/webm;codecs=vp9', 'webm', 'webm'],
  ['video/webm;codecs=vp8,opus', 'webm', 'webm'],
  ['video/webm', 'webm', 'webm'],
];

/** Todos los formatos que MediaRecorder dice soportar, en orden de preferencia. */
function allRecorderTypes() {
  if (typeof MediaRecorder === 'undefined') return [];
  const out = [];
  for (const [type, ext, kind] of CANDIDATES) {
    try {
      if (MediaRecorder.isTypeSupported(type)) out.push({ type, ext, kind });
    } catch {
      /* siguiente candidato */
    }
  }
  return out;
}

/** El mejor formato soportado (para el mensaje de la UI), o null. */
export function pickRecorderType() {
  return allRecorderTypes()[0] || null;
}

/**
 * Si el formato elegido lleva pista de audio. Cuando el grabador cae a un
 * formato solo de vídeo (porque el códec de audio no arrancó) la clase se
 * grabaría en silencio, y eso hay que decirlo en vez de dejar que se entere al
 * final viendo un vídeo mudo.
 * @param {{type: string}} [type]
 */
export function tieneAudio(type) {
  if (!type) return false;
  return /mp4a|opus|vorbis/i.test(type.type);
}

/** Cuánto se espera a que el grabador se asiente antes de fiarse de él. */
const ARRANQUE_MS = 200;

/**
 * Crea y arranca el MediaRecorder probando cada formato soportado.
 *
 * No basta con que `isTypeSupported` diga "sí", ni con que el grabador esté en
 * `recording` justo después de `start()`: hay navegadores que responden que sí y
 * un instante después se quedan en `inactive` sin lanzar ningún error. Pasa con
 * MP4 y audio AAC cuando el codificador no está disponible de verdad. Si no se
 * comprueba, la exportación arranca, la barra de progreso avanza y al final sale
 * un archivo vacío sin decir por qué.
 *
 * Por eso se arranca aquí y se espera a que se asiente: solo se devuelve un
 * grabador que sigue grabando. Devuelve {rec, type}, o null si ninguno vale.
 * @param {MediaStream} stream
 * @param {MediaRecorderOptions} [opts]
 * @returns {Promise<{rec: MediaRecorder, type: {type: string, ext: string, kind: string}}|null>}
 */
export async function createRecorder(stream, opts) {
  for (const type of allRecorderTypes()) {
    let rec = null;
    try {
      rec = new MediaRecorder(stream, { ...opts, mimeType: type.type });
      rec.start(100);
      // El fallo es asíncrono: hay que dar tiempo a que el códec se ponga en marcha.
      await new Promise((r) => setTimeout(r, ARRANQUE_MS));
      if (rec.state !== 'recording') {
        try { rec.stop(); } catch { /* ni llegó a grabar */ }
        continue; // este formato no vale: se prueba el siguiente
      }
      return { rec, type };
    } catch {
      try { rec?.stop(); } catch { /* no llegó a arrancar */ }
      /* pruebo el siguiente formato */
    }
  }
  return null;
}

/**
 * Ventana de "cámara que sigue al cursor": el playhead se mantiene al `anchor`
 * de la anchura y la ventana mira hacia delante (span ~ 2:30).
 */
export function followView(duration, t, span = 150, anchor = 0.25) {
  const dur = Math.max(0.001, duration || 0);
  let sp = span;
  if (sp > dur) sp = dur;
  let start = t - sp * anchor;
  if (start < 0) start = 0;
  let end = start + sp;
  if (end > dur) {
    end = dur;
    start = Math.max(0, dur - sp);
  }
  return { start, end };
}

/**
 * Dibuja un fotograma completo del vídeo: gráfica (misma rutina que el PNG) más
 * un HUD propio (nombre, tiempo + intensidad con el color de zona y una barra
 * de progreso en el borde inferior).
 * @param {CanvasRenderingContext2D} ctx
 * @param {Object} o
 * @param {(t:number)=>number} [o.bpmAt] BPM estimado en t. Lo aporta quien tenga
 *   el análisis; sin él el monitor dibuja la tarjeta sin BPM.
 * @returns {{start:number,end:number}} la vista usada
 */
export function drawExportFrame(ctx, o) {
  const {
    width,
    height,
    duration = 0,
    points = [],
    time = 0,
    follow = false,
    name = '',
    shape = 'line',
  } = o;
  const blocks = shape === 'blocks';
  const dur = Math.max(0.001, duration || 0);
  const mon = !!o.monitor;
  // Pantalla de reproducción: la gráfica y nada más. Sin la cabecera que esta
  // función añade encima (el nombre, el reloj y la intensidad), porque en un móvil
  // en vertical esa cabecera se come la parte de arriba y además pisa la
  // información de abajo. La información la pone el HUD, que sí se puede ocultar.
  const solo = !!o.minimal;
  const view = follow
    ? followView(dur, time, o.span, o.anchor)
    : { start: 0, end: dur };

  const plot = {
    left: Math.round(width * 0.055),
    right: width - 18,
    top: Math.round(height * (mon ? 0.255 : solo ? 0.035 : 0.09)),
    bottom: Math.round(height * (solo ? 0.965 : 0.9)),
  };

  // mode: 'all' (todo) · 'static' (fondo sin cursor, se cachea) · 'cursor' (pega `base` y dibuja solo la bici)
  const mode = o.mode || 'all';
  if (mode === 'cursor' && o.base) ctx.drawImage(o.base, 0, 0);
  renderProfile(ctx, {
    width,
    height,
    plot,
    duration: dur,
    view,
    points,
    playhead: mode === 'static' ? null : time,
    mode,
    background: mode !== 'cursor',
    header: false,
    frame: mode !== 'cursor',
    bikeSize: o.bikeSize ?? Math.round(height * 0.018),
    zoneLabels: width >= 1280,
    labelSize: o.labelSize ?? (width >= 1920 ? 15 : 13),
    pointRadius: o.pointRadius ?? (width >= 1920 ? 6 : 5),
    shape,
  });
  if (mode === 'static') return view;

  const theme = THEME;
  const v = intensityAt(points, time, { step: blocks });
  const z = zoneOf(v);

  if (mon) {
    drawMonitor(ctx, { width, height, points, time, dur, name, plot, v, z, bpmAt: o.bpmAt });
    return view;
  }
  // Pantalla de reproducción: aquí se acaba. Todo lo de abajo es la cabecera con
  // el nombre de la clase, el reloj y la intensidad, que es justo lo que no debe
  // verse en esa pantalla (y que además salía con el nombre por defecto cuando se
  // le pasaba la cadena vacía).
  if (solo) return view;

  /* nombre (arriba a la izquierda) */
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = DEFAULT_FONT(Math.max(16, Math.round(height * 0.042)), 700);
  ctx.fillStyle = theme.header;
  ctx.fillText(name || 'Clase de Cadence', plot.left, Math.round(plot.top * 0.5));

  /* tiempo + intensidad (arriba a la derecha) */
  const txt = `${formatTime(time, { forceHours: dur >= 3600 })} · ${Math.round(v)} %`;
  ctx.font = MONO_FONT(Math.max(14, Math.round(height * 0.035)), 700);
  const tw = ctx.measureText(txt).width;
  const chipH = Math.round(height * 0.062);
  const chipY = Math.round(plot.top * 0.52);
  const chipW = tw + 26;
  const chipX = width - chipW - 18;
  ctx.fillStyle = withAlpha(theme.bg, 0.85);
  roundRect(ctx, chipX, chipY - chipH, chipW, chipH, 10);
  ctx.fill();
  ctx.fillStyle = z.color;
  const sw = Math.round(chipH * 0.42);
  ctx.fillRect(chipX + 12, chipY - chipH / 2 - sw / 2, sw, sw);
  ctx.fillStyle = theme.header;
  ctx.fillText(txt, chipX + 22, chipY);

  drawProgressBar(ctx, width, height, time, dur, z);
  return view;
}

function wrapText(ctx, text, maxW, maxLines) {
  const words = String(text).split(/\s+/).filter(Boolean), lines = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? cur + ' ' + w : w;
    if (ctx.measureText(t).width <= maxW || !cur) cur = t;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    lines.length = maxLines;
    let l = lines[maxLines - 1];
    while (l.length > 1 && ctx.measureText(l + '…').width > maxW) l = l.slice(0, -1);
    lines[maxLines - 1] = l + '…';
  }
  return lines;
}

/**
 * Barra de progreso en el borde inferior, teñida con el color de la zona actual.
 * @param {CanvasRenderingContext2D} ctx
 */
function drawProgressBar(ctx, W, H, time, dur, z) {
  const pct = dur > 0 ? clamp(time / dur, 0, 1) : 0;
  ctx.fillStyle = 'rgba(255,255,255,0.09)';
  ctx.fillRect(0, H - 3, W, 3);
  ctx.fillStyle = withAlpha(z.color, 0.9);
  ctx.fillRect(0, H - 3, Math.round(W * pct), 3);
}

function resistanceLabel(v) {
  if (v < 20) return 'Baja';
  if (v < 40) return 'Media-baja';
  if (v < 60) return 'Media';
  if (v < 80) return 'Media-alta';
  return 'Alta';
}

/**
 * Barra superior de datos del monitor de instructor / vídeo exportado:
 * ZONA (%), CADENCIA (rpm), RESISTENCIA, CAMBIO y DESCANSO.
 * @param {CanvasRenderingContext2D} ctx
 */
function drawMonitor(ctx, m) {
  const { width: W, height: H, points, time, dur, name, plot, v, z } = m;
  const theme = THEME, u = H / 720;
  const top = Math.round(H * 0.016), h = Math.round(H * 0.145), gap = Math.round(8 * u);
  const { prev, next: nx, secs: cnt } = nextChange(points, time);
  const age = prev && points.indexOf(prev) > 0 ? time - prev.t : 99;
  const fresh = age < 3.5;
  const warn = cnt != null && cnt <= 10, urgent = cnt != null && cnt <= 3;

  // Próximo descanso: siguiente punto en Z1/Z2 o con nota "descanso", o fin de bloque
  const nextRest = points.find((p) => p.t > time + 0.05 && (p.i < 35 || /descanso/i.test(p.note || '')));
  const restSecs = nextRest ? Math.max(0, nextRest.t - time) : Math.max(0, dur - time);

  const bpmv = m.bpmAt ? m.bpmAt(time) : 0;
  const segPt = prev || points[0];
  const rpm = segPt && segPt.c ? segPt.c : Math.round(70 + (v / 100) * 34);
  const resTxt = resistanceLabel(v);

  const x0 = plot.left, x1 = plot.right, tw = x1 - x0;
  const cols = 5;
  const cw = Math.floor((tw - gap * (cols - 1)) / cols);
  const tile = (i, accentCol) => {
    const x = x0 + i * (cw + gap);
    ctx.fillStyle = '#1B1A18';
    roundRect(ctx, x, top, cw, h, 4 * u);
    ctx.fill();
    ctx.lineWidth = Math.max(1, 1.2 * u);
    ctx.strokeStyle = accentCol || 'rgba(255,255,255,0.12)';
    roundRect(ctx, x, top, cw, h, 4 * u);
    ctx.stroke();
    return x;
  };
  const label = (x, t, col) => {
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = DEFAULT_FONT(Math.round(11 * u), 600);
    ctx.fillStyle = col || theme.label;
    ctx.fillText(t, x + 12 * u, top + 20 * u);
  };

  // 1. ZONA (%)
  const xZ = tile(0, fresh ? z.color : null);
  label(xZ, `ZONA · ${z.label.toUpperCase()}`, z.color);
  ctx.font = MONO_FONT(Math.round(44 * u), 700);
  ctx.fillStyle = z.color;
  ctx.fillText(`${Math.round(v)}%`, xZ + 12 * u, top + 68 * u);

  // 2. CADENCIA (rpm)
  const xC = tile(1);
  label(xC, bpmv ? `CADENCIA · ${bpmv} BPM` : 'CADENCIA');
  ctx.font = MONO_FONT(Math.round(44 * u), 700);
  ctx.fillStyle = theme.header;
  ctx.fillText(`${rpm} rpm`, xC + 12 * u, top + 68 * u);

  // 3. RESISTENCIA
  const xR = tile(2);
  label(xR, 'RESISTENCIA');
  ctx.font = MONO_FONT(Math.round(32 * u), 700);
  ctx.fillStyle = theme.header;
  ctx.fillText(resTxt, xR + 12 * u, top + 66 * u);

  // 4. CAMBIO (cuenta atrás al próximo cambio de método)
  const xM = tile(3, urgent ? theme.danger : warn ? theme.accent : null);
  const curNote = noteAt(points, time);
  label(xM, nx?.note ? `CAMBIO · ${nx.note.toUpperCase()}` : 'CAMBIO', urgent ? '#E47A73' : warn ? theme.accent : null);
  ctx.font = MONO_FONT(Math.round(44 * u), 700);
  ctx.fillStyle = urgent ? '#E47A73' : warn ? theme.accent : theme.header;
  ctx.fillText(nx ? formatTime(cnt) : 'FIN', xM + 12 * u, top + 68 * u);
  if (curNote) {
    ctx.font = DEFAULT_FONT(Math.round(12 * u), 500);
    ctx.fillStyle = theme.dim;
    ctx.fillText(wrapText(ctx, curNote, cw - 24 * u, 1)[0], xM + 12 * u, top + h - 10 * u);
  }

  // 5. DESCANSO (cuenta atrás)
  const xD = tile(4);
  label(xD, nextRest ? 'DESCANSO' : 'FIN DE BLOQUE');
  ctx.font = MONO_FONT(Math.round(44 * u), 700);
  ctx.fillStyle = theme.header;
  ctx.fillText(formatTime(restSecs), xD + 12 * u, top + 68 * u);

  // Nombre arriba del plot + tiempos abajo (izquierda transcurrido, derecha total)
  const ry = Math.round(plot.top - 10 * u);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.font = DEFAULT_FONT(Math.round(16 * u), 600);
  ctx.fillStyle = theme.header;
  ctx.fillText(wrapText(ctx, name || 'Clase de Cadence', tw * 0.65, 1)[0], plot.left, ry);

  const by = H - Math.round(14 * u);
  ctx.font = MONO_FONT(Math.round(20 * u), 700);
  ctx.fillStyle = theme.header;
  ctx.textAlign = 'left';
  ctx.fillText(formatTime(time, { forceHours: dur >= 3600 }), plot.left, by);
  ctx.textAlign = 'right';
  ctx.fillStyle = theme.label;
  ctx.fillText(formatTime(dur, { forceHours: dur >= 3600 }), plot.right, by);

  drawProgressBar(ctx, W, H, time, dur, z);
}