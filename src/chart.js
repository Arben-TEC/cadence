// chart.js — canvas interactivo: waveform de fondo, montaña de intensidad,
// puntos arrastrables, zoom/scroll, minimapa y cursor de reproducción.

import {
  ZONES,
  MIN_SPAN,
  clamp,
  clampView,
  viewAround,
  zoomView,
  snapTime,
  intensityAt,
  toBlockLevel,
  stepBlockLevel,
  cadenciaDe,
  CADENCIA_MAX,
  withAlpha,
  formatTime,
  zoneOf,
} from './utils.js';
import { detectaSilencios } from './energia.js';
import {
  renderProfile,
  pickTimeStep,
  roundRect,
  THEME,
  MONO_FONT,
  DEFAULT_FONT,
} from './render.js';
import { getSnapInterval, getBeatGrid } from './beatsnap.js';
import { uiSound } from './sound.js';

const MIN_GAP = 0.05; // separación mínima entre puntos (s)
const HIT_R = 18; // radio de acierto (px) - aumentado para facilitar arrastrar
const MINIMAP_H = 30;
/** La tira de energía del audio: alto en px y hueco que deja con la montaña. */
const ENERGIA_ALTO = 12;
const ENERGIA_SEPARACION = 20;
const DEFAULT_DURATION = 45 * 60;

export class IntensityChart {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {Object} [h] manejadores: onChange, onAdd, onDelete, onSeek,
   *                   onSelect, onView, onHover, onStatus
   */
  constructor(canvas, h = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.h = h;

    this.points = [];
    this.duration = 0;
    this.view = { start: 0, end: 60 };
    this.snap = 10;
    // Rejilla musical: si `beat.mode` no es 'free' y hay BPM, manda sobre el
    // ajuste en segundos (los puntos caen en beats/compases de la música).
    this.beat = { mode: 'free', tsig: '4/4', bpm: 0 };
    this.mode = 'edit';
    // 'line' = montaña (rampa interpolada); 'blocks' = bloques de resistencia
    this.shape = 'line';
    this.playhead = 0;
    this.selected = -1;
    this.hovered = -1;
    this.bikeSize = 13;
    this.hoverT = null;
    this.hoverV = null;
    this.wasPlayingAtDrop = false;
    this.dpr = 1;
    this.W = 0;
    this.H = 0;
    this.plot = { left: 56, right: 100, top: 26, bottom: 100 };
    this._raf = 0;
    this._pointers = new Map();
    this._ignorePtrs = new Set();
    this._silhouette = null;

    this._bindEvents();
    this._resize = this._resize.bind(this);
    this._resize();
    if (typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver(() => this._resize());
      this._ro.observe(canvas.parentElement || canvas);
    }
    window.addEventListener('resize', this._resize);
  }

  /* ------------------------------------------------ estado público */
  get totalDuration() {
    return this.duration > 0 ? this.duration : DEFAULT_DURATION;
  }

  setDuration(d) {
    this.duration = d > 0 ? d : 0;
    this._silhouette = null;
    this.fit();
  }

  setPoints(points) {
    this.points = points;
    this._silhouette = null;
    this.requestDraw();
  }

  setNote(idx, note) {
    const p = this.points[idx];
    if (!p) return;
    const clean = typeof note === 'string' ? note.trim().slice(0, 60) : '';
    if (p.note === clean) return;
    const np = this.points.slice();
    np[idx] = { ...p, note: clean };
    this.points = np;
    this._silhouette = null;
    uiSound.drag(idx);
    this.h?.onChange?.(this.points, false);
    this.requestDraw();
  }

  /**
   * Cadencia objetivo de un punto (rpm). 0 = la que corresponda a su
   * intensidad.
   * @param {number} idx
   * @param {number} rpm
   */
  setCadencia(idx, rpm) {
    const p = this.points[idx];
    if (!p) return;
    const c = Math.round(clamp(Number(rpm) || 0, 0, CADENCIA_MAX));
    if ((p.c || 0) === c) return;
    const np = this.points.slice();
    np[idx] = { ...p, c };
    this.points = np;
    this._silhouette = null;
    uiSound.drag(i);
    this.h?.onChange?.(this.points, false);
    this.requestDraw();
  }

  getPoints() {
    return this.points;
  }

  setSnap(s) {
    this.snap = s;
    this.requestDraw();
  }
  /** Ajusta a la rejilla de compás: {mode, tsig, bpm}. Sin BPM, no hace nada. */
  setBeat(cfg) {
    this.beat = { ...this.beat, ...(cfg || {}) };
    this.requestDraw();
  }
  /** BPM vigente en t: el que le pasa main (varía por tramo) o el fijo del ajuste. */
  beatBpmAt(t = 0) {
    return this.beat.bpmAt ? this.beat.bpmAt(t) : this.beat.bpm;
  }
  /** Intervalo de la rejilla activa en segundos, o 0 si no hay rejilla. */
  beatInterval(t = 0) {
    return getSnapInterval(this.beatBpmAt(t), this.beat.tsig, this.beat.mode) || 0;
  }
  /** Etiqueta corta del ajuste activo, para el HUD. */
  /**
   * Etiqueta del HUD: qué manda sobre los tiempos. En bloques se anuncia el
   * modo antes que el ajuste, porque es lo que cambia cómo se lee la gráfica.
   */
  snapLabel() {
    const b = this.beatLabel();
    if (this.isBlocks) return b ? `bloques · ${b}` : `bloques · ${this.snap ? `ajuste ${this.snap}s` : 'libre'}`;
    if (b) return b;
    return this.snap ? `ajuste ${this.snap}s` : 'libre';
  }
  /** Texto del ajuste musical, o vacío si la rejilla musical no está activa. */
  beatLabel() {
    const bpm = this.beatBpmAt(this.playhead);
    const unit = { compas: 'compás', beat: 'beat', half_beat: '½ beat', '2_beat': '2 beats' }[this.beat.mode];
    if (!unit) return '';
    // rejilla elegida pero sin BPM (sin MP3 cargado o sin analizar): se dice, porque
    // si no el HUD seguiría anunciando el ajuste en segundos, que ya no manda
    return bpm > 0 ? `${unit} ${this.beat.tsig} · ${Math.round(bpm)}` : `${unit} ${this.beat.tsig} · sin BPM`;
  }
  /**
   * Marcas de la rejilla musical dentro de la vista actual. Vacía si el BPM no
   * se distingue (demasiado juntos) o si no hay rejilla activa.
   */
  /**
   * Las marcas de la rejilla: dónde van a caer los puntos.
   *
   * Con la rejilla musical son los beats o los compases. Con un ajuste en
   * segundos son los múltiplos de ese ajuste (1, 2, 5 o 10 segundos). Se
   * ven solo si hay sitio: por debajo de ~9 px entre líneas la rejilla solo
   * ensucia la gráfica.
   */
  beatMarkers() {
    const iv = this.beatInterval(this.playhead);
    // con rejilla musical manda la música
    if (iv > 0) {
      if ((iv / this.span) * this.plotW <= 9) return [];
      return getBeatGrid(this.view.start, this.view.end, iv);
    }
    // con un ajuste en segundos, las líneas son donde caerán los puntos: si no
    // se ven, el punto parece saltar de sitio sin explicación.
    const s = this.snap;
    if (!s || (s / this.span) * this.plotW <= 9) return [];
    return getBeatGrid(this.view.start, this.view.end, s);
  }
  /** Ajusta t a la rejilla activa (compás si la hay, si no el ajuste en segundos). */
  _snap(t, lo, hi) {
    const range = [lo, Math.max(lo, hi)];
    const iv = this.beatInterval(t);
    // mismo redondeo que el ajuste en segundos, pero sobre la rejilla musical
    if (iv > 0) return snapTime(t, iv, ...range);
    return this.snap ? snapTime(t, this.snap, ...range) : clamp(t, ...range);
  }
  setMode(m) {
    this.mode = m;
    this.canvas.style.cursor = m === 'seek' ? 'pointer' : 'crosshair';
    this.requestDraw();
  }
  /** Cambia entre montaña ('line') y bloques ('blocks'). */
  setShape(s) {
    const next = s === 'blocks' ? 'blocks' : 'line';
    if (next === this.shape) return;
    this.shape = next;
    this._silhouette = null; // el minimapa se dibuja con la misma semántica
    this.requestDraw();
  }
  setPlayhead(t) {
    if (this.playhead === t) return;
    this.playhead = t;
    this.requestDraw();
  }
  setSelected(i) {
    this.selected = i;
    this.h?.onSelect?.(i);
    this.requestDraw();
  }

  /** Durante la exportación de vídeo la gráfica interactiva no se repinta. */
  setExportPaused(p) {
    this._exportPaused = !!p;
    if (!this._exportPaused) this.requestDraw();
  }

  /* ------------------------------------------------ vista / zoom */
  fit() {
    this.view = clampView({ start: 0, end: this.totalDuration }, this.totalDuration);
    this._emitView();
    this.requestDraw();
  }
  zoom(factor, anchorRatio = 0.5) {
    this.view = zoomView(this.view, factor, anchorRatio, this.totalDuration);
    this._emitView();
    this.requestDraw();
  }
  zoomAtTime(factor, t) {
    const r = this.timeToRatio(t);
    this.zoom(factor, r);
  }
  panTo(t, span) {
    this.view = viewAround(this.totalDuration, t, span || this.span);
    this._emitView();
    this.requestDraw();
  }
  get span() {
    return this.view.end - this.view.start;
  }

  /* ------------------------------------------------ coordenadas */
  timeToRatio(t) {
    return (t - this.view.start) / Math.max(1e-9, this.span);
  }
  timeToX(t) {
    return this.plot.left + this.timeToRatio(t) * this.plotW;
  }
  xToTime(x) {
    return this.view.start + ((x - this.plot.left) / this.plotW) * this.span;
  }
  intensityToY(v) {
    return this.plot.bottom - (clamp(v, 0, 100) / 100) * this.plotH;
  }
  /** ¿El perfil es de bloques (escalón) o de montaña (rampa)? */
  get isBlocks() {
    return this.shape === 'blocks';
  }
  /** Intensidad leída en t con la misma semántica con la que se dibuja. */
  valueAt(t) {
    return intensityAt(this.points, t, { step: this.isBlocks });
  }
  yToIntensity(y) {
    const v = ((this.plot.bottom - y) / this.plotH) * 100;
    // en bloques la intensidad no es continua: o estás en un nivel de zona o en
    // el siguiente. Así el clic y el arrastre aterrizan en un bloque, no en un
    // valor arbitrario que luego se redondea al dibujar.
    return this.shape === 'blocks' ? toBlockLevel(v) : clamp(v, 0, 100);
  }
  get plotW() {
    return this.plot.right - this.plot.left;
  }
  get plotH() {
    return this.plot.bottom - this.plot.top;
  }

  /* ------------------------------------------------ dibujo */
  _resize() {
    const rect = this.canvas.getBoundingClientRect();
    /* El tamaño sale de la caja real, sin mínimos inventados.
       El lienzo se estira con width/height:100%, así que el CSS manda: si aquí se
       fuerza un mínimo de 320x220 en una caja más pequeña, el buffer queda mayor
       que la caja y el navegador comprime el dibujo — la gráfica "se achica" sin
       error ni aviso. En horizontal era justo lo que pasaba: un móvil girado se
       queda con ~200 px de alto para el escenario, por debajo del mínimo. */
    const w = Math.max(1, Math.floor(rect.width));
    const h = Math.max(1, Math.floor(rect.height));
    this.dpr = clamp(window.devicePixelRatio || 1, 1, 2);
    this.W = w;
    this.H = h;
    this.canvas.width = Math.floor(w * this.dpr);
    this.canvas.height = Math.floor(h * this.dpr);
    // La bicicleta se mide respecto al ancho, con topes. Con 13 px fijos ocupaba un
    // 7 % del ancho en un móvil de 360 px y un 1 % en un monitor de 1920: en el
    // móvil parecía enorme. El mínimo de 9 px la deja cogible con el dedo.
    this.bikeSize = Math.max(9, Math.min(13, Math.round((w / 1000) * 13)));
    const narrow = w < 620;
    /* Margen izquierdo: los números de zona ("0"…"100") se dibujan en
       plot.left - 8, así que el margen tiene que dar cabida al más ancho o se
       salen del lienzo por la izquierda. 40 px bastan de sobra para el eje. */
    const left = narrow ? 40 : 58;
    const top = narrow ? 30 : 28;
    /* El minimapa se queda con la parte baja. En horizontal el alto es el recurso
       escaso, así que su fracción baja; nunca menos de 22 px ni más de MINIMAP_H,
       y el resto del alto se lo queda siempre la montaña. */
    const miniH = clamp(Math.round((h - top) * 0.16), 22, MINIMAP_H);
    // Si hay audio cargado, debajo de la montaña va su tira de energía: hace
    // falta sitio para ella y para las marcas de tiempo, que si no se pisan.
    const energiaH = this.energia ? ENERGIA_ALTO + ENERGIA_SEPARACION : 0;
    this.plot = {
      left,
      right: w - 14,
      top,
      // Nunca menos de 90 px de montaña: por debajo el perfil es una raya y no
      // se ve dónde está el punto que se está moviendo.
      bottom: Math.max(top + 90, h - miniH - 8 - energiaH),
    };
    this.minimap = { left, right: w - 14, top: h - miniH, bottom: h - 6 };
    this._silhouette = null;
    this.view = clampView(this.view, this.totalDuration);
    this.requestDraw();
  }
  requestDraw() {
    if (this._raf) return;
    this._raf = requestAnimationFrame(() => {
      this._raf = 0;
      this.draw();
    });
  }

  draw() {
    const ctx = this.ctx;
    if (!ctx || !this.W) return;
    if (this._exportPaused) return;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.W, this.H);

    const dur = this.totalDuration;
    renderProfile(ctx, {
      width: this.W,
      height: this.H,
      plot: this.plot,
      duration: dur,
      view: this.view,
      points: this.points,
      playhead: this.playhead,
      selected: this.selected,
      hovered: this.hovered,
      hover: this.hoverT != null ? { t: this.hoverT } : null,
      bikeSize: this.bikeSize,
      labelSize: 11,
      pointRadius: 4.5,
      zoneLabels: this.plotW > 560,
      markers: this.beatMarkers(),
      shape: this.shape,
    });

    // Preview del bloque siendo creado (arrastre horizontal en modo bloques)
    if (this._blockDragStart && this._moved) {
      this._drawBlockPreview(ctx);
    }

    // Cadencia objetivo del punto: la que se pide pedalear en ese tramo.
    this._drawCadencia(ctx);

    // La tira de energía del audio (solo si hay MP3 cargado).
    this._drawEnergia(ctx);

    // Dónde se hizo clic, si el punto acabó en otro sitio.
    this._drawDesvio(ctx);

    this._drawMinimap(ctx);
    this._drawHud(ctx);

    if (!this.points.length) {
      this._drawEmpty(ctx);
    }
  }

  /**
   * La cadencia objetivo del tramo en el que está el cursor (o del punto
   * seleccionado). Es lo que el instructor pide: "aquí, 90 rpm".
   */
  _drawCadencia(ctx) {
    if (!this.points.length) return;
    // El tramo es el del punto anterior al cursor: la cadencia se mantiene
    // hasta el punto siguiente, como la intensidad.
    const t = this.hoverT != null ? this.hoverT : this.playhead;
    let seg = null;
    for (const p of this.points) {
      if (p.t <= t + 1e-6) seg = p;
      else break;
    }
    if (!seg) return;
    const rpm = cadenciaDe(seg, this.beat.bpmAt(t));
    const explicita = !!seg.c;
    const txt = `${rpm} rpm`;
    ctx.font = MONO_FONT(11, 600);
    const w = ctx.measureText(txt).width + 14;
    const x = this.plot.left;
    const y = this.plot.top - 22;
    ctx.fillStyle = withAlpha(THEME.bg, 0.6);
    roundRect(ctx, x, y, w, 16, 5);
    ctx.fill();
    // La cadencia que lleva el punto se ve marcada: la que sale por la
    // intensidad no se distingue, porque es la de todos los puntos de esa
    // zona.
    ctx.fillStyle = explicita ? THEME.accent : THEME.dim;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(txt, x + 7, y + 3);
  }

  /**
   * La envolvente de energía del audio (dónde suena y dónde no). Se dibuja
   * como una tira bajo la gráfica: sirve para diseñar la clase encima del mix
   * y para ver los huecos, donde no hay música que sostenga el esfuerzo.
   * @param {object|null} env
   */
  setEnergia(env) {
    this.energia = env || null;
    // La tira necesita su sitio: la montaña se acorta para dejarle hueco.
    this._resize();
    this.requestDraw();
  }

  /** Dibuja la tira de energía. Va en su propio lienzo aparte para no pagar
   *  el repintado en cada fotograma. */
  _drawEnergia(ctx) {
    const env = this.energia;
    if (!env || !env.valores || !env.valores.length) return;
    const alto = ENERGIA_ALTO;
    const y = this.plot.bottom + ENERGIA_SEPARACION;
    if (y + alto > this.minimap.top) return;
    const w = this.plot.right - this.plot.left;
    if (w <= 0) return;

    // Un punto por cada dos píxeles: la tira no necesita más resolución.
    const paso = 2;
    const n = Math.max(2, Math.ceil(w / paso));
    const altura = (i) => {
      const t = this.view.start + ((i / n) * (this.view.end - this.view.start));
      const k = Math.max(0, Math.min(env.valores.length - 1, Math.round(t / env.paso)));
      return env.valores[k];
    };

    // Silueta: una sola pasada, con el relleno y la línea.
    ctx.save();
    ctx.beginPath();
    ctx.rect(this.plot.left, y, w, alto);
    ctx.clip();
    ctx.beginPath();
    ctx.moveTo(this.plot.left, y + alto);
    for (let i = 0; i <= n; i++) {
      const x = this.plot.left + (i / n) * w;
      ctx.lineTo(x, y + alto - altura(i) * (alto - 2));
    }
    ctx.lineTo(this.plot.right, y + alto);
    ctx.closePath();
    ctx.fillStyle = withAlpha('#9C968C', 0.25);
    ctx.fill();
    ctx.strokeStyle = withAlpha('#9C968C', 0.65);
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();

    // Los huecos sin música se señalan sutilmente sin un bloque rojo opaco.
    for (const h of detectaSilencios(env)) {
      const x0 = this.timeToX(h.t0);
      const x1 = this.timeToX(h.t1);
      if (x1 < this.plot.left || x0 > this.plot.right) continue;
      ctx.fillStyle = withAlpha('#D4A93C', 0.14);
      ctx.fillRect(
        Math.max(this.plot.left, x0),
        y,
        Math.min(this.plot.right, x1) - Math.max(this.plot.left, x0),
        alto
      );
    }
  }

  /**
   * Marca dónde se hizo clic cuando el punto no ha caído ahí (por el ajuste a
   * la rejilla o, en modo Bloques, por el nivel de zona). Es un círculo
   * vacío que se va apagando: deja claro que el salto es del ajuste y no un
   * fallo de la app.
   */
  _drawDesvio(ctx) {
    const d = this._desvio;
    if (!d) return;
    if (performance.now() > d.hasta) {
      this._desvio = null;
      return;
    }
    const x = this.timeToX(d.t);
    const y = this.intensityToY(d.i);
    const quedan = (d.hasta - performance.now()) / 2200;
    const px = this.timeToX(d.punto.t);
    const py = this.intensityToY(d.punto.i);
    ctx.save();
    ctx.strokeStyle = withAlpha(THEME.label, 0.5 + 0.4 * quedan);
    ctx.lineWidth = 1.5;
    // La línea que une el clic con el punto: se ve de un vistazo por qué el
    // punto no ha caído donde se hizo clic.
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(px, py);
    ctx.stroke();
    // Y un círculo en el punto del clic.
    ctx.beginPath();
    ctx.arc(x, y, 7, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  _drawEmpty(ctx) {
    // En un móvil no se hace clic: se toca. `pointer: coarse` lo detecta solo
    // (tableta y teléfono) y en un navegador con ratón no cambia nada.
    const tactil = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    const txt = tactil
      ? 'Toca la gráfica para crear el primer punto de intensidad'
      : 'Haz clic en la gráfica para crear el primer punto de intensidad';
    ctx.font = DEFAULT_FONT(13, 600);

    // El aviso cabe en un móvil en horizontal pero no en vertical: se recorta
    // por el borde y queda la mitad de la palabra. Se parte en dos líneas antes
    // de reducir la letra, que es lo último que hay que tocar.
    const maxW = Math.min(this.plotW, this.W) - 16;
    // Si el lienzo está plegado (la portada abierta lo oculta y el área de
    // dibujo se queda a cero), no hay sitio para el aviso: se sale en vez de
    // dibujar con tamaños en negativo.
    if (maxW < 60) return;
    let lineas = [txt];
    if (ctx.measureText(txt).width + 28 > maxW) {
      const palabras = txt.split(' ');
      const mitad = Math.ceil(palabras.length / 2);
      lineas = [palabras.slice(0, mitad).join(' '), palabras.slice(mitad).join(' ')];
    }
    const w = Math.min(maxW, Math.max(...lineas.map((l) => ctx.measureText(l).width)) + 28);
    const h = 14 * lineas.length + 12;
    const x = clamp(this.plot.left + this.plotW / 2 - w / 2, 8, Math.max(8, this.W - w - 8));
    const y = clamp(this.playheadY() - h - 16, this.plot.top + 8, Math.max(this.plot.top + 8, this.plot.bottom - h - 8));
    ctx.fillStyle = withAlpha(THEME.bg, 0.85);
    roundRect(ctx, x, y, w, h, 6);
    ctx.fill();
    ctx.strokeStyle = withAlpha(THEME.gridStrong, 0.9);
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = THEME.label;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    lineas.forEach((l, k) => ctx.fillText(l, x + w / 2, y + 6 + 7 + k * 14));
  }
  playheadY() {
    return this.intensityToY(this.valueAt(this.playhead));
  }

  /** Dibuja el preview del bloque mientras se arrastra en modo bloques. */
  _drawBlockPreview(ctx) {
    if (!this._blockDragStart) return;
    const startX = this.timeToX(this._blockDragStart.t);
    const endX = this._lastX;
    // El nivel se mira donde está el puntero ahora, no donde se empezó: es lo
    // que se usa al soltar (_createBlock usa el y del final). Si se dibujara
    // el del principio, el bloque saldría en otro sitio del que se ve
    // mientras se arrastra.
    const blockLevel = toBlockLevel(this.yToIntensity(this._lastY));
    const blockY = this.intensityToY(blockLevel);
    const left = Math.min(startX, endX);
    const right = Math.max(startX, endX);
    const width = right - left;
    if (width < 4) return;

    // Relleno del bloque
    ctx.fillStyle = withAlpha(zoneOf(blockLevel).color, 0.25);
    ctx.fillRect(left, this.plot.top, width, this.plotH);
    // Borde del bloque
    ctx.strokeStyle = zoneOf(blockLevel).color;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.strokeRect(left, this.plot.top, width, this.plotH);
    ctx.setLineDash([]);
    // Línea de nivel
    ctx.strokeStyle = withAlpha(zoneOf(blockLevel).color, 0.8);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(left, blockY);
    ctx.lineTo(right, blockY);
    ctx.stroke();
    // Etiquetas de tiempo
    ctx.font = MONO_FONT(10, 600);
    ctx.fillStyle = THEME.label;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    const startT = this._snap(this.xToTime(left), 0, this.totalDuration);
    const endT = this._snap(this.xToTime(right), 0, this.totalDuration);
    ctx.fillText(formatTime(startT), left, this.plot.top - 4);
    ctx.fillText(formatTime(endT), right, this.plot.top - 4);
    // Etiqueta de intensidad
    ctx.textBaseline = 'top';
    ctx.fillText(`${blockLevel}%`, (left + right) / 2, blockY - 4);
  }

  /** Minimapa: silueta de toda la clase + ventana visible. */
  _drawMinimap(ctx) {
    const mm = this.minimap;
    const dur = this.totalDuration;
    const w = mm.right - mm.left;
    const h = mm.bottom - mm.top;
    if (w <= 10) return;
    const X = (t) => mm.left + (t / dur) * w;
    const Y = (v) => mm.bottom - (v / 100) * (h - 4) - 2;

    ctx.save();
    ctx.fillStyle = withAlpha(THEME.bg, 0.85);
    roundRect(ctx, mm.left, mm.top, w, h, 6);
    ctx.fill();
    ctx.strokeStyle = THEME.grid;
    ctx.lineWidth = 1;
    ctx.stroke();

    // zonas
    for (const z of ZONES) {
      ctx.fillStyle = withAlpha(z.color, 0.1);
      ctx.fillRect(mm.left + 1, Y(z.hi), w - 2, Y(z.lo) - Y(z.hi));
    }

    if (!this._silhouette || this._silhouette.w !== w) {
      const step = Math.max(1, Math.floor(w / 900));
      const vals = [];
      for (let x = 0; x < w; x += step) {
        vals.push(this.valueAt((x / w) * dur));
      }
      this._silhouette = { w, step, vals };
    }
    const sil = this._silhouette;
    ctx.beginPath();
    ctx.moveTo(mm.left + 1, mm.bottom - 2);
    for (let k = 0; k < sil.vals.length; k++) {
      ctx.lineTo(mm.left + 1 + k * sil.step, Y(sil.vals[k]));
    }
    ctx.lineTo(mm.right - 1, mm.bottom - 2);
    ctx.closePath();
    ctx.fillStyle = 'rgba(236, 232, 225, 0.22)';
    ctx.fill();

    // ventana visible
    const vx0 = X(this.view.start);
    const vx1 = X(this.view.end);
    ctx.fillStyle = withAlpha(THEME.accent, 0.12);
    ctx.fillRect(vx0, mm.top + 1, Math.max(2, vx1 - vx0), h - 2);
    ctx.strokeStyle = THEME.accent;
    ctx.lineWidth = 1.5;
    roundRect(ctx, vx0, mm.top + 1, Math.max(3, vx1 - vx0), h - 2, 3);
    ctx.stroke();

    // cursor (blanco hueso)
    if (this.playhead >= 0 && this.playhead <= dur) {
      const px = X(this.playhead);
      ctx.strokeStyle = '#ECE8E1';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(px, mm.top + 1);
      ctx.lineTo(px, mm.bottom - 1);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(px, mm.top + (h - 2) / 2, 3, 0, Math.PI * 2);
      ctx.fillStyle = '#ECE8E1';
      ctx.fill();
    }
    ctx.restore();
  }

  _drawHud(ctx) {
    const dur = this.totalDuration;
    const labelSnap = this.snapLabel();
    // tiempo bajo el cursor
    if (this.hoverT != null && this._inPlot(this._lastX, this._lastY)) {
      const label = formatTime(this.hoverT, { forceHours: dur >= 3600 });
      ctx.font = MONO_FONT(11, 600);
      const w = ctx.measureText(label).width + 12;
      const x = clamp(this.timeToX(this.hoverT) - w / 2, this.plot.left, this.plot.right - w);
      const y = this.plot.bottom + 4;
      ctx.fillStyle = withAlpha(THEME.bg, 0.9);
      roundRect(ctx, x, y, w, 15, 4);
      ctx.fill();
      ctx.fillStyle = THEME.label;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(label, x + w / 2, y + 3);
    }

    // indicador de zoom (esquina superior derecha). El contador sigue al perfil
    // activo: en bloques son bloques, no puntos.
    const n = this.points.length;
    const info = `${formatTime(this.view.start)} – ${formatTime(this.view.end)} · ${n} ${this.isBlocks ? 'bloq' : 'pts'}`;
    ctx.font = MONO_FONT(11, 500);
    const w = ctx.measureText(info).width + 14;
    ctx.fillStyle = withAlpha(THEME.bg, 0.6);
    roundRect(ctx, this.plot.right - w, this.plot.top - 22, w, 16, 5);
    ctx.fill();
    ctx.fillStyle = THEME.dim;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillText(info, this.plot.right - 7, this.plot.top - 19);

    if (labelSnap) {
      ctx.font = DEFAULT_FONT(11, 600);
      const sw = ctx.measureText(labelSnap).width + 14;
      ctx.fillStyle = withAlpha(THEME.bg, 0.9);
      roundRect(ctx, this.plot.left, this.plot.top - 22, sw, 16, 3);
      ctx.fill();
      ctx.fillStyle = THEME.accent;
      ctx.textAlign = 'left';
      ctx.fillText(labelSnap, this.plot.left + 7, this.plot.top - 19);
    }
  }

  _inPlot(x, y) {
    return (
      x >= this.plot.left &&
      x <= this.plot.right &&
      y >= this.plot.top - 12 &&
      y <= this.plot.bottom
    );
  }
  _inMinimap(y) {
    return y >= this.minimap.top - 4 && y <= this.minimap.bottom + 4;
  }

  /* ------------------------------------------------ interacción */
  _bindEvents() {
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => this._onDown(e));
    c.addEventListener('pointermove', (e) => this._onMove(e));
    c.addEventListener('pointerup', (e) => this._onUp(e));
    c.addEventListener('pointercancel', (e) => this._onUp(e));
    c.addEventListener('pointerleave', () => {
      if (!this._pointers.size) {
        this.hoverT = null;
        this.requestDraw();
      }
    });
    c.addEventListener('dblclick', (e) => this._onDblClick(e));
    c.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const p = this._local(e);
      const idx = this._hitTest(p.x, p.y);
      if (idx >= 0) this._deletePoint(idx, e);
    });
    c.addEventListener('wheel', (e) => this._onWheel(e), { passive: false });
  }

  _local(e) {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  _hitTest(x, y) {
    let best = -1;
    let bestD = HIT_R * HIT_R;
    for (let i = 0; i < this.points.length; i++) {
      const p = this.points[i];
      const dx = this.timeToX(p.t) - x;
      const dy = this.intensityToY(p.i) - y;
      const d = dx * dx + dy * dy;
      if (d <= bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  _onDown(e) {
    if (e.button !== 0 && e.button !== undefined && this._pointers.size === 0 && e.pointerType === 'mouse') {
      // botón derecho/middle del ratón: la eliminación la gestiona 'contextmenu'
      this._ignorePtrs.add(e.pointerId);
      this._pointers.delete(e.pointerId);
      return;
    }
    try {
      this.canvas.setPointerCapture?.(e.pointerId);
    } catch {
      /* puntero sintético sin "down" real */
    }
    const p = this._local(e);
    this._lastX = p.x;
    this._lastY = p.y;
    this._pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, ...p });

    if (this._pointers.size === 2) {
      const [a, b] = [...this._pointers.values()];
      this._pinch = {
        dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
        mid: (a.x + b.x) / 2,
      };
      this._dragIndex = -1;
      this._panStart = null;
      this._blockDragStart = null;
      this._moved = true;
      return;
    }
    if (this._pointers.size > 2) return;

    if (this._inMinimap(p.y)) {
      this._miniDrag = true;
      this._scrubTo(p.x);
      e.preventDefault();
      return;
    }

    const idx = this._hitTest(p.x, p.y);
    if (idx >= 0 && this._inPlot(p.x, p.y)) {
      this._dragIndex = idx;
      this._dragMoved = false;
      this._blockDragStart = null;
      this.setSelected(idx);
      this.canvas.style.cursor = 'grabbing';
      e.preventDefault();
      return;
    }

    // En modo bloques: guardar posición inicial para posible creación de bloque por arrastre
    this._blockDragStart = this.isBlocks && this._inPlot(p.x, p.y)
      ? { t: this.xToTime(clamp(p.x, this.plot.left, this.plot.right)), y: p.y }
      : null;

    this._panStart = { x: p.x, t: this.view.start, span: this.span };
    this._moved = false;
    this._downAt = performance.now();
    this._downTime = this.xToTime(clamp(p.x, this.plot.left, this.plot.right));
  }

  _onMove(e) {
    const p = this._local(e);
    this._lastX = p.x;
    this._lastY = p.y;
    const rec = this._pointers.get(e.pointerId);
    if (rec) {
      rec.x = e.clientX;
      rec.y = e.clientY;
      rec.lx = p.x;
      rec.ly = p.y;
    }

    if (this._pointers.size === 0) {
      const hIdx = this._inPlot(p.x, p.y) ? this._hitTest(p.x, p.y) : -1;
      if (hIdx !== this.hovered) {
        this.hovered = hIdx;
        this.requestDraw();
      }
      this.canvas.style.cursor = this._inMinimap(p.y)
        ? 'grab'
        : hIdx >= 0
          ? 'grab'
          : this.mode === 'seek'
            ? 'pointer'
            : 'crosshair';
    }

    // pellizco (tablet / táctil)
    if (this._pointers.size === 2 && this._pinch) {
      const [a, b] = [...this._pointers.values()];
      const dist = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
      const mid = (a.x + b.x) / 2;
      const factor = this._pinch.dist / dist;
      const t = this.xToTime(clamp(mid, this.plot.left, this.plot.right));
      this._pinch.dist = dist;
      this.zoomAtTime(factor, t);
      return;
    }

    if (this._miniDrag) {
      this._scrubTo(p.x);
      return;
    }

    if (this._dragIndex >= 0) {
      this._movePoint(this._dragIndex, p.x, p.y);
      return;
    }

    // En modo bloques, un arrastre horizontal dentro de la gráfica CREA un
    // bloque. Va antes que el desplazamiento de la vista, porque si no el
    // arrastre se comía la vista y el bloque no llegaba a existir nunca: el
    // propio desplazamiento cancelaba la creación en cuanto se movía más de
    // 8 px, que es justo lo que hace un bloque.
    if (this._blockDragStart) {
      const dx = p.x - this.timeToX(this._blockDragStart.t);
      const dy = p.y - this._blockDragStart.y;
      // Un arrastre claramente vertical sigue siendo desplazar la vista (es lo
      // que se ha hecho siempre); el horizontal es el que crea el bloque.
      if (Math.abs(dy) > Math.abs(dx)) {
        this._blockDragStart = null;
      } else {
        if (Math.abs(dx) > 8) {
          this._moved = true;
          this.canvas.style.cursor = 'ew-resize';
          this.requestDraw(); // para mostrar preview del bloque
        }
        return;
      }
    }

    if (this._panStart) {
      const dx = p.x - this._panStart.x;
      if (Math.abs(dx) > 3) this._moved = true;
      if (this._moved) {
        const dt = (-dx / this.plotW) * this._panStart.span;
        this.view = clampView(
          { start: this._panStart.t + dt, end: this._panStart.t + dt + this._panStart.span },
          this.totalDuration
        );
        this._emitView();
        this.requestDraw();
      }
      return;
    }

    // hover
    if (this._inPlot(p.x, p.y)) {
      const t = clamp(this.xToTime(p.x), 0, this.totalDuration);
      const v = clamp(this.yToIntensity(p.y), 0, 100);
      const moved = this.hoverT == null || Math.abs(t - this.hoverT) > 0.01;
      this.hoverT = t;
      this.hoverV = v;
      if (moved) {
        this.h?.onHover?.(t, this.valueAt(t));
        this.requestDraw();
      }
    } else if (this.hoverT != null) {
      this.hoverT = null;
      this.requestDraw();
    }
  }

  _onUp(e) {
    if (this._ignorePtrs.has(e.pointerId)) {
      this._ignorePtrs.delete(e.pointerId);
      this._pointers.delete(e.pointerId);
      return;
    }
    const p = this._local(e);
    this._pointers.delete(e.pointerId);
    if (this._pointers.size < 2) this._pinch = null;
    this.canvas.style.cursor = this.mode === 'seek' ? 'pointer' : 'crosshair';

    if (this._miniDrag) {
      this._miniDrag = false;
      return;
    }
    if (this._dragIndex >= 0) {
      const idx = this._dragIndex;
      this._dragIndex = -1;
      this.h?.onChange?.(this.points, true);
      this._blockDragStart = null;
      return;
    }

    // Modo bloques: crear bloque si se arrastró horizontalmente
    if (this._blockDragStart && this._moved) {
      const endT = clamp(this.xToTime(p.x), 0, this.totalDuration);
      if (Math.abs(endT - this._blockDragStart.t) >= MIN_GAP) {
        this._createBlock(this._blockDragStart.t, endT, p.y);
      }
      this._blockDragStart = null;
      this._moved = false;
      return;
    }

    if (this._panStart) {
      const wasClick = !this._moved && performance.now() - this._downAt < 600;
      this._panStart = null;
      this._blockDragStart = null;
      if (wasClick) this._handleClick(p, this._downTime, e);
    }
  }

  _handleClick(p, rawT, e) {
    if (!this._inPlot(p.x, p.y)) return;
    const idx = this._hitTest(p.x, p.y);
    if (idx >= 0) {
      this.setSelected(idx);
      return;
    }
    if (this.mode === 'seek') {
      this.h?.onSeek?.(this.xToTime(p.x));
      return;
    }
    // añadir punto simple
    const dur = this.totalDuration;
    const pts = this.points;
    let t = rawT;
    let at = pts.findIndex((q) => q.t > t);
    const lo = at > 0 ? pts[at - 1].t + MIN_GAP : 0;
    const hi = at === -1 ? dur : pts[at].t - MIN_GAP;
    // Shift = sin snap (colocación exacta)
    const noSnap = e && e.shiftKey;
    t = noSnap ? clamp(t, lo, hi) : this._snap(t, lo, hi);
    at = pts.findIndex((q) => q.t > t);
    const at2 = at === -1 ? pts.length : at;
    const v = clamp(Math.round(this.yToIntensity(p.y)), 0, 100);
    // La intensidad tal y como se pidió, sin el redondeo al nivel de zona (en
    // modo Bloques el punto cae en un nivel, no donde se hizo clic).
    const vPedida = clamp(Math.round(((this.plot.bottom - p.y) / this.plotH) * 100), 0, 100);
    const point = { t: Math.max(0, Math.min(t, dur)), i: v };
    const next = this.points.slice();
    next.splice(at2, 0, point);
    this.points = next;
    this._silhouette = null;
    this.setSelected(at2);
    // Si el punto no ha caído donde se hizo clic, se marca dónde se hizo clic:
    // si no, el punto parece saltar de sitio sin explicación.
    const desvio = Math.abs(point.t - rawT) > 0.05 || Math.abs(point.i - vPedida) > 0.5;
    this._desvio = desvio
      ? { t: rawT, i: vPedida, punto: { t: point.t, i: point.i }, hasta: performance.now() + 2200 }
      : null;
    this.h?.onAdd?.(point, at2, desvio ? { t: rawT, i: vPedida } : null);
    if (!noSnap && this.beat.mode !== 'free' && this.beat.bpm > 0) {
      if (this.beat.mode === 'compas') uiSound.snapBar();
      else uiSound.snapBeat();
    } else {
      uiSound.addPoint();
    }
    this.h?.onChange?.(this.points, true);
    this.requestDraw();
  }

  _onDblClick(e) {
    const p = this._local(e);
    const idx = this._hitTest(p.x, p.y);
    if (idx >= 0) {
      e.preventDefault();
      this._deletePoint(idx, e);
    }
  }

  _deletePoint(idx) {
    if (idx < 0 || idx >= this.points.length) return;
    const pts = this.points.slice();
    const removed = pts.splice(idx, 1)[0];
    this.points = pts;
    this._silhouette = null;
    this.setSelected(-1);
    this.h?.onDelete?.(removed, idx);
    uiSound.deletePoint();
    this.h?.onChange?.(this.points, true);
    this.requestDraw();
  }

  deleteSelected() {
    if (this.selected >= 0) this._deletePoint(this.selected);
  }

  /**
   * Mueve el punto seleccionado con el teclado. Respeta el orden en X, la
   * rejilla activa (compás o segundos) y los límites 0..100. Devuelve true si
   * algo cambió.
   * @param {number} dt dirección (+1 a la derecha, -1 a la izquierda). El paso
   *   lo pone la rejilla activa: intervalo del compás, ajuste en segundos o 1 s.
   * @param {number} di intensidad (+ sube, - baja)
   * @param {number} steps pasos de rejilla (⇧ = 5)
   */
  nudgeSelected(dt = 0, di = 0, steps = 1) {
    const idx = this.selected;
    const p = this.points[idx];
    if (!p) return false;
    let t = p.t;
    if (dt) {
      const dur = this.totalDuration;
      const lo = idx > 0 ? this.points[idx - 1].t + MIN_GAP : 0;
      const hi = idx < this.points.length - 1 ? this.points[idx + 1].t - MIN_GAP : dur;
      // un paso es un intervalo de la rejilla musical activa; si no hay, el
      // ajuste en segundos (o 1 s si es libre)
      const iv = this.beatInterval(t);
      const unit = iv > 0 ? iv : this.snap > 0 ? this.snap : 1;
      const move = Math.sign(dt) * unit * Math.max(1, steps);
      t = Math.round(this._snap(t + move, lo, hi) * 1000) / 1000;
    }
    // en bloques la intensidad se mueve por niveles de zona, no por puntos: ↑ es
    // "un bloque más alto", que es lo que se piensa al diseñar una clase
    const i = this.isBlocks ? stepBlockLevel(p.i, di, steps) : clamp(Math.round(p.i + di), 0, 100);
    if (t === p.t && i === p.i) return false;
    const np = this.points.slice();
    np[idx] = { ...p, t, i };
    this.points = np;
    this._silhouette = null;
    uiSound.drag(i);
    this.h?.onChange?.(this.points, false);
    this.requestDraw();
    return true;
  }

  /** Mueve un punto respetando el orden en X (no puede cruzar a sus vecinos). */
  _movePoint(idx, x, y) {
    const p = this.points[idx];
    if (!p) return;
    const dur = this.totalDuration;
    const lo = idx > 0 ? this.points[idx - 1].t + MIN_GAP : 0;
    const hi = idx < this.points.length - 1 ? this.points[idx + 1].t - MIN_GAP : dur;
    const t = this._snap(this.xToTime(x), lo, hi);
    const i = clamp(Math.round(this.yToIntensity(y)), 0, 100);
    const np = this.points.slice();
    np[idx] = { ...this.points[idx], t: Math.round(t * 1000) / 1000, i };
    this.points = np;
    this._silhouette = null;
    uiSound.drag(i);
    this.h?.onChange?.(this.points, false);
    this.requestDraw();
  }

  /** Crea un bloque (dos puntos: inicio y fin) en modo bloques. */
  _createBlock(startT, endT, y) {
    if (startT === endT) return;
    const dur = this.totalDuration;
    const v = clamp(Math.round(this.yToIntensity(y)), 0, 100);
    const blockLevel = toBlockLevel(v);
    // Ajustar a la rejilla si hay snap activo
    const a = this._snap(startT, 0, dur);
    const b = this._snap(endT, 0, dur);
    // El bloque va de antes a después, se arrastre en el sentido que se arrastre.
    const t0 = Math.min(a, b);
    const t1 = Math.max(a, b);
    if (Math.abs(t1 - t0) < MIN_GAP) return;
    const next = this.points.slice();
    // Los dos extremos se insertan en su sitio y la lista sigue ordenada por
    // tiempo. Se inserta primero el final: al meter después el principio, que
    // es anterior, cae justo delante de él.
    const meter = (t) => {
      const i = next.findIndex((q) => q.t > t);
      return i === -1 ? next.length : i;
    };
    const endPoint = { t: t1, i: blockLevel };
    const startPoint = { t: t0, i: blockLevel };
    next.splice(meter(t1), 0, endPoint);
    const atStartIdx = meter(t0);
    next.splice(atStartIdx, 0, startPoint);
    this.points = next;
    this._silhouette = null;
    this.setSelected(atStartIdx);
    this.h?.onAdd?.(startPoint, atStartIdx);
    this.h?.onAdd?.(endPoint, atStartIdx + 1);
    this.h?.onChange?.(this.points, true);
    this.requestDraw();
  }

  _onWheel(e) {
    e.preventDefault();
    const p = this._local(e);
    const anchorT = this.xToTime(clamp(p.x, this.plot.left, this.plot.right));
    if (e.shiftKey) {
      const dt = (e.deltaY || e.deltaX) * (this.span / this.plotW) * 1.2;
      this.view = clampView(
        { start: this.view.start + dt, end: this.view.end + dt },
        this.totalDuration
      );
      this._emitView();
      this.requestDraw();
      return;
    }
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
      const dt = e.deltaX * (this.span / this.plotW) * 1.2;
      this.view = clampView(
        { start: this.view.start + dt, end: this.view.end + dt },
        this.totalDuration
      );
      this._emitView();
      this.requestDraw();
      return;
    }
    const factor = e.deltaY > 0 ? 1.18 : 1 / 1.18;
    this.zoomAtTime(factor, anchorT);
  }

  _scrubTo(x) {
    const mm = this.minimap;
    const w = mm.right - mm.left;
    const dur = this.totalDuration;
    if (w <= 0 || dur <= 0) return;
    const t = clamp(((x - mm.left) / w) * dur, 0, dur);
    this.playhead = t;
    this.view = viewAround(dur, t, this.span);
    this.h?.onSeek?.(t);
    this.requestDraw();
  }

  _emitView() {
    this.h?.onView?.(this.view);
  }

  /* ------------------------------------------------ varios puntos */
  destroy() {
    window.removeEventListener('resize', this._resize);
    this._ro?.disconnect();
    cancelAnimationFrame(this._raf);
  }
}
