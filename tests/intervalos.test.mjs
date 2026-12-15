// Pruebas de las plantillas de clase (incluida la de intervalos a medida).
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateTemplate, templates, duracionIntervalos } from '../src/templates.js';

test('todas las plantillas devuelven puntos utilizables', () => {
  for (const key of Object.keys(templates)) {
    const pts = generateTemplate(key, 1800, 0);
    assert.ok(Array.isArray(pts), `${key} no devuelve una lista`);
    assert.ok(pts.length >= 2, `${key} devuelve muy pocos puntos: ${pts.length}`);
    for (const p of pts) {
      assert.ok(p.t >= 0 && p.t <= 1800, `${key}: tiempo fuera de rango: ${p.t}`);
      assert.ok(p.i >= 0 && p.i <= 100, `${key}: intensidad fuera de rango: ${p.i}`);
    }
    for (let k = 1; k < pts.length; k++) {
      assert.ok(pts[k].t > pts[k - 1].t, `${key}: los tiempos no crecen`);
    }
  }
});

test('la plantilla de intervalos usa los parámetros que se le pasan', () => {
  const pts = generateTemplate('intervalos', 1200, 0, {
    work: 30,
    rest: 30,
    reps: 4,
    high: 95,
    low: 30,
  });
  // calentamiento + 4×(30+30) = 240 s de intervalos
  const trabajos = pts.filter((p) => p.i === 95);
  assert.equal(trabajos.length, 4, `esperaba 4 trabajos, hay ${trabajos.length}`);
  const recuperaciones = pts.filter((p) => p.i === 30);
  assert.ok(recuperaciones.length >= 4);
  // el trabajo y la recuperación duran lo pedido
  const inicioTrabajo = trabajos[0].t;
  const finTrabajo = pts.find((p) => p.t > inicioTrabajo).t;
  assert.equal(finTrabajo - inicioTrabajo, 30);
});

test('la duración de los intervalos la marcan los parámetros', () => {
  // 5 min + 8×(45+15) + 5 min = 1080 s = 18 min
  assert.equal(duracionIntervalos({ work: 45, rest: 15, reps: 8 }), 1080);
  assert.equal(duracionIntervalos({ work: 30, rest: 30, reps: 4 }), 840);
});

test('los intervalos no se salen de la duración de la clase', () => {
  const pts = generateTemplate('intervalos', 300, 0, {
    work: 60, rest: 30, reps: 10, high: 90, low: 40,
  });
  for (const p of pts) assert.ok(p.t <= 300, `tiempo fuera: ${p.t}`);
});
