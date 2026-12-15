import test from 'node:test';
import assert from 'node:assert/strict';
import { generateTemplate, templates, genTabata, genEndurance } from '../src/templates.js';

test('templates tienen metadatos', () => {
  assert.ok(Object.keys(templates).length >= 8);
  assert.equal(templates.powerBuilding.name, 'Power Building');
});

test('powerBuilding genera puntos válidos y cubre duración', () => {
  const pts = generateTemplate('powerBuilding', 2700, 120);
  assert.ok(pts.length >= 2);
  assert.ok(Math.abs(pts[pts.length-1].t - 2700) < 2);
  for (const p of pts) { assert.ok(p.i>=0 && p.i<=100); assert.ok(p.t>=0); }
});

test('tabata genera intervalos nítidos', () => {
  const pts = genTabata(480, 120); // 8 min
  assert.ok(pts.length >= 4);
  assert.ok(Math.abs(pts[pts.length-1].t - 480) < 2);
});

test('endurance muy plano', () => {
  const pts = genEndurance(2700);
  const vals = pts.map(p=>p.i);
  const maxv=Math.max(...vals), minv=Math.min(...vals);
  assert.ok(maxv-minv < 10);
});

test('custom produce variación controlada', () => {
  const pts = generateTemplate('custom', 1800, 0, {base:60,varPct:0.2});
  assert.ok(pts.length>=2);
});
