// tests/video.test.mjs — lógica de exportación de vídeo (sin DOM real).
import test from 'node:test';
import assert from 'node:assert/strict';
import { followView, drawExportFrame, pickRecorderType, createRecorder, tieneAudio } from '../src/video.js';

/** Contexto 2D de mentira: registra llamadas y texturas para medir el dibujo. */
function stubCtx() {
  const calls = [];
  const texts = [];
  const noop = () => {};
  const obj = {
    calls,
    texts,
    canvas: { width: 0, height: 0 },
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'top',
    fillText(t) {
      calls.push('fillText');
      texts.push(String(t));
      return 0;
    },
    measureText: (s) => ({ width: String(s).length * 7 }),
    fillRect() {
      calls.push('fillRect');
    },
    strokeRect() {
      calls.push('strokeRect');
    },
    beginPath: noop,
    moveTo: noop,
    lineTo: noop,
    closePath: noop,
    arc: noop,
    arcTo: noop,
    stroke: () => calls.push('stroke'),
    fill: () => calls.push('fill'),
    save: noop,
    restore: noop,
    clip: noop,
    translate: () => calls.push('translate'),
    rotate: () => calls.push('rotate'),
    setLineDash: noop,
    rect: noop,
    clearRect: noop,
    setTransform: noop,
  };
  return obj;
}

test('pickRecorderType: sin MediaRecorder devuelve null (Node/aplicaciones sin soporte)', () => {
  assert.equal(pickRecorderType(), null);
});

/* ------------------------------------------------------------------ */
/* elección de códec al grabar                                         */
/* ------------------------------------------------------------------ */

test('tieneAudio distingue los formatos con pista de audio', () => {
  assert.equal(tieneAudio({ type: 'video/mp4;codecs=avc1.42E01F,mp4a.40.2' }), true);
  assert.equal(tieneAudio({ type: 'video/webm;codecs=vp8,opus' }), true);
  assert.equal(tieneAudio({ type: 'video/mp4;codecs=avc1.42E01F' }), false);
  assert.equal(tieneAudio({ type: 'video/webm;codecs=vp8' }), false);
  assert.equal(tieneAudio(null), false);
});

test('createRecorder cae al siguiente formato si el códec no arranca de verdad', async () => {
  // Reproduce el fallo real: isTypeSupported dice que sí, el constructor no
  // lanza, y un instante después el grabador está inactivo sin error.
  const stream = {};
  const vistos = [];
  let grabados = 0;
  class FalsoMediaRecorder {
    constructor(_stream, opts) {
      vistos.push(opts.mimeType);
      if (/mp4a/.test(opts.mimeType)) this.murio = true; // este códec no arranca
      this.state = 'inactive';
    }
    start() { this.state = this.murio ? 'inactive' : 'recording'; }
    stop() { this.state = 'inactive'; grabados++; }
  }
  const g = globalThis;
  const antes = g.MediaRecorder;
  g.MediaRecorder = FalsoMediaRecorder;
  FalsoMediaRecorder.isTypeSupported = (t) => /avc1|vp8/.test(t);
  try {
    const made = await createRecorder(stream, {});
    assert.ok(made, 'debe encontrar un formato que sí arranque');
    assert.ok(!/mp4a/.test(made.type.type), `eligió el que no arranca: ${made.type.type}`);
    assert.equal(made.rec.state, 'recording');
    // Los candidatos que fallaron se paran, para no dejar grabadores zombis.
    assert.ok(grabados >= 1, `grabadores parado: ${grabados}`);
    assert.ok(vistos.length >= 2, `probó varios: ${vistos.join(', ')}`);
  } finally {
    if (antes) g.MediaRecorder = antes;
    else delete g.MediaRecorder;
  }
});

test('createRecorder devuelve null si ningún formato arranca', async () => {
  class Muerto {
    constructor() { this.state = 'inactive'; }
    start() { this.state = 'inactive'; }
    stop() {}
  }
  Muerto.isTypeSupported = () => true;
  const g = globalThis;
  const antes = g.MediaRecorder;
  g.MediaRecorder = Muerto;
  try {
    assert.equal(await createRecorder({}, {}), null);
  } finally {
    if (antes) g.MediaRecorder = antes;
    else delete g.MediaRecorder;
  }
});

test('followView mantiene el span y no sale de [0, duración]', () => {
  const dur = 2700;
  const v0 = followView(dur, 0);
  assert.equal(v0.start, 0);
  assert.equal(v0.end, 150);
  const vMid = followView(dur, 1350);
  assert.equal(vMid.end - vMid.start, 150);
  assert.ok(Math.abs(vMid.start - (1350 - 150 * 0.25)) < 1e-6);
  const vEnd = followView(dur, dur);
  assert.equal(vEnd.end, dur);
  assert.equal(vEnd.end - vEnd.start, 150);
});

test('followView con duración menor que el span devuelve la clase completa', () => {
  const v = followView(60, 0, 150);
  assert.equal(v.start, 0);
  assert.equal(v.end, 60);
});

test('followView con span a medida', () => {
  const v = followView(2700, 900, 300, 0.2);
  assert.equal(v.end - v.start, 300);
  assert.ok(v.start >= 0 && v.end <= 2700);
});

const demoPoints = [
  { t: 0, i: 30 },
  { t: 600, i: 60 },
  { t: 1200, i: 85 },
  { t: 1800, i: 45 },
  { t: 2700, i: 20 },
];

test('drawExportFrame dibuja un fotograma completo (vista completa)', () => {
  const ctx = stubCtx();
  const view = drawExportFrame(ctx, {
    width: 1920,
    height: 1080,
    duration: 2700,
    points: demoPoints,
    peaks: null,
    time: 600,
    follow: false,
    name: 'Mi clase',
  });
  assert.equal(view.start, 0);
  assert.equal(view.end, 2700);
  assert.ok(ctx.calls.includes('fillRect'), 'pinta fondo, zonas, HUD y progreso');
  assert.ok(ctx.calls.includes('fillText'), 'dibuja el nombre y el tiempo');
});

test('drawExportFrame en vista "seguir" usa una ventana corta', () => {
  const ctx = stubCtx();
  const view = drawExportFrame(ctx, {
    width: 1280,
    height: 720,
    duration: 2700,
    points: demoPoints,
    time: 1350,
    follow: true,
  });
  assert.equal(view.end - view.start, 150);
  assert.ok(view.start < 1350 && view.end > 1350, `${view.start} < 1350 < ${view.end}`);
});

test('drawExportFrame no requiere puntos (dibuja la gráfica vacía)', () => {
  const ctx = stubCtx();
  assert.doesNotThrow(() =>
    drawExportFrame(ctx, { width: 1920, height: 1080, duration: 2700, points: [], time: 0 })
  );
});
test('drawExportFrame con monitor:true dibuja tarjetas del instructor', () => {
  const ctx = stubCtx();
  drawExportFrame(ctx, {
    width: 1280,
    height: 720,
    duration: 600,
    points: [
      { t: 0, i: 40 },
      { t: 120, i: 80 },
      { t: 600, i: 60 },
    ],
    time: 135,
    monitor: true,
    name: 'Test',
    bpmAt: (t) => 150,
  });
  assert.ok(ctx.calls.length > 0);
  // Las etiquetas del monitor se dibujan con letter-spacing (un espacio fino entre
  // letra y letra), así que se comparan sin espacios para no depender del estilo.
  const txt = ctx.texts.join(' ').replace(/[\s\u200a\u2009]+/g, '');
  // debe dibujar algún texto de AHORA o PROXIMO CAMBIO
  assert.ok(txt.includes('AHORA') || txt.includes('PROXIMO') || txt.includes('CAMBIO'), `dibuja tarjetas (${txt.slice(0, 120)})`);
});

