// Pruebas del historial de clases (carga de trabajo).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizaSesiones,
  agregaSesion,
  quitaSesion,
  totalesSesiones,
  resumenSemanal,
  rachaSesiones,
  fraseCarga,
  normalizaSesion,
} from '../src/sesiones.js';

const HOY = new Date(2026, 2, 18, 12, 0, 0); // miércoles 18 de marzo de 2026

function ses(fecha, extra = {}) {
  return {
    id: fecha,
    nombre: 'Clase',
    duracion: 2700,
    avg: 55,
    max: 88,
    tss: 50,
    kcal: 320,
    fecha: new Date(fecha).toISOString(),
    ...extra,
  };
}

test('una sesión inválida se descarta sin romper nada', () => {
  assert.equal(normalizaSesion(null), null);
  assert.equal(normalizaSesion({ duracion: 0 }), null);
  assert.equal(normalizaSesion({ duracion: 100, fecha: 'no-es-fecha' }), null);
  assert.equal(normalizaSesiones('nada').length, 0);
  assert.equal(normalizaSesiones([null, 3, {}]).length, 0);
});

test('agregar no duplica y ordena de más reciente a más antigua', () => {
  let l = [];
  l = agregaSesion(l, ses('2026-03-17T10:00:00'));
  l = agregaSesion(l, ses('2026-03-16T10:00:00'));
  l = agregaSesion(l, ses('2026-03-17T10:00:00'));
  assert.equal(l.length, 2);
  assert.equal(l[0].fecha.slice(0, 10), '2026-03-17');
});

test('quitar por id', () => {
  let l = agregaSesion([], ses('2026-03-17T10:00:00'));
  l = quitaSesion(l, '2026-03-17T10:00:00');
  assert.equal(l.length, 0);
});

test('totales suman minutos, TSS y kcal', () => {
  const l = [
    ses('2026-03-17T10:00:00', { duracion: 3600, tss: 60, kcal: 400 }),
    ses('2026-03-16T10:00:00', { duracion: 1800, tss: 30, kcal: 200 }),
  ];
  const t = totalesSesiones(l);
  assert.equal(t.sesiones, 2);
  assert.equal(t.minutos, 90);
  assert.equal(t.tss, 90);
  assert.equal(t.kcal, 600);
  assert.equal(t.mejorTss, 60);
});

test('el resumen semanal agrupa por semana de lunes a domingo', () => {
  // Domingo 15 de marzo de 2026: pertenece a la semana del lunes 9.
  const l = [
    ses('2026-03-15T10:00:00'),
    ses('2026-03-09T10:00:00'),
    ses('2026-03-16T10:00:00'),
  ];
  const semanas = resumenSemanal(l, 4, HOY);
  assert.equal(semanas.length, 4);
  const actual = semanas[semanas.length - 1];
  assert.equal(actual.sesiones, 1, 'el lunes 16 esta en la semana actual');
  const anterior = semanas[semanas.length - 2];
  assert.equal(anterior.sesiones, 2, 'domingo 15 y lunes 9 estan en la misma semana');
});

test('la racha cuenta los días seguidos', () => {
  const l = [
    ses('2026-03-18T09:00:00'),
    ses('2026-03-17T09:00:00'),
    ses('2026-03-16T09:00:00'),
    ses('2026-03-10T09:00:00'),
  ];
  const r = rachaSesiones(l, HOY);
  assert.equal(r.actual, 3);
  assert.equal(r.mejor, 3);
});

test('la racha no se rompe si hoy todavía no hay clase', () => {
  const l = [ses('2026-03-17T09:00:00'), ses('2026-03-16T09:00:00')];
  const r = rachaSesiones(l, HOY);
  assert.equal(r.actual, 2);
});

test('fraseCarga resume la semana', () => {
  const l = [ses('2026-03-17T09:00:00'), ses('2026-03-16T09:00:00')];
  const f = fraseCarga(l, HOY);
  assert.ok(f.includes('2 clases'));
  assert.ok(f.includes('90 min'));
  assert.ok(fraseCarga([], HOY).includes('Todavía no hay'));
});
