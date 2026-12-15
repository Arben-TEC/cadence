// render.js — dibujado del perfil (bandas de zona, waveform, área, línea, puntos,
// cursor). Es una función pura sobre un contexto 2D, de modo que la misma
// rutina sirve para el canvas interactivo y para la exportación PNG.

import { ZONES, withAlpha, clamp, formatTime, intensityAt, zoneOf } from './utils.js';

/**
 * Colores del canvas. Deben coincidir con los tokens de styles.css: el lienzo se
 * pinta a mano y no hereda nada del CSS, así que cualquier diferencia se ve como
 * un canto entre la gráfica y el marco que la rodea.
 *
 * Estos valores eran los del tema «el dorsal» (tinta cálida, papel crema) que se
 * revirtió en 4b89b3c, pero el revert solo tocó la hoja de estilos: aquí se
 * quedaron los crema `#f1ede4` y los grises cálidos, sobre un fondo `#121211`
 * que no es el `--bg-2` de la app.
 */
export const THEME = {
  bg: '#131211',
  grid: 'rgba(255, 255, 255, 0.05)',
  gridStrong: 'rgba(255, 255, 255, 0.14)',
  axisText: '#6D6860',
  label: '#9C968C',
  line: '#ECE8E1',
  wave: '#9C968C',
  playhead: '#ECE8E1',
  header: '#ECE8E1',
  dim: '#6D6860',
  accent: '#33C46E',
  danger: '#C23B32',
};

export const DEFAULT_FONT = (px, weight = 400) =>
  `${weight} ${px}px "IBM Plex Sans", system-ui, -apple-system, sans-serif`;
export const MONO_FONT = (px, weight = 600) =>
  `${weight} ${px}px "Barlow Condensed", "IBM Plex Sans", sans-serif`;

/**
 * Ancho ya medido de un texto, por texto y por fuente.
 *
 * Medir texto es la operación más lenta del lienzo (hay que dar forma a cada
 * letra) y las notas de los puntos se dibujan en cada repintado. Como el
 * texto y la fuente no cambian, el ancho se guarda y se reutiliza.
 *
 * @type {Map<string, number>}
 */
const anchoNotas = new Map();

/**
 * @typedef {Object} RenderOpts
 * @property {number} width  ancho en px lógicos
 * @property {number} height alto en px lógicos
 * @property {{left:number,right:number,top:number,bottom:number}} plot
 * @property {number} duration duración total en segundos
 * @property {{start:number,end:number}} view ventana visible
 * @property {{t:number,i:number,note?:string}[]} points
 * @property {number|null} [playhead] tiempo del cursor
 * @property {number} [timeStep] intervalo forzado de marcas de tiempo
 * @property {boolean} [header] dibuja título/subtítulo
 * @property {string} [title]
 * @property {string} [subtitle]
 * @property {boolean} [background] pinta el fondo
 * @property {number} [pointRadius]
 * @property {number} [labelSize]
 * @property {number} [selected] índice del punto seleccionado
 * @property {{t:number,i:number}|null} [hover] crosshair de inspección
 * @property {number[]} [markers] líneas de referencia (segundos)
 * @property {number} [bikeSize] diámetro de rueda de la bici (px)
 * @property {'line'|'blocks'} [shape] 'blocks' dibuja bloques de resistencia
 *   constante (escalón) en vez de la rampa de la montaña
 */

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {RenderOpts} o
 */
export function renderProfile(ctx, o) {
  const {
    width,
    height,
    plot,
    duration,
    points = [],
    playhead = null,
    header = false,
    title = '',
    subtitle = '',
    background = true,
    timeStep = null,
    selected = -1,
    hover = null,
    markers = null,
    pointRadius = 4.5,
    labelSize = 11,
    footer = '',
  } = o;

  const view = o.view || { start: 0, end: duration };
  // 'blocks' = cada punto es un bloque de resistencia constante hasta el
  // siguiente; 'line' (por defecto) = rampa interpolada (montaña).
  const blockMode = o.shape === 'blocks';
  const dur = Math.max(0.001, duration || 0);
  const span = Math.max(0.001, view.end - view.start);
  const pw = plot.right - plot.left;
  const ph = plot.bottom - plot.top;
  const theme = { ...THEME, ...(o.theme || {}) };

  if (background) {
    ctx.save();
    ctx.fillStyle = theme.bg;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  const X = (t) => plot.left + ((t - view.start) / span) * pw;
  const Y = (v) => plot.bottom - (clamp(v, 0, 100) / 100) * ph;
  const tAt = (x) => view.start + ((x - plot.left) / pw) * span;
  const vAt = (y) => ((plot.bottom - y) / ph) * 100;

  /* ---------------- bandas de zona ---------------- */
  ctx.save();
  ctx.beginPath();
  ctx.rect(plot.left, plot.top, pw, ph);
  ctx.clip();

  if (o.mode !== 'cursor') {
  for (const z of ZONES) {
    const yTop = Y(z.hi);
    const yBot = Y(z.lo);
    ctx.fillStyle = withAlpha(z.color, 0.11);
    ctx.fillRect(plot.left, yTop, pw, yBot - yTop);
  }

  /* ---------------- rejilla + ejes ---------------- */
  const step = timeStep || pickTimeStep(span, pw);
  ctx.lineWidth = 1;
  ctx.font = MONO_FONT(labelSize, 600);
  const first = Math.ceil(view.start / step) * step;
  for (let t = first; t <= view.end + 1e-6; t += step) {
    const x = Math.round(X(t)) + 0.5;
    const major = Math.abs(t % 300) < 1e-6;
    ctx.strokeStyle = major ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.035)';
    ctx.beginPath();
    ctx.moveTo(x, plot.top);
    ctx.lineTo(x, plot.bottom);
    ctx.stroke();
    if (o.axis !== false) {
      const timeTxt = formatTime(t, { forceHours: dur >= 3600 });
      ctx.fillStyle = major ? theme.label : theme.axisText;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(timeTxt, x, plot.top - 4);
      ctx.textBaseline = 'top';
      ctx.fillText(timeTxt, x, plot.bottom + 5);
    }
  }

  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (const z of ZONES) {
    const y = Y(z.lo + (z.hi - z.lo) / 2);
    ctx.strokeStyle = withAlpha(z.color, 0.25);
    ctx.beginPath();
    ctx.moveTo(plot.left, Math.round(Y(z.lo)) + 0.5);
    ctx.lineTo(plot.right, Math.round(Y(z.lo)) + 0.5);
    ctx.stroke();
    ctx.font = MONO_FONT(labelSize, 600);
    ctx.fillStyle = withAlpha(z.color, 0.95);
    ctx.fillText(String(z.lo), plot.left - 8, Y(z.lo));
    ctx.fillText(String(z.hi), plot.left - 8, Y(z.hi));
    if (o.zoneLabels !== false && pw > 420) {
      ctx.textAlign = 'left';
      ctx.fillStyle = withAlpha(z.color, 0.78);
      ctx.font = MONO_FONT(labelSize + 1, 700);
      ctx.fillText(`${z.label.toUpperCase()} · ${z.short}%`, plot.left + 8, y);
      ctx.textAlign = 'right';
    }
  }

  if (markers?.length) {
    ctx.save();
    ctx.strokeStyle = withAlpha(theme.label, 0.16);
    ctx.beginPath();
    for (const t of markers) {
      const x = X(t);
      if (x < plot.left || x > plot.right) continue;
      ctx.moveTo(x, plot.top);
      ctx.lineTo(x, plot.bottom);
    }
    ctx.stroke();
    ctx.restore();
  }

  /* ---------------- área rellena por zonas ---------------- */
  const segs = points.length > 0 ? buildSegments(points, dur) : [];
  if (points.length > 0) {
    for (const s of segs) {
      ctx.beginPath();
      if (blockMode) {
        ctx.rect(X(s.t0), Y(s.v0), Math.max(0, X(s.t1) - X(s.t0)), plot.bottom - Y(s.v0));
      } else {
        ctx.moveTo(X(s.t0), plot.bottom);
        ctx.lineTo(X(s.t0), Y(s.v0));
        ctx.lineTo(X(s.t1), Y(s.v1));
        ctx.lineTo(X(s.t1), plot.bottom);
        ctx.closePath();
      }
      ctx.fillStyle = withAlpha(s.color, blockMode ? 0.78 : 0.22);
      ctx.fill();
    }
  }

  /* ---------------- línea ---------------- */
  if (points.length > 0) {
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.lineWidth = 2.5;
    for (const s of segs) {
      ctx.strokeStyle = s.color;
      ctx.beginPath();
      if (blockMode) {
        ctx.moveTo(X(s.t0), Y(s.v0));
        ctx.lineTo(X(s.t1), Y(s.v0));
        ctx.lineTo(X(s.t1), Y(s.v1));
      } else {
        ctx.moveTo(X(s.t0), Y(s.v0));
        ctx.lineTo(X(s.t1), Y(s.v1));
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  /* ---------------- puntos ---------------- */
  for (let idx = 0; idx < points.length; idx++) {
    const p = points[idx];
    const x = X(p.t);
    if (x < plot.left - 12 || x > plot.right + 12) continue;
    const y = Y(p.i);
    const z = zoneOf(p.i);
    const isHov = o.hovered === idx;
    const isSel = idx === selected;
    const r = isSel ? pointRadius + 2 : isHov ? pointRadius + 1.2 : pointRadius;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = isSel ? '#33C46E' : theme.bg;
    ctx.fill();
    ctx.lineWidth = isSel ? 2 : 1.8;
    ctx.strokeStyle = isSel ? '#ECE8E1' : z.color;
    ctx.stroke();
  }

  /* ---------------- etiquetas de nota de cada punto ---------------- */
  const noteFont = o.noteSize || 9;
  ctx.font = DEFAULT_FONT(noteFont, 500);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  // Medir un texto es de lo más caro que hay en un lienzo: el navegador tiene
  // que dar forma a cada letra cada vez. Con una clase de 200 puntos con
  // nota, medir en cada repintado era la mitad del fotograma (6,5 ms de los
  // 6,5: sin notas el repintado bajaba a 3,1 ms). El ancho se mide una vez y
  // se guarda: el texto y la fuente no cambian entre repintados.
  const fuenteNota = ctx.font;
  for (let idx = 0; idx < points.length; idx++) {
    const p = points[idx];
    const x = X(p.t);
    if (!p.note || x < plot.left - 4 || x > plot.right + 4) continue;
    const y = Y(p.i);
    const z = zoneOf(p.i);
    const clave = `${p.note}\u0000${fuenteNota}`;
    let ancho = anchoNotas.get(clave);
    if (ancho === undefined) {
      ancho = ctx.measureText(p.note).width;
      // La caché no crece sin límite: si se llenara, se tira entera y se
      // vuelve a medir. Con las notas de una clase no llega a pasar.
      if (anchoNotas.size > 500) anchoNotas.clear();
      anchoNotas.set(clave, ancho);
    }
    const tw = Math.min(ancho, pw - 16);
    const nw = tw + 10;
    let nx = clamp(x - nw / 2, plot.left, plot.right - nw);
    const ny = Math.min(y + pointRadius + 5, plot.bottom - 14);
    ctx.fillStyle = 'rgba(0,0,0,0.85)';
    roundRect(ctx, nx, ny, nw, 13, 4);
    ctx.fill();
    ctx.strokeStyle = withAlpha(z.color, 0.55);
    ctx.lineWidth = 1;
    roundRect(ctx, nx, ny, nw, 13, 4);
    ctx.stroke();
    ctx.fillStyle = withAlpha(z.color, 0.95);
    ctx.fillText(p.note, nx + nw / 2, ny + 2, nw - 6);
  }

  } // fin de la capa estática (modo 'cursor': solo el cursor)

  /* ---------------- cursor de reproducción (bicicleta) ---------------- */
  if (playhead != null && playhead >= view.start - 1 && playhead <= view.end + 1) {
    const x = Math.round(X(playhead)) + 0.5;
    const cur = intensityAt(points, playhead, { step: blockMode });
    const y = Y(cur);
    ctx.save();
    // línea tenue de guía
    ctx.strokeStyle = withAlpha(theme.playhead, 0.3);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(x, plot.top - 4);
    ctx.lineTo(x, plot.bottom);
    ctx.stroke();
    // bicicleta: se apoya y gira sobre el segmento. El pivote es el punto de
    // apoyo (x,y), que es donde la rueda toca la línea: así el tyre nunca se
    // sale de la curva, ni siquiera en bajadas muy pronunciadas.
    const bikeSize = o.bikeSize || 13;
    // en bloques la superficie es horizontal: la bici no se inclina
    const { angle } = blockMode ? { angle: 0 } : segmentSlope(points, playhead, dur, X, Y);
    ctx.save();
    if (angle) {
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.translate(-x, -y);
    }
    drawBike(ctx, x, y - bikeSize / 2, bikeSize, wheelRot(playhead));
    ctx.restore();
    // Puntos de referencia Bestcycling:
    //   · verde (#33C46E)   = posición actual ("tú")
    //   · azul (#4C7FB8)    = próximo cambio / destino
    //   · negro (#131211)   = fin de bloque / sesión
    if (points.length > 0) {
      const nextPt = points.find((p) => p.t > playhead + 0.05);
      const endPt = points[points.length - 1];
      const drawRefDot = (tx, ty, fill, stroke) => {
        if (tx < plot.left - 6 || tx > plot.right + 6) return;
        ctx.beginPath();
        ctx.arc(tx, ty, 5, 0, Math.PI * 2);
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = stroke;
        ctx.stroke();
      };
      if (endPt) drawRefDot(X(endPt.t), Y(endPt.i), '#131211', '#ECE8E1');
      if (nextPt) drawRefDot(X(nextPt.t), Y(nextPt.i), '#4C7FB8', '#ECE8E1');
      drawRefDot(x, y, '#33C46E', '#131211');
    }
    // burbuja tiempo · intensidad (blanco hueso, nunca verde)
    ctx.font = MONO_FONT(labelSize + 1, 700);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    const txt = `${formatTime(playhead, { forceHours: dur >= 3600 })} · ${Math.round(cur)}%`;
    const w = ctx.measureText(txt).width + 14;
    let bx = x - w / 2;
    bx = clamp(bx, plot.left, plot.right - w);
    const by = clamp(y - bikeSize * 1.5, plot.top + 18, plot.bottom - 4);
    ctx.fillStyle = 'rgba(19,18,17,0.92)';
    roundRect(ctx, bx, by - 16, w, 17, 4);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = theme.playhead;
    ctx.fillText(txt, bx + w / 2, by - 1);
    ctx.restore();
  }

  /* ---------------- crosshair de inspección ---------------- */
  if (hover) {
    const hx = X(hover.t);
    if (hx >= plot.left && hx <= plot.right) {
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = 'rgba(244,244,245,0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hx, plot.top);
      ctx.lineTo(hx, plot.bottom);
      ctx.stroke();
      ctx.restore();
    }
  }
  ctx.restore(); // fin del clip del plot

  /* ---------------- marco ---------------- */
  if (o.frame !== false) {
    ctx.strokeStyle = theme.gridStrong;
    ctx.lineWidth = 1;
    ctx.strokeRect(
      Math.round(plot.left) + 0.5,
      Math.round(plot.top) + 0.5,
      Math.round(pw),
      Math.round(ph)
    );
  }

  /* ---------------- cabecera / pie ---------------- */
  if (header) {
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = theme.header;
    ctx.font = DEFAULT_FONT(o.titleSize || 30, 700);
    ctx.fillText(title, plot.left, (o.titleSize || 30) + 14);
    if (subtitle) {
      ctx.fillStyle = theme.dim;
      ctx.font = DEFAULT_FONT(o.subtitleSize || 16, 500);
      ctx.fillText(subtitle, plot.left, (o.titleSize || 30) + 42);
    }
  }
  if (footer) {
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = theme.dim;
    ctx.font = DEFAULT_FONT(o.footerSize || 14, 500);
    ctx.fillText(footer, plot.left, height - 24);
  }
  if (o.footerRight) {
    ctx.textAlign = 'right';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = theme.dim;
    ctx.font = DEFAULT_FONT(o.footerSize || 14, 500);
    ctx.fillText(o.footerRight, plot.right, height - 24);
  }

  return { X, Y, tAt, vAt };
}

/** Segmentos de la montaña (con extremos constantes fuera de los puntos). */
export function buildSegments(points, duration) {
  if (!points.length) return [];
  const segs = [];
  const dur = duration > 0 ? duration : points[points.length - 1].t;
  if (points[0].t > 0) {
    segs.push(makeSeg(0, points[0].t, points[0].i, points[0].i));
  }
  for (let i = 0; i < points.length - 1; i++) {
    segs.push(makeSeg(points[i].t, points[i + 1].t, points[i].i, points[i + 1].i));
  }
  const last = points[points.length - 1];
  if (last.t < dur) segs.push(makeSeg(last.t, dur, last.i, last.i));
  return segs;
}

function makeSeg(t0, t1, v0, v1) {
  const z = zoneOf((v0 + v1) / 2);
  return { t0, t1, v0, v1, color: z.color, zone: z };
}

/** Pendiente del segmento que contiene a `t`: {angle (rad), slope (px/px)}. */
export function segmentSlope(points, t, dur, X, Y) {
  if (!points.length || t == null) return { angle: 0, slope: 0 };
  const seg = buildSegments(points, dur).find((s) => t >= s.t0 && t <= s.t1);
  if (!seg) return { angle: 0, slope: 0 };
  const dx = X(seg.t1) - X(seg.t0);
  const dy = Y(seg.v1) - Y(seg.v0);
  if (dx === 0) return { angle: 0, slope: 0 };
  return { angle: clamp(Math.atan2(dy, dx), -Math.PI / 6, Math.PI / 6), slope: dy / dx };
}

/** Paso de las marcas de tiempo según el ancho visible (aprox. 92 px por marca). */
export function pickTimeStep(span, plotWidth) {
  const targetPx = 92;
  const steps = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];
  const secPerPx = span / Math.max(1, plotWidth);
  for (const s of steps) if (s / secPerPx >= targetPx) return s;
  return steps[steps.length - 1];
}

export function roundRect(ctx, x, y, w, h, r) {
  // El radio nunca puede ser negativo: arcTo() falla con IndexSizeError, y
  // pasa cuando el ancho o el alto son negativos (un lienzo plegado deja el
  // área de dibujo a cero y los tamaños salen en negativo).
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  const ancho = Math.max(0, w);
  const alto = Math.max(0, h);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + ancho, y, x + ancho, y + alto, rr);
  ctx.arcTo(x + ancho, y + alto, x, y + alto, rr);
  ctx.arcTo(x, y + alto, x, y, rr);
  ctx.arcTo(x, y, x + ancho, y, rr);
  ctx.closePath();
}

/**
 * Ángulo de las ruedas según el tiempo (una vuelta cada ~2,4 s de música).
 * @param {number} t segundos
 * @param {number} period segundos por vuelta
 */
export function wheelRot(t, period = 2.4) {
  const p = Math.max(0.1, period || 2.4);
  const tt = Number.isFinite(t) ? t : 0;
  return ((tt % p) / p) * Math.PI * 2;
}

/**
 * Dibuja una bicicleta pequeña (estilo icono) con las ruedas rodando.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x eje trasero
 * @param {number} y centro de las ruedas (la bici se apoya en y + size/2)
 * @param {number} size diámetro de rueda en px
 * @param {number} rot ángulo de los radios/bielas (rad)
 */
export function drawBike(ctx, x, y, size, rot) {
  if (!(size > 4) || !ctx) return;
  const r = size / 2;
  const u = size;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  /**
   * Una sola rueda de bici, discreta y limpia: llanta, radios y buje.
   * Sin cuadro, sillín, manillar ni bielas. El pivote es el centro de la
   * rueda, así que la rueda nunca se sale de la curva.
   */
  const cx = x;
  const cy = y;
  const R = r;                 // radio exterior (llanta)
  const rim = R - Math.max(1.6, u * 0.05); // radio de la llanta
  const hub = Math.max(1.5, u * 0.07);     // radio del buje

  /* neumático (negro, se funde con el fondo) */
  ctx.lineWidth = Math.max(2, u * 0.09);
  ctx.strokeStyle = 'rgba(0,0,0,0.85)';
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.stroke();

  /* llanta (blanco tenue) */
  ctx.lineWidth = Math.max(1.2, u * 0.045);
  ctx.strokeStyle = 'rgba(244,244,245,0.95)';
  ctx.beginPath();
  ctx.arc(cx, cy, rim, 0, Math.PI * 2);
  ctx.stroke();

  /* radios (12, giran con rot) */
  ctx.strokeStyle = 'rgba(244,244,245,0.8)';
  ctx.lineWidth = Math.max(0.85, u * 0.028);
  const spokes = 12;
  for (let k = 0; k < spokes; k++) {
    const a = rot + k * ((Math.PI * 2) / spokes);
    const x1 = cx + Math.cos(a) * hub;
    const y1 = cy + Math.sin(a) * hub;
    const x2 = cx + Math.cos(a) * rim;
    const y2 = cy + Math.sin(a) * rim;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  /* buje (negro) */
  ctx.fillStyle = '#000000';
  ctx.beginPath();
  ctx.arc(cx, cy, hub, 0, Math.PI * 2);
  ctx.fill();

  /* pequeño detalle: tapa del buje (blanco tenue) */
  ctx.fillStyle = 'rgba(244,244,245,0.6)';
  ctx.beginPath();
  ctx.arc(cx, cy, Math.max(0.8, u * 0.035), 0, Math.PI * 2);
  ctx.fill();
    ctx.restore();
}
