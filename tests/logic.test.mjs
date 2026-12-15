// Pruebas de lógica pura (sin DOM): node --test
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ZONES,
  zoneOf,
  withAlpha,
  clamp,
  formatTime,
  snapTime,
  intensityAt,
  toBlockLevel,
  stepBlockLevel,
  BLOCK_LEVELS,
  normalizePoints,
  noteAt,
  nextChange,
  trendArrow,
  cadenciaPorDefecto,
  cadenciaDe,
  CADENCIA_MIN,
  CADENCIA_MAX,
  clampView,
  viewAround,
  zoomView,
  smoothPoints,
  classSummary,
  metOf,
} from '../src/utils.js';
import { renderProfile, buildSegments, pickTimeStep } from '../src/render.js';
import {
  parseProject,
  parseTimeString,
  buildProject,
  fileBase,
} from '../src/export.js';

test('zoneOf cubre 0..100 y colores', () => {
  assert.equal(zoneOf(0).short, '0-20');
  assert.equal(zoneOf(19.9).short, '0-20');
  assert.equal(zoneOf(20).short, '20-40');
  assert.equal(zoneOf(55).short, '40-60');
  assert.equal(zoneOf(60).short, '60-80');
  assert.equal(zoneOf(80).short, '80-100');
  assert.equal(zoneOf(1000).short, '80-100');
  assert.equal(ZONES.length, 5);
});

test('withAlpha', () => {
  assert.equal(withAlpha('#ffffff', 0.5), 'rgba(255,255,255,0.5)');
  assert.equal(withAlpha('#b91c1c', 0.13), 'rgba(185,28,28,0.13)');
});

test('formatTime', () => {
  assert.equal(formatTime(0), '0:00');
  assert.equal(formatTime(9), '0:09');
  assert.equal(formatTime(75), '1:15');
  assert.equal(formatTime(2745), '45:45');
  assert.equal(formatTime(3900), '1:05:00');
  assert.equal(formatTime(2745, { forceHours: true }), '0:45:45');
  assert.equal(formatTime(-5), '0:00');
});

test('snapTime a 5 y 10 s', () => {
  assert.equal(snapTime(63, 10), 60);
  assert.equal(snapTime(66, 10), 70);
  assert.equal(snapTime(62, 5), 60);
  assert.equal(snapTime(62.4, 5), 60);
  assert.equal(snapTime(62.6, 5), 65);
  assert.equal(snapTime(62.4, 0), 62.4);
  assert.equal(snapTime(2701, 10, 0, 2700), 2700);
});

test('intensityAt interpola y extrapola', () => {
  const p = [
    { t: 0, i: 20 },
    { t: 100, i: 60 },
    { t: 200, i: 40 },
  ];
  assert.equal(intensityAt(p, 0), 20);
  assert.equal(intensityAt(p, 50), 40);
  assert.equal(intensityAt(p, 150), 50);
  assert.equal(intensityAt(p, 200), 40);
  assert.equal(intensityAt(p, -10), 20);
  assert.equal(intensityAt(p, 9999), 40);
  assert.equal(intensityAt([], 10), 0);
  assert.equal(intensityAt([{ t: 5, i: 33 }], 10), 33);
});

test('normalizePoints ordena, deduplica y limita', () => {
  const out = normalizePoints([
    { t: 100, i: 150, note: '  escalada de pie  ' },
    { t: 10, i: -5 },
    { t: 10, i: 20 },
    { t: '50', i: '30' },
    null,
    undefined,
    'basura',
  ]);
  assert.deepEqual(out, [
    { t: 10, i: 0, note: '', c: 0 },
    { t: 50, i: 30, note: '', c: 0 },
    { t: 100, i: 100, note: 'escalada de pie', c: 0 },
  ]);
});

test('normalizePoints recorta la nota a 60 caracteres', () => {
  const out = normalizePoints([{ t: 5, i: 50, note: 'x'.repeat(80) }]);
  assert.equal(out[0].note.length, 60);
});

test('noteAt devuelve la nota del segmento actual', () => {
  const pts = [
    { t: 0, i: 30, note: 'llaneo' },
    { t: 60, i: 70, note: 'escalada de pie' },
    { t: 120, i: 50, note: '' },
    { t: 180, i: 20 },
  ];
  assert.equal(noteAt(pts, -1), '');
  assert.equal(noteAt(pts, 0), 'llaneo');
  assert.equal(noteAt(pts, 30), 'llaneo');
  assert.equal(noteAt(pts, 60), 'escalada de pie');
  assert.equal(noteAt(pts, 120), 'escalada de pie');
  assert.equal(noteAt(pts, 179), 'escalada de pie');
  assert.equal(noteAt(pts, 185), 'escalada de pie');
  assert.equal(noteAt(pts, 99999), 'escalada de pie');
  assert.equal(noteAt([], 5), '');
  assert.equal(noteAt(pts, 'abc'), '');
});

test('nextChange da el punto anterior, el próximo y los segundos restantes', () => {
  const pts = [{ t: 0, i: 50 }, { t: 10, i: 50 }, { t: 20, i: 80 }, { t: 30, i: 80 }];
  const mid = nextChange(pts, 15);
  assert.equal(mid.prev.i, 50);
  assert.equal(mid.next.i, 80);
  assert.equal(mid.secs, 5);
  // justo en t el punto cuenta como anterior, no como próximo
  assert.equal(nextChange(pts, 20).prev.i, 80);
  assert.equal(nextChange(pts, 20).next.i, 80);
  // pasado el último punto no queda nada pendiente
  assert.equal(nextChange(pts, 99).next, null);
  assert.equal(nextChange(pts, 99).secs, null);
  // antes del primer punto no hay anterior
  assert.equal(nextChange(pts, 0).prev.i, 50);
  // lista vacía o t inválido no rompen
  assert.deepEqual(nextChange([], 5), { prev: null, next: null, secs: null });
  assert.deepEqual(nextChange(pts, NaN), { prev: null, next: null, secs: null });
});

test('trendArrow señala la dirección y tolera el ruido de un decimal', () => {
  assert.equal(trendArrow(50, 80), '▲');
  assert.equal(trendArrow(80, 50), '▼');
  assert.equal(trendArrow(50, 50), '▶');
  assert.equal(trendArrow(50, 50.5), '▶');
  assert.equal(trendArrow(50, 52), '▲');
});

test('clampView / viewAround / zoomView respetan la duración', () => {
  const dur = 2700;
  assert.deepEqual(clampView({ start: -10, end: 100 }, dur), { start: 0, end: 110 });
  assert.deepEqual(clampView({ start: 2690, end: 2790 }, dur), { start: 2600, end: 2700 });
  assert.deepEqual(clampView({ start: 0, end: 9999 }, dur), { start: 0, end: 2700 });
  const v = viewAround(dur, 1000, 120);
  assert.equal(v.end - v.start, 120);
  assert.ok(v.start <= 1000 && v.end >= 1000);
  const z = zoomView(v, 0.5, 0, dur);
  assert.equal(Math.round(z.end - z.start), 60);
  const z2 = zoomView(v, 100, 0, dur);
  assert.equal(z2.end - z2.start, dur);
  // zoom con anclaje en el centro mantiene el tiempo bajo el cursor
  const z3 = zoomView(v, 0.5, 0.5, dur);
  assert.ok(Math.abs((z3.start + z3.end) / 2 - 1000) < 1e-6);
});

test('buildSegments cubre toda la duración con extremos constantes', () => {
  const pts = [
    { t: 60, i: 20 },
    { t: 120, i: 80 },
  ];
  const segs = buildSegments(pts, 180);
  assert.equal(segs[0].t0, 0);
  assert.equal(segs[0].t1, 60);
  assert.equal(segs[segs.length - 1].t1, 180);
  assert.equal(segs[1].color, ZONES[2].color); // media (20+80)/2 = 50 -> naranja
  assert.equal(segs[0].color, ZONES[1].color); // tramo plano a 20 -> verde
  assert.equal(segs[2].color, ZONES[4].color); // tramo plano a 80 -> rojo oscuro
  const contiguous = segs.every((s, i) => i === 0 || Math.abs(s.t0 - segs[i - 1].t1) < 1e-9);
  assert.ok(contiguous, 'segmentos contiguos');
});

test('pickTimeStep escala con el zoom', () => {
  // 45 min en 1700 px -> marcas de 5 min (300 s)
  assert.equal(pickTimeStep(2700, 1700), 300);
  assert.ok(pickTimeStep(2700, 1000) % 300 === 0);
  // muy alejado -> pasos mayores
  assert.ok(pickTimeStep(2700, 300) >= 600);
  // muy cerca -> pasos pequeños
  assert.ok(pickTimeStep(60, 1700) <= 10);
  assert.ok(pickTimeStep(10, 1700) <= 1);
});

test('parseProject acepta JSON propio y normaliza', () => {
  const p = buildProject({
    name: 'Ritmo 45',
    duration: 2700,
    points: [
      { t: 300, i: 90, note: 'escalada de pie' },
      { t: 0, i: 20 },
    ],
    snap: 5,
    fileName: 'x.mp3',
  });
  assert.equal(p.points[0].t, 0);
  assert.equal(p.points[1].note, 'escalada de pie');
  const back = parseProject(JSON.stringify(p));
  assert.equal(back.name, 'Ritmo 45');
  assert.equal(back.duration, 2700);
  assert.equal(back.snap, 5);
  assert.equal(back.points.length, 2);
  assert.equal(back.points[1].note, 'escalada de pie');
  assert.equal(parseTimeString('12:34'), 754);
  assert.equal(parseTimeString('1:02:03'), 3723);
  assert.equal(parseTimeString('90'), 90);
  assert.throws(() => parseProject('no json'), /JSON/);
});

test('la descripción viaja en el JSON y en el .cadence', () => {
  const p = buildProject({
    name: 'Clase',
    desc: 'Trabajo de resistencia',
    duration: 600,
    points: [{ t: 0, i: 50 }],
  });
  assert.equal(p.desc, 'Trabajo de resistencia');
  assert.equal(parseProject(JSON.stringify(p)).desc, 'Trabajo de resistencia');
});

test('parseTimeString no inventa segundos con partes no numéricas', () => {
  assert.equal(parseTimeString('xx:12'), 0);
  assert.equal(parseTimeString('12:xx'), 0);
});

test('fileBase genera nombres de archivo seguros', () => {
  assert.equal(fileBase('Sesión 45 · ñ!'), 'sesion-45-n');
  assert.equal(fileBase(''), '');
});

/* --- smoke test del render con un contexto 2D simulado --- */
function stubCtx() {
  const calls = [];
  const rec = (name) => (...a) => calls.push({ name, args: a });
  const ctx = {
    calls,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 0,
    font: '',
    textAlign: '',
    textBaseline: '',
    save: rec('save'),
    restore: rec('restore'),
    beginPath: rec('beginPath'),
    closePath: rec('closePath'),
    moveTo: rec('moveTo'),
    lineTo: rec('lineTo'),
    rect: rec('rect'),
    arc: rec('arc'),
    arcTo: rec('arcTo'),
    clip: rec('clip'),
    fill: rec('fill'),
    stroke: rec('stroke'),
    fillRect: rec('fillRect'),
    strokeRect: rec('strokeRect'),
    clearRect: rec('clearRect'),
    fillText: rec('fillText'),
    setLineDash: rec('setLineDash'),
    measureText: (t) => ({ width: String(t).length * 6 }),
    createLinearGradient: () => ({ addColorStop: rec('addColorStop') }),
    translate: rec('translate'),
    rotate: rec('rotate'),
  };
  return ctx;
}

test('renderProfile dibuja bandas, área coloreada y puntos', () => {
  const ctx = stubCtx();
  renderProfile(ctx, {
    width: 1600,
    height: 900,
    plot: { left: 190, right: 1830, top: 210, bottom: 880 },
    duration: 2700,
    view: { start: 0, end: 2700 },
    points: [
      { t: 0, i: 20 },
      { t: 1200, i: 95 },
      { t: 2700, i: 40 },
    ],
    playhead: 600,
    timeStep: 300,
    header: true,
    title: 'Clase test',
    subtitle: '45:00',
    selected: 1,
    footer: 'pie',
  });
  for (const fn of ['fillRect', 'stroke', 'fillText', 'arc', 'fill', 'moveTo', 'lineTo']) {
    assert.ok(ctx.calls.some((c) => c.name === fn), `usa ctx.${fn}()`);
  }
  const labels = ctx.calls.filter((c) => c.name === 'fillText').map((c) => c.args[0]);
  assert.ok(labels.includes('45:00') || labels.includes('0:00'), 'marca el eje de tiempo');
  assert.ok(labels.some((l) => /^0:0\d:00$|^1:00:00$|^40:00$|^45:00$/.test(l)), 'marcas cada 5 min');
});

test('renderProfile no falla con lista vacía ni con datos mínimos', () => {
  const ctx = stubCtx();
  renderProfile(ctx, {
    width: 320,
    height: 220,
    plot: { left: 40, right: 300, top: 30, bottom: 120 },
    duration: 0,
    points: [],
  });
  assert.ok(ctx.calls.length > 0);
});

test('renderProfile pinta el área con el color de cada zona', () => {
  const ctx = stubCtx();
  const stack = [];
  const orig = ctx.fillStyle;
  Object.defineProperty(ctx, 'fillStyle', {
    get: () => stack[stack.length - 1] ?? orig,
    set: (v) => stack.push(v),
  });
  renderProfile(ctx, {
    width: 800,
    height: 400,
    plot: { left: 50, right: 750, top: 20, bottom: 350 },
    duration: 100,
    points: [
      { t: 0, i: 10 },
      { t: 100, i: 90 },
    ],
  });
  const used = [...new Set(stack)];
  for (const z of ZONES) {
    assert.ok(
      // Las bandas y el relleno van muy tenues sobre el negro: lo que da color
      // a la gráfica es la línea, que usa el color de zona a pleno.
      used.includes(withAlpha(z.color, 0.16)) ||
        used.includes(withAlpha(z.color, 0.11)) ||
        used.includes(withAlpha(z.color, 0.05)),
      `el render usa el color ${z.color} (${z.short})`
    );
  }
});

/* ---------------- suavizar la montaña ---------------- */

test('smoothPoints mantiene extremos, tiempos y notas', () => {
  const pts = [
    { t: 0, i: 10, note: 'calor' },
    { t: 60, i: 90, note: 'sprint' },
    { t: 120, i: 10 },
  ];
  const out = smoothPoints(pts, 0.6);
  assert.equal(out.length, 3);
  assert.equal(out[0].i, 10, 'el primer punto es un ancla');
  assert.equal(out[2].i, 10, 'el último punto es un ancla');
  assert.equal(out[0].note, 'calor');
  assert.equal(out[1].note, 'sprint');
  assert.deepEqual(out.map((p) => p.t), [0, 60, 120]);
  assert.ok(out[1].i < 90 && out[1].i > 10, `el pico baja pero no de golpe: ${out[1].i}`);
});

test('smoothPoints con strength 0 no toca nada y con [] no revienta', () => {
  const pts = [
    { t: 0, i: 10 },
    { t: 30, i: 80 },
    { t: 60, i: 30 },
  ];
  assert.deepEqual(smoothPoints(pts, 0).map((p) => p.i), [10, 80, 30]);
  assert.deepEqual(smoothPoints([], 0.6), []);
  assert.deepEqual(smoothPoints([{ t: 0, i: 5 }, { t: 10, i: 6 }], 0.6).map((p) => p.i), [5, 6]);
});

test('suavizar repetidamente tiende a la recta que une los extremos', () => {
  let pts = [
    { t: 0, i: 0 },
    { t: 50, i: 100 },
    { t: 100, i: 0 },
  ];
  for (let k = 0; k < 12; k++) pts = smoothPoints(pts, 0.6);
  assert.ok(pts[1].i < 12, `el pico se aplana: ${pts[1].i}`);
});

/* ---------------- resumen de la clase ---------------- */

/* ------------------------------------------------------------------ */
/* perfil de bloques (escalón)                                          */
/* ------------------------------------------------------------------ */

test('intensityAt en bloques mantiene el valor hasta el punto siguiente', () => {
  const pts = [{ t: 0, i: 20 }, { t: 100, i: 80 }, { t: 200, i: 40 }];
  // rampa: en medio del tramo va por la mitad
  assert.equal(intensityAt(pts, 50), 50);
  // bloque: sigue en 20 hasta el punto siguiente
  assert.equal(intensityAt(pts, 50, { step: true }), 20);
  assert.equal(intensityAt(pts, 50, { step: false }), 50);
  assert.equal(intensityAt(pts, 99.9, { step: true }), 20);
  assert.equal(intensityAt(pts, 100, { step: true }), 80);
  assert.equal(intensityAt(pts, 150, { step: true }), 80);
  assert.equal(intensityAt(pts, 199.9, { step: true }), 80);
  assert.equal(intensityAt(pts, 200, { step: true }), 40);
});

test('en bloques los extremos también se mantienen', () => {
  const pts = [{ t: 10, i: 60 }, { t: 100, i: 20 }];
  assert.equal(intensityAt(pts, 0, { step: true }), 60); // antes del primer punto
  assert.equal(intensityAt(pts, 300, { step: true }), 20); // después del último
});

test('toBlockLevel lleva la intensidad al borde de zona más cercano', () => {
  assert.deepEqual(BLOCK_LEVELS, [0, 20, 40, 60, 80, 100]);
  for (const lv of BLOCK_LEVELS) assert.equal(toBlockLevel(lv), lv);
  assert.equal(toBlockLevel(9), 0);
  assert.equal(toBlockLevel(11), 20);
  assert.equal(toBlockLevel(52), 60);
  assert.equal(toBlockLevel(500), 100);
  assert.equal(toBlockLevel(-20), 0);
  assert.equal(toBlockLevel(Number.NaN), 0);
});

test('stepBlockLevel sube y baja de zona en zona', () => {
  assert.equal(stepBlockLevel(40, 1), 60);
  assert.equal(stepBlockLevel(40, -1), 20);
  assert.equal(stepBlockLevel(40, 1, 5), 100); // ⇧ arriba: hasta el tope
  assert.equal(stepBlockLevel(100, 1), 100); // ya está arriba
  assert.equal(stepBlockLevel(0, -1), 0);
  assert.equal(stepBlockLevel(100, -1, 5), 0);
  // si el punto quedó en un valor intermedio, se cuenta desde su zona
  assert.equal(stepBlockLevel(47, 1), 60);
  assert.equal(stepBlockLevel(47, -1), 20);
  assert.equal(stepBlockLevel(100, 0), 100); // dirección 0 = quieto
});

test('classSummary reparte el tiempo por zona según el perfil que se ve', () => {
  // 100 s de Calor y 100 s a Máximo. La rampa declara tiempo en las cinco
  // zonas intermedias; los bloques solo en las dos de los extremos.
  const pts = [{ t: 0, i: 0 }, { t: 100, i: 100 }];
  const zonas = (s) => Object.fromEntries(s.zones.map((z) => [z.label, Math.round(z.seconds)]));
  const rampa = zonas(classSummary(pts, 200, 70));
  const bloques = zonas(classSummary(pts, 200, 70, { step: true }));
  assert.equal(rampa.Fácil + rampa.Ritmo + rampa.Intenso, 60);
  assert.equal(bloques.Calor, 100);
  assert.equal(bloques['Máximo'], 100);
  assert.equal(bloques.Fácil, 0);
  assert.equal(bloques.Ritmo, 0);
  assert.equal(bloques.Intenso, 0);
  // y la media sí difiere: en la rampa el último tramo cuenta como una subida
  // a 100, en bloques son 100 s a tope
  assert.ok(Math.abs(classSummary(pts, 200, 70, { step: true }).avg - 50) < 1e-9);
  assert.ok(Math.abs(classSummary(pts, 200, 70).avg - 75) < 1e-9);
});

test('classSummary sin step no cambia de comportamiento', () => {
  const pts = [{ t: 0, i: 10 }, { t: 60, i: 50 }, { t: 120, i: 90 }];
  assert.deepEqual(classSummary(pts, 180, 70), classSummary(pts, 180, 70, { step: false }));
});

test('classSummary reparte el tiempo exacto en cada zona', () => {
  // 10→50 (60 s), 50→90 (60 s) y los 60 s finales a 90
  const pts = [
    { t: 0, i: 10 },
    { t: 60, i: 50 },
    { t: 120, i: 90 },
  ];
  const s = classSummary(pts, 180, 70);
  const secs = Object.fromEntries(s.zones.map((z) => [z.label, z.seconds]));
  assert.equal(s.duration, 180);
  assert.equal(s.segments, 3);
  assert.equal(secs.Calor, 15); // de 10 a 20 en los primeros 15 s
  assert.equal(secs.Fácil, 30);
  assert.equal(secs.Ritmo, 30);
  assert.equal(secs.Intenso, 30);
  assert.equal(secs.Máximo, 75); // el final de la rampa + los 60 s a 90
  assert.ok(Math.abs(s.zones.reduce((a, z) => a + z.seconds, 0) - 180) < 1e-6);
  assert.ok(Math.abs(s.avg - (30 * 60 + 70 * 60 + 90 * 60) / 180) < 1e-9, `media ponderada: ${s.avg}`);
  assert.equal(s.max, 90);
  assert.ok(Math.abs(s.tss - (180 / 3600) * s.avg) < 1e-9, `TSS = horas × media: ${s.tss}`);
});

test('classSummary con un perfil plano deja todo el tiempo en su zona', () => {
  const s = classSummary([{ t: 0, i: 50 }], 120, 70);
  assert.equal(s.zones[2].seconds, 120);
  assert.equal(s.zones.filter((z) => z.seconds > 0).length, 1);
  assert.equal(s.avg, 50);
  assert.equal(s.max, 50);
});

test('classSummary corta los tramos en las fronteras de zona', () => {
  // rampa 10 -> 90 en 80 s: cruza 20/40/60/80 en 10, 30, 50 y 70 s
  const s = classSummary([{ t: 0, i: 10 }, { t: 80, i: 90 }], 80, 70);
  const secs = Object.fromEntries(s.zones.map((z) => [z.label, z.seconds]));
  assert.equal(Math.round(secs.Calor), 10);
  assert.equal(Math.round(secs.Fácil), 20);
  assert.equal(Math.round(secs.Ritmo), 20);
  assert.equal(Math.round(secs.Intenso), 20);
  assert.equal(Math.round(secs.Máximo), 10);
  const total = s.zones.reduce((a, z) => a + z.seconds, 0);
  assert.ok(Math.abs(total - 80) < 1e-6, `las zonas suman la duración: ${total}`);
});

test('classSummary mantiene la intensidad tras el último punto', () => {
  const s = classSummary([{ t: 0, i: 10 }, { t: 10, i: 20 }], 110, 70);
  const secs = Object.fromEntries(s.zones.map((z) => [z.label, z.seconds]));
  assert.equal(Math.round(secs.Calor), 10); // la rampa 10→20
  assert.equal(Math.round(secs.Fácil), 100); // 100 s finales a 20 (ya es zona Fácil)
});

test('classSummary excluye del recuento y del máximo los puntos fuera de la clase', () => {
  // audio de 30 s con una montaña de 3 min: los dos últimos puntos quedan fuera
  const pts = [{ t: 0, i: 30 }, { t: 10, i: 60 }, { t: 20, i: 80 }, { t: 40, i: 100 }, { t: 170, i: 50 }];
  const s = classSummary(pts, 30, 70);
  assert.equal(s.segments, 3);
  assert.equal(s.dropped, 2);
  assert.equal(s.max, 80); // no el 100 del punto que ya no existe en la clase
});

test('classSummary sin duración cuenta todos los puntos', () => {
  const s = classSummary([{ t: 0, i: 30 }, { t: 100, i: 80 }], 0, 70);
  assert.equal(s.segments, 2);
  assert.equal(s.dropped, 0);
});

test('classSummary sin puntos o sin duración no divide por cero', () => {
  const vacio = classSummary([], 1800, 70);
  assert.equal(vacio.avg, 0);
  assert.equal(vacio.tss, 0);
  assert.equal(vacio.kcal, 0);
  assert.equal(vacio.zones.reduce((a, z) => a + z.seconds, 0), 0);
  const sinDur = classSummary([{ t: 0, i: 50 }], 0, 70);
  assert.equal(sinDur.avg, 0);
  assert.equal(sinDur.kcal, 0);
});

test('classSummary estima MET y calorías con el peso', () => {
  assert.equal(metOf(0), 3.5);
  assert.equal(metOf(100), 12);
  const pts = [{ t: 0, i: 100 }];
  const s70 = classSummary(pts, 60, 70);
  const s80 = classSummary(pts, 60, 80);
  assert.ok(s70.kcal > 0);
  assert.ok(Math.abs(s80.kcal / s70.kcal - 80 / 70) < 0.001, 'las calorías escalan con el peso');
  // 12 MET * 3,5 * 70 / 200 = 14,7 kcal/min -> 14,7 en 1 min
  assert.ok(Math.abs(s70.kcal - 14.7) < 0.01, `kcal/min: ${s70.kcal}`);
});

/* ------------------------------------------- cadencia objetivo (rpm) */

test('la cadencia por defecto sale de la zona del punto', () => {
  assert.equal(cadenciaPorDefecto(0), 70);   // Calor
  assert.equal(cadenciaPorDefecto(20), 80);  // Fácil
  assert.equal(cadenciaPorDefecto(40), 88);  // Ritmo
  assert.equal(cadenciaPorDefecto(60), 96);  // Intenso
  assert.equal(cadenciaPorDefecto(100), 104); // Máximo
  // dentro de una zona, la misma cadencia
  assert.equal(cadenciaPorDefecto(35), 80);
  assert.equal(cadenciaPorDefecto(75), 96);
});

test('un punto con cadencia propia manda sobre la de su intensidad', () => {
  assert.equal(cadenciaDe({ i: 50 }), 88);
  assert.equal(cadenciaDe({ i: 50, c: 102 }), 102);
  // una cadencia fuera de rango se ignora: la de la intensidad
  assert.equal(cadenciaDe({ i: 50, c: 5 }), 88);
  assert.equal(cadenciaDe({ i: 50, c: 900 }), 88);
});

test('normalizePoints conserva la cadencia y descarta las imposibles', () => {
  const p = normalizePoints([
    { t: 0, i: 50, c: 95 },
    { t: 10, i: 50, c: 900 },
    { t: 20, i: 50 },
  ]);
  assert.equal(p[0].c, 95);
  assert.equal(p[1].c, 160, 'una cadencia enorme se recorta al máximo');
  assert.equal(p[2].c, 0, 'sin cadencia: la que toque por la intensidad');
  assert.ok(cadenciaDe(p[2]) > 0);
});

test('las cadencias por defecto están en un rango que se puede pedalear', () => {
  for (let i = 0; i <= 100; i += 5) {
    const c = cadenciaPorDefecto(i);
    assert.ok(c >= CADENCIA_MIN && c <= CADENCIA_MAX, `cadencia ${c} en intensidad ${i}`);
  }
});
