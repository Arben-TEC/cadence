// Pruebas del perfil generado a partir de la energía del audio.
import test from 'node:test';
import assert from 'node:assert/strict';
import { perfilDesdeEnergia, resumenEnergia, describeAuto } from '../src/autoenergia.js';
import { calculaEnvolvente } from '../src/energia.js';

test('sin envolvente no hay perfil', () => {
  assert.deepEqual(perfilDesdeEnergia(null, 600), []);
  assert.deepEqual(perfilDesdeEnergia({ valores: [], paso: 0.5 }, 600), []);
  assert.deepEqual(perfilDesdeEnergia({ valores: [1], paso: 0.5 }, 0), []);
});

test('el perfil va del mínimo al máximo y respeta la duración', () => {
  const env = { valores: [0.1, 0.2, 0.9, 1, 0.9, 0.2, 0.1], paso: 10, dur: 70 };
  const pts = perfilDesdeEnergia(env, 70, { min: 20, max: 80, paso: 10, delta: 4 });
  assert.ok(pts.length >= 2, 'debe haber puntos');
  assert.equal(pts[0].t, 0);
  assert.equal(pts[pts.length - 1].t, 70);
  for (const p of pts) {
    assert.ok(p.i >= 20 && p.i <= 80, `intensidad fuera de rango: ${p.i}`);
    assert.ok(p.t >= 0 && p.t <= 70);
  }
});

test('los tiempos van en orden y no se repiten', () => {
  const env = { valores: Array.from({ length: 60 }, (_, i) => (i % 7) / 7), paso: 1, dur: 60 };
  const pts = perfilDesdeEnergia(env, 60, { paso: 5 });
  for (let k = 1; k < pts.length; k++) {
    assert.ok(pts[k].t > pts[k - 1].t, 'los tiempos deben crecer');
  }
});

test('una energía que sube da una intensidad que sube', () => {
  const sube = { valores: Array.from({ length: 20 }, (_, i) => 0.1 + (i / 19) * 0.8), paso: 1, dur: 20 };
  const pts = perfilDesdeEnergia(sube, 20, { min: 20, max: 90, paso: 2, delta: 1 });
  const primero = pts[0].i;
  const ultimo = pts[pts.length - 1].i;
  assert.ok(ultimo > primero, `esperaba ${ultimo} > ${primero}`);
});

test('una energía plana se queda en el medio del recorrido', () => {
  const plana = { valores: Array(20).fill(0.5), paso: 1, dur: 20 };
  const pts = perfilDesdeEnergia(plana, 20, { min: 20, max: 80, paso: 2, delta: 1 });
  assert.ok(pts.length >= 1);
  for (const p of pts) {
    assert.ok(p.i >= 40 && p.i <= 60, `en el medio del recorrido: ${p.i}`);
  }
});

test('un hueco de silencio baja la intensidad a la mínima', () => {
  // 40 s de música, luego 20 s de silencio, luego 40 s de música.
  const v = [];
  for (let i = 0; i < 40; i++) v.push(0.8);
  for (let i = 0; i < 20; i++) v.push(0);
  for (let i = 0; i < 40; i++) v.push(0.8);
  const env = { valores: v, paso: 1, dur: 100 };
  const pts = perfilDesdeEnergia(env, 100, { min: 20, max: 90, paso: 2, delta: 4 });
  // En el hueco la intensidad es constante y baja: el punto que cubre el hueco
  // (el último antes de la mitad del hueco) tiene que estar a nivel bajo.
  const cubre = [...pts].reverse().find((p) => p.t <= 50);
  assert.ok(cubre, 'debe haber un punto que cubra el hueco');
  assert.ok(cubre.i <= 30, `en el hueco la intensidad debe ser baja: ${cubre.i}`);
  // Y antes del hueco, la intensidad era alta.
  const antes = pts.filter((p) => p.t <= 39).pop();
  assert.ok(antes && antes.i >= 70, `antes del hueco debería ser alta: ${antes && antes.i}`);
});

test('el número de puntos está acotado', () => {
  const env = { valores: Array.from({ length: 5400 }, (_, i) => (Math.sin(i / 7) + 1) / 2), paso: 0.5, dur: 2700 };
  const pts = perfilDesdeEnergia(env, 2700, { paso: 5, maxPuntos: 60 });
  assert.ok(pts.length <= 130, `demasiados puntos: ${pts.length}`);
});

test('resumenEnergia encuentra el pico y los huecos', () => {
  const v = [0.1, 0.2, 0.3, 0, 0.9, 0, 0, 0, 0];
  const env = { valores: v, paso: 1, dur: 9 };
  const r = resumenEnergia(env);
  assert.equal(r.picoEn, 4);
  assert.ok(r.huecos.length >= 1, 'debe detectar el hueco');
  assert.ok(describeAuto(env, [], {}).length > 0);
});

test('perfilDesdeEnergia con bloques cuantiza a los niveles de zona', () => {
  const env = { valores: Array.from({ length: 30 }, (_, i) => i / 29), paso: 1, dur: 30 };
  const pts = perfilDesdeEnergia(env, 30, { min: 0, max: 100, bloques: true, delta: 1 });
  for (const p of pts) assert.equal(p.i % 20, 0, `nivel de bloque inválido: ${p.i}`);
});

test('funciona con una envolvente real calculada', () => {
  const fs = 8000;
  const muestras = new Float32Array(fs * 30);
  for (let i = 0; i < muestras.length; i++) {
    const t = i / fs;
    muestras[i] = Math.sin(2 * Math.PI * 110 * t) * (t < 10 ? 0.2 : t < 20 ? 0.9 : 0.4);
  }
  const env = calculaEnvolvente(muestras, fs, { paso: 0.5 });
  const pts = perfilDesdeEnergia(env, 30, { paso: 2, delta: 5 });
  assert.ok(pts.length >= 2);
  assert.equal(pts[0].t, 0);
});
