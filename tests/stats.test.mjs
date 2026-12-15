import test from 'node:test';
import assert from 'node:assert/strict';
import { classStats, difficultyOf } from '../src/stats.js';

test('classStats calcula métricas básicas', () => {
  const pts = [{ t: 0, i: 40 }, { t: 120, i: 80 }, { t: 300, i: 60 }];
  const s = classStats(pts, 300, { weightKg: 70 });
  assert.ok(s.intensity.avg >= 40 && s.intensity.avg <= 80);
  assert.ok(s.difficulty);
  assert.ok(typeof s.diffScore === 'number');
  assert.ok(s.kcal >= 0);
});

test('classStats con perfil plano', () => {
  const pts = [{ t: 0, i: 55 }, { t: 600, i: 55 }];
  const s = classStats(pts, 600, { weightKg: 70, sex: 'f' });
  assert.ok(s.intensity.std < 5);
  assert.equal(s.weightKg, 70);
});

test('sin puntos devuelve ceros seguros', () => {
  const s = classStats([], 0, { weightKg: 70 });
  assert.equal(s.duration, 0);
  assert.ok(s.kcal >= 0);
  assert.ok(s.tss >= 0);
  assert.equal(s.intensity.avg, 0);
});

test('un solo punto reparte toda la duración', () => {
  const s = classStats([{ t: 0, i: 80 }], 300, { weightKg: 80, sex: 'f' });
  assert.equal(s.duration, 300);
  assert.ok(s.kcal >= 0);
  assert.ok(s.intensity.avg >= 70);
});

test('las etiquetas de dificultad cubren toda la escala', () => {
  assert.equal(difficultyOf(0).key, 'suave');
  assert.equal(difficultyOf(4.4).key, 'suave');
  assert.equal(difficultyOf(4.5).key, 'moderada');
  assert.equal(difficultyOf(6.4).key, 'moderada');
  assert.equal(difficultyOf(6.5).key, 'dura');
  assert.equal(difficultyOf(8.4).key, 'dura');
  assert.equal(difficultyOf(8.5).key, 'extrema');
  assert.equal(difficultyOf(10).key, 'extrema');
});

test('una clase plana puntúa menos que una con picos y valles', () => {
  const flat = classStats([{ t: 0, i: 45 }, { t: 1200, i: 45 }], 1200);
  const jag = classStats(
    [
      { t: 0, i: 10 }, { t: 300, i: 95 }, { t: 600, i: 20 },
      { t: 900, i: 88 }, { t: 1200, i: 30 },
    ],
    1200
  );
  assert.ok(flat.diffScore < jag.diffScore, `${flat.diffScore} < ${jag.diffScore}`);
  assert.ok(jag.intensity.std > flat.intensity.std);
  assert.ok(flat.intensity.std < 1);
  // la variación es lo que separa una clase de otra
  assert.ok(jag.diffScore - flat.diffScore > 3, `${flat.diffScore} → ${jag.diffScore}`);
});

test('el peso se recorta al rango admitido', () => {
  assert.equal(classStats([{ t: 0, i: 50 }], 60, { weightKg: 5 }).weightKg, 30);
  assert.equal(classStats([{ t: 0, i: 50 }], 60, { weightKg: 500 }).weightKg, 200);
});

test('en bloques la intensidad leída por segundo es escalón', () => {
  // 150 s a 20 y luego 49 s a 80 (duración 199 para no contar el punto final)
  const pts = [{ t: 0, i: 20 }, { t: 150, i: 80 }];
  const s = classStats(pts, 199, { weightKg: 70, step: true });
  assert.equal(s.intensity.median, 20); // el bloque largo manda en la mediana
  assert.equal(s.samples.length, 200); // una muestra por segundo
  assert.equal(s.intensity.avg, 35); // 150 muestras a 20 + 50 a 80
  // en rampa la misma clase se lee como una subida y la mediana sube
  const rampa = classStats(pts, 199, { weightKg: 70 });
  assert.ok(rampa.intensity.median > 50, `mediana de rampa: ${rampa.intensity.median}`);
  assert.ok(rampa.intensity.avg > s.intensity.avg);
});

test('con FTP, la intensidad se lee como porcentaje del FTP', () => {
  const pts = [{ t: 0, i: 60 }, { t: 3600, i: 60 }];
  const s = classStats(pts, 3600, { weightKg: 70, ftp: 250 });
  assert.equal(s.ftp, 250);
  assert.equal(s.ifMedio, 0.6);
  assert.equal(s.vatiosMedios, 150);
  // TSS de TrainingPeaks: horas × IF × 100
  assert.equal(Math.round(s.tssFtp), 60);
});

test('sin FTP no hay traducción', () => {
  const s = classStats([{ t: 0, i: 60 }], 3600, { weightKg: 70 });
  assert.equal(s.ftp, 0);
  assert.equal(s.ifMedio, 0);
  assert.equal(s.tssFtp, 0);
});

test('el FTP se recorta al rango admitido', () => {
  assert.equal(classStats([{ t: 0, i: 50 }], 60, { ftp: 10 }).ftp, 50);
  assert.equal(classStats([{ t: 0, i: 50 }], 60, { ftp: 9000 }).ftp, 600);
});

test('la dificultad sigue al perfil que se ve', () => {  const plano = classStats([{ t: 0, i: 50 }, { t: 1800, i: 50 }], 1800, { weightKg: 70, step: true });
  const bloques = classStats(
    [{ t: 0, i: 0 }, { t: 600, i: 100 }, { t: 1200, i: 0 }, { t: 1800, i: 100 }],
    1800,
    { weightKg: 70, step: true }
  );
  const rampa = classStats(
    [{ t: 0, i: 0 }, { t: 600, i: 100 }, { t: 1200, i: 0 }, { t: 1800, i: 100 }],
    1800,
    { weightKg: 70 }
  );
  assert.ok(plano.diffScore < bloques.diffScore, `${plano.diffScore} < ${bloques.diffScore}`);
  // los mismos puntos puntúan distinto según cómo se lean: la nota es del perfil
  assert.ok(Math.abs(bloques.diffScore - rampa.diffScore) > 0.5,
    `bloques ${bloques.diffScore} vs rampa ${rampa.diffScore}`);
});