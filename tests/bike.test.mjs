// tests/bike.test.mjs — bicicleta del cursor (dibujo vectorial) y opciones del cursor.
import test from 'node:test';
import assert from 'node:assert/strict';
import { wheelRot, drawBike, renderProfile, buildSegments, segmentSlope } from '../src/render.js';

function stubCtx() {
  const calls = [];
  const noop = () => {};
  const obj = {
    calls,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'top',
    lineCap: '',
    lineJoin: '',
    setLineDash: noop,
    measureText: (s) => ({ width: String(s).length * 7 }),
    fillText() { calls.push('fillText'); },
    fillRect() { calls.push('fillRect'); },
    strokeRect() { calls.push('strokeRect'); },
    beginPath: noop,
    moveTo(x, y) { calls.push(['moveTo', x, y]); },
    lineTo(x, y) { calls.push(['lineTo', x, y]); },
    closePath() { calls.push('closePath'); },
    rect: (x, y, w, h) => calls.push(['rect', x, y, w, h]),
    arc() { calls.push('arc'); },
    arcTo: noop,
    stroke() { calls.push('stroke'); },
    fill() { calls.push('fill'); },
    save: noop,
    restore: noop,
    clip: noop,
    translate(x, y) { calls.push(['translate', x, y]); },
    rotate(a) { calls.push(['rotate', a]); },
  };
  return obj;
}

function profile(shape, points) {
  const ctx = stubCtx();
  renderProfile(ctx, {
    width: 800,
    height: 400,
    plot: { left: 60, right: 780, top: 40, bottom: 360 },
    duration: 200,
    view: { start: 0, end: 200 },
    points: points || [{ t: 0, i: 20 }, { t: 100, i: 80 }, { t: 200, i: 40 }],
    shape,
  });
  return ctx;
}


test('wheelRot: siempre en [0, 2π) y determinista', () => {
  for (const t of [0, 1, 2.4, 2.4001, 100, 2700]) {
    const a = wheelRot(t);
    assert.ok(a >= 0 && a < Math.PI * 2, `${t} -> ${a}`);
  }
  assert.equal(Math.round(wheelRot(2.4)), 0);
  assert.equal(Math.round(wheelRot(1.2) * 100) / 100, Math.round(Math.PI * 100) / 100);
  assert.equal(wheelRot(NaN), 0);
});

test('drawBike dibuja una rueda de bici con llanta, radios y buje', () => {
  const ctx = stubCtx();
  drawBike(ctx, 100, 200, 24, 0.7);
  const arcs = ctx.calls.filter((c) => c === 'arc').length;
  assert.equal(arcs, 4, `arcs=${arcs} (neumático, llanta, buje, tapa buje)`);
  assert.ok(ctx.calls.includes('stroke'), 'dibuja los radios con stroke');
});

test('drawBike con size pequeño no dibuja (guard)', () => {
  const ctx = stubCtx();
  drawBike(ctx, 0, 0, 2, 0);
  assert.equal(ctx.calls.length, 0);
});

test('renderProfile dibuja la bici en el cursor cuando playhead está en vista', () => {
  const ctx = stubCtx();
  renderProfile(ctx, {
    width: 800,
    height: 400,
    plot: { left: 60, right: 780, top: 40, bottom: 360 },
    duration: 2700,
    view: { start: 0, end: 2700 },
    points: [
      { t: 0, i: 20 },
      { t: 1350, i: 80 },
      { t: 2700, i: 30 },
    ],
    playhead: 1350,
    bikeSize: 24,
  });
  assert.ok(ctx.calls.filter((c) => c === 'arc').length >= 4, 'dibuja la rueda (arcs)');
  assert.ok(ctx.calls.includes('fillText'), 'mantiene la burbuja de tiempo/intensidad');
});

test('renderProfile inclina la bici sobre una cuesta', () => {
  const steps = (pts, playhead) => {
    const ctx = stubCtx();
    renderProfile(ctx, {
      width: 800,
      height: 400,
      plot: { left: 60, right: 780, top: 40, bottom: 360 },
      duration: 2700,
      view: { start: 0, end: 2700 },
      points: pts,
      playhead,
      bikeSize: 24,
    });
    return ctx.calls.filter((c) => c === 'translate' || (Array.isArray(c) && c[0] === 'translate')).length;
  };
  const steep = [
    { t: 0, i: 5 },
    { t: 1350, i: 95 },
    { t: 2700, i: 5 },
  ];
  assert.equal(steps(steep, 675), 2, 'rota la bici sobre la subida (translate)');
});

test('la bici se apoya en el punto de contacto también en bajadas muy pronunciadas', () => {
  // Bajada 100 -> 0 en 4 s sobre 45 min: la pendiente real es enorme y con el
  // pivote antiguo (pendiente sin clamp) la bici salía disparada fuera de la curva.
  const pts = [
    { t: 0, i: 100 },
    { t: 120, i: 100 },
    { t: 124, i: 0 },
    { t: 2700, i: 0 },
  ];
  const ctx = stubCtx();
  renderProfile(ctx, {
    width: 1920,
    height: 1080,
    plot: { left: 80, right: 1840, top: 60, bottom: 1000 },
    duration: 2700,
    view: { start: 0, end: 2700 },
    points: pts,
    playhead: 122,
    bikeSize: 24,
  });
  const iRot = ctx.calls.findIndex((c) => Array.isArray(c) && c[0] === 'rotate');
  assert.ok(iRot > 0, 'rota la bici sobre la bajada');
  const [px, py] = ctx.calls[iRot - 1].slice(1);
  const back = ctx.calls[iRot + 1];
  assert.equal(back[0], 'translate');
  assert.ok(Math.abs(back[1] + px) < 1e-9 && Math.abs(back[2] + py) < 1e-9, 'deshace la rotación con el mismo punto');
  // el pivote es el punto de apoyo sobre la curva: dentro del gráfico y cerca de
  // la línea (con el pivote antiguo salía miles de píxeles por debajo del área)
  assert.ok(py > 60 && py < 1000, `el pivote sigue dentro del gráfico: y=${py.toFixed(1)}`);
  assert.ok(px > 80 && px < 1840, `el pivote sigue dentro del gráfico: x=${px.toFixed(1)}`);
  assert.ok(Math.abs(ctx.calls[iRot][1]) <= Math.PI / 6 + 1e-9, `ángulo clampeado a ±30º: ${ctx.calls[iRot][1]}`);
});

test('segmentSlope: sube con ángulo negativo en pantalla y clampa a ±30º', () => {
  const X = (t) => t;
  const Y = (v) => 100 - v;
  const pts = [
    { t: 0, i: 20 },
    { t: 100, i: 80 },
  ];
  const s = segmentSlope(pts, 50, 100, X, Y);
  assert.ok(s.angle < 0 && s.angle > -Math.PI / 6 - 1e-9, `angle=${s.angle}`);
  assert.equal(Math.round(s.slope * 100), -60);
  const flat = segmentSlope([{ t: 50, i: 50 }], 75, 100, X, Y);
  assert.equal(flat.angle, 0);
  const steep = segmentSlope([{ t: 0, i: 0 }, { t: 10, i: 100 }], 5, 10, X, Y);
  assert.ok(Math.abs(Math.abs(steep.angle) - Math.PI / 6) < 1e-9, `clamp=${steep.angle}`);
});

/* ------------------------------------------------------------------ */
/* perfil de bloques                                                    */
/* ------------------------------------------------------------------ */

test('en bloques el relleno son rectángulos, no trapecios', () => {
  const rampa = profile('line').calls;
  const bloques = profile('blocks').calls;
  // la rampa cierra cada tramo con moveTo/lineTo/closePath (aquí hay 2 tramos)
  const cierraRampa = rampa.filter((c) => c === 'closePath').length;
  const cierraBloques = bloques.filter((c) => c === 'closePath').length;
  assert.equal(cierraRampa, 2, 'la montaña rellena dos trapecios');
  assert.equal(cierraBloques, 0, 'los bloques no abren ningún trapecio');
  // y el bloque sale de un rect (el primer rect es el recorte del área de dibujo)
  const rects = bloques.filter((c) => Array.isArray(c) && c[0] === 'rect' && c[2] > 40);
  assert.equal(rects.length, 2, 'un rectángulo por tramo');
  const [, x, y, w, h] = rects[0];
  assert.equal(x, 60, 'el primer bloque empieza en el borde del gráfico');
  assert.ok(Math.abs(w - 360) < 1e-9, `ancho del bloque (100 s de 200): ${w}`);
  assert.ok(Math.abs(y - 296) < 1e-9, `altura del bloque a 20/100: ${y}`);
  assert.ok(Math.abs(y + h - 360) < 1e-9, `el bloque llega al suelo: ${y}+${h}`);
});

test('en bloques la línea sube en vertical, no en diagonal', () => {
  const lines = profile('blocks').calls.filter((c) => Array.isArray(c) && c[0] === 'lineTo');
  const verticales = lines.filter(([, x1, y1], i) => {
    const prev = lines[i - 1];
    return prev && prev[0] === 'lineTo' && Math.abs(prev[1] - x1) < 1e-9 && Math.abs(prev[2] - y1) > 1e-6;
  });
  assert.ok(verticales.length >= 3, `saltos verticales: ${verticales.length}`);
});

test('el perfil por defecto sigue siendo la montaña', () => {
  const sinShape = profile(undefined).calls;
  const conLine = profile('line').calls;
  const conBlocks = profile('blocks').calls;
  assert.equal(sinShape.filter((c) => c === 'closePath').length, 2);
  assert.equal(conLine.filter((c) => c === 'closePath').length, 2);
  assert.equal(conBlocks.filter((c) => c === 'closePath').length, 0);
});