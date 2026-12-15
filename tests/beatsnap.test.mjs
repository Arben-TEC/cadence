import test from 'node:test';
import assert from 'node:assert/strict';
import { getSnapInterval, snapToGrid, getBeatGrid } from '../src/beatsnap.js';

test('getSnapInterval en 4/4', () => {
  assert.equal(getSnapInterval(120, '4/4', 'beat'), 0.5);
  assert.equal(getSnapInterval(120, '4/4', 'compas'), 2);
  assert.equal(getSnapInterval(120, '4/4', 'half_beat'), 0.25);
  assert.equal(getSnapInterval(120, '4/4', '2_beat'), 1);
});

test('el compás respeta el numerador del compás', () => {
  assert.equal(getSnapInterval(120, '3/4', 'compas'), 1.5);
  assert.equal(getSnapInterval(120, '6/8', 'compas'), 3);
  assert.equal(getSnapInterval(120, '2/4', 'compas'), 1);
});

test('sin BPM o en modo libre no hay rejilla', () => {
  assert.equal(getSnapInterval(0, '4/4', 'compas'), null);
  assert.equal(getSnapInterval(120, '4/4', 'free'), null);
  assert.equal(getSnapInterval(Number.NaN, '4/4', 'beat'), null);
});

test('snapToGrid redondea al múltiplo más cercano', () => {
  assert.equal(snapToGrid(2.3, 2), 2);
  assert.equal(snapToGrid(3.1, 2), 4);
  assert.equal(snapToGrid(0, 0.5), 0);
});

test('snapToGrid sin intervalo devuelve el tiempo tal cual', () => {
  assert.equal(snapToGrid(12.345, 0), 12.345);
  assert.equal(snapToGrid(12.345, null), 12.345);
});

test('el ajuste a compás cae en la rejilla musical', () => {
  const iv = getSnapInterval(120, '4/4', 'compas');
  for (const t of [1200.3, 1203.7, 1206.2, 1209.9]) {
    const s = snapToGrid(t, iv);
    assert.ok(Math.abs(s / iv - Math.round(s / iv)) < 1e-9, `${t} → ${s}`);
  }
});

test('getBeatGrid devuelve las marcas dentro del rango', () => {
  assert.deepEqual(getBeatGrid(0, 5, 2), [0, 2, 4]);
  // arranca en la primera marca dentro del rango, no en 0
  assert.deepEqual(getBeatGrid(1.5, 6, 2), [2, 4, 6]);
});

test('getBeatGrid con rango o intervalo inválido devuelve vacío', () => {
  assert.deepEqual(getBeatGrid(0, 10, 0), []);
  assert.deepEqual(getBeatGrid(10, 0, 2), []);
  assert.deepEqual(getBeatGrid(0, Number.NaN, 2), []);
});