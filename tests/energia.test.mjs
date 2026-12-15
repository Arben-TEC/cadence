// Pruebas de la envolvente de energía: node --test
import test from 'node:test';
import assert from 'node:assert/strict';

import { calculaEnvolvente, detectaSilencios } from '../src/energia.js';

/** Un audio sintético: trozos de ruido con la amplitud que se le pida. */
function audioTrozos(trozos, fs = 8000) {
  const n = trozos.reduce((a, t) => a + Math.round(t.dur * fs), 0);
  const muestras = new Float32Array(n);
  let i = 0;
  let semilla = 1;
  for (const t of trozos) {
    const largo = Math.round(t.dur * fs);
    for (let k = 0; k < largo; k++) {
      // Ruido determinista (para que la prueba no dependa del azar).
      semilla = (semilla * 1103515245 + 12345) & 0x7fffffff;
      muestras[i++] = ((semilla / 0x7fffffff) * 2 - 1) * t.amp;
    }
  }
  return { muestras, fs };
}

test('la envolvente sigue la forma del audio', () => {
  const { muestras, fs } = audioTrozos([
    { dur: 2, amp: 0.2 },
    { dur: 2, amp: 1.0 },
    { dur: 2, amp: 0.4 },
  ]);
  const env = calculaEnvolvente(muestras, fs, { paso: 0.5 });
  assert.ok(env, 'hay envolvente');
  assert.equal(env.paso, 0.5);
  assert.equal(env.valores.length, 12, '6 s en trozos de medio segundo');
  // Normalizado: el trozo fuerte es el máximo y el flojo, el mínimo.
  const max = Math.max(...env.valores);
  const min = Math.min(...env.valores);
  assert.ok(max > 0.9, `el máximo está normalizado: ${max}`);
  assert.ok(min < 0.3, `el mínimo está normalizado: ${min}`);
  // Y cada trozo está en su sitio: el segundo 2-4 es el fuerte.
  const fuerte = env.valores.slice(4, 8);
  assert.ok(fuerte.every((v) => v > 0.9), `el tramo fuerte: ${fuerte.join(' ')}`);
  const flojo = env.valores.slice(0, 4);
  assert.ok(flojo.every((v) => v < 0.3), `el tramo flojo: ${flojo.join(' ')}`);
});

test('la envolvente no se inventa con audio vacío', () => {
  assert.equal(calculaEnvolvente(null, 8000), null);
  assert.equal(calculaEnvolvente(new Float32Array(0), 8000), null);
  const env = calculaEnvolvente(new Float32Array(8000), 8000, { paso: 1 });
  assert.ok(env);
  assert.ok(env.valores.every((v) => v === 0), 'silencio puro: todo a cero');
});

test('detectaSilencios encuentra el hueco del medio', () => {
  const { muestras, fs } = audioTrozos([
    { dur: 4, amp: 0.8 },
    { dur: 3, amp: 0 },   // hueco
    { dur: 4, amp: 0.8 },
  ]);
  const env = calculaEnvolvente(muestras, fs, { paso: 0.5 });
  const huecos = detectaSilencios(env);
  assert.equal(huecos.length, 1, `un hueco: ${JSON.stringify(huecos)}`);
  assert.ok(Math.abs(huecos[0].t0 - 4) < 0.6, `empieza en el segundo 4: ${huecos[0].t0}`);
  assert.ok(Math.abs(huecos[0].t1 - 7) < 0.6, `acaba en el segundo 7: ${huecos[0].t1}`);
});

test('un hueco corto no cuenta (puede ser un golpe de percusión)', () => {
  const { muestras, fs } = audioTrozos([
    { dur: 4, amp: 0.8 },
    { dur: 1.5, amp: 0 },
    { dur: 4, amp: 0.8 },
  ]);
  const env = calculaEnvolvente(muestras, fs, { paso: 0.5 });
  assert.equal(detectaSilencios(env).length, 0, 'un segundo y medio no es un hueco');
  assert.equal(detectaSilencios(env, { minDur: 1 }).length, 1, 'si se pide menos, sí');
});

test('una canción que no se calla no tiene huecos', () => {
  const { muestras, fs } = audioTrozos([
    { dur: 5, amp: 0.8 },
    { dur: 5, amp: 0.5 },
  ]);
  const env = calculaEnvolvente(muestras, fs, { paso: 0.5 });
  assert.equal(detectaSilencios(env).length, 0);
});
