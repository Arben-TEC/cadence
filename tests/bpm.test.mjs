// tests/bpm.test.mjs — el detector de BPM por tramos.
//
// Lo que importa aquí no es solo acertar el tempo: es que NO baile. Una canción
// tiene picos y valles (entrada, drop, coro) y si cada tramo se descifra por
// separado el BPM va saltando sin sentido, que es lo que se veía en pantalla.
import test from 'node:test';
import assert from 'node:assert/strict';
import { detectarBpm } from '../src/bpm.js';

const FS = 8000;

/** Metrónomo: golpe en cada pulso, con ruido de fondo y variación leve. */
function metronomo(bpm, segundos = 40, opts = {}) {
  const { deriva = 0, entrada = 0, ruido = 0.15 } = opts;
  const n = Math.round(segundos * FS);
  const d = new Float32Array(n);
  const beat = 60 / bpm;
  let rng = 12345;
  const azar = () => ((rng = (rng * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 2 - 1;
  for (let s = 0; s < segundos; s += 0.001) {
    const t = s + (deriva ? Math.sin(s / 5) * deriva : 0);
    const pos = Math.round(t * FS);
    if (pos < 0 || pos >= n) continue;
    const frac = t / beat - Math.floor(t / beat);
    if (frac < 0.08) d[pos] += Math.sin(2 * Math.PI * 220 * frac * beat) * Math.exp(-frac * 40);
    // zona sin pulsos: el detector tiene que aguantar los huecos
    if (entrada && t < entrada) continue;
    d[pos] += azar() * ruido * 0.3;
  }
  return d;
}

/** Silencio: no hay tempo que sacar. */
function silencio(segundos = 20) {
  return new Float32Array(Math.round(segundos * FS));
}

/** El salto mayor entre tramos consecutivos: la medida de que "baila". */
function saltoMayor(v) {
  return v.reduce((m, x, i) => (i ? Math.max(m, Math.abs(x - v[i - 1])) : 0), 0);
}

test('detecta el tempo de un metrónomo limpio', () => {
  for (const bpm of [96, 110, 128, 140, 160, 174]) {
    const { v, global } = detectarBpm(metronomo(bpm), FS);
    assert.ok(global, `${bpm} BPM: no encontró tempo`);
    assert.ok(Math.abs(global - bpm) <= 1, `${bpm} BPM: detectó ${global.toFixed(1)}`);
    assert.ok(Math.abs(v[Math.floor(v.length / 2)] - bpm) <= 1, `${bpm} BPM: tramo ${v[Math.floor(v.length / 2)]}`);
  }
});

test('el BPM no baila dentro de una misma canción', () => {
  // Antes cada tramo iba por su cuenta y appeared 128, 160, 128, 182…
  for (const bpm of [110, 128, 145]) {
    const { v } = detectarBpm(metronomo(bpm, 40, { deriva: 0.008, ruido: 0.4 }), FS);
    const salto = saltoMayor(v);
    assert.ok(salto <= 2, `${bpm} BPM: salta ${salto} BPM entre tramos (${v.join(', ')})`);
  }
});

test('aguanta una entrada en silencio al principio', () => {
  const { v, global } = detectarBpm(metronomo(128, 40, { entrada: 8 }), FS);
  assert.ok(global, 'no encontró tempo');
  assert.ok(Math.abs(global - 128) <= 1, `detectó ${global.toFixed(1)}`);
  // los primeros tramos heredan un valor, no se quedan a cero
  assert.ok(v.slice(0, 3).every((x) => x > 0), `tramos iniciales vacíos: ${v.slice(0, 3)}`);
});

test('no inventa un tempo donde no lo hay', () => {
  assert.equal(detectarBpm(silencio(), FS).global, 0);
  // muy corto: no hay sitio para ver un tempo
  assert.equal(detectarBpm(metronomo(128, 1), FS).global, 0);
});

test('siempre devuelve un tramo por cada 4 s, y ninguno a cero', () => {
  const segundos = 40;
  const { v } = detectarBpm(metronomo(128, segundos, { deriva: 0.01, ruido: 0.5 }), FS);
  // Un tramo cada hop SEGUNDOS, ni uno de más: se cuenta con la duración real del
  // audio, no con el número de muestras (una vez salían 1.800 tramos para 180 s).
  const esperados = Math.ceil(segundos / 4) + 1;
  assert.ok(Math.abs(v.length - esperados) <= 1, `${v.length} tramos para ${segundos} s (esperados ~${esperados})`);
  assert.ok(v.every((x) => x > 0), `hay tramos a cero: ${v.join(', ')}`);
  assert.ok(v.every((x) => x >= 80 && x <= 180), `BPM fuera de rango: ${v.join(', ')}`);
});

test('el número de tramos no depende de la frecuencia de muestreo', () => {
  // La app decodifica a 8 kHz, pero la función tiene que dar lo mismo con 44,1 kHz
  // que es como llega un MP3 sin decodificar.
  const audio = metronomo(128, 20);
  const { v: a8 } = detectarBpm(audio, FS);
  const grande = new Float32Array(audio.length * 6);
  for (let i = 0; i < grande.length; i++) grande[i] = audio[Math.floor(i / 6)];
  const { v: a44 } = detectarBpm(grande, 44100);
  assert.ok(Math.abs(a8.length - a44.length) <= 1, `${a8.length} tramos a 8 kHz y ${a44.length} a 44,1 kHz`);
});

/* ---- solo en los puntos ---- */

test('con anclas, mide el punto y lo mantiene hasta el siguiente', () => {
  const { v } = detectarBpm(metronomo(128, 40), FS, { anclas: [10, 25] });
  const tramo = (t) => v[Math.floor(t / 4)];
  assert.ok(Math.abs(tramo(10) - 128) <= 1, `en el punto 1: ${tramo(10)}`);
  assert.ok(Math.abs(tramo(24) - 128) <= 1, `antes del punto 2: ${tramo(24)}`);
  assert.ok(Math.abs(tramo(25) - 128) <= 1, `en el punto 2: ${tramo(25)}`);
  assert.ok(Math.abs(tramo(39) - 128) <= 1, `el último punto manda hasta el final: ${tramo(39)}`);
});

test('sin punto no se mide nada: la rejilla se apaga antes del primero', () => {
  const { v, global } = detectarBpm(metronomo(128, 40), FS, { anclas: [20] });
  assert.ok(global, 'el tempo global sigue calculándose');
  assert.ok(v.slice(0, 5).every((x) => x === 0), `antes del punto hay BPM: ${v.slice(0, 5)}`);
  assert.ok(v[Math.floor(30 / 4)] > 0, 'a partir del punto sí hay BPM');
});

test('sin puntos no se devuelve ningún tramo con BPM', () => {
  const { v } = detectarBpm(metronomo(128, 40), FS, { anclas: [] });
  assert.ok(v.every((x) => x === 0), `hay BPM sin puntos: ${v.join(', ')}`);
});

test('sin BPM global los puntos se miden igual (no se apaga todo)', () => {
  // Este es el fallo que veía el usuario: una canción sin un pico global claro
  // devolvía TODOS los tramos a cero y salía "no se pudo detectar el BPM" con el
  // gráfico lleno de puntos. El global es una referencia, no una puerta: cada
  // punto tiene que poder medirse por su cuenta.
  // Audio con pulso solo a partir del segundo 20: antes no hay nada que medir.
  const n = Math.round(50 * FS);
  const d = new Float32Array(n);
  const beat = 60 / 128;
  let rng = 555;
  const azar = () => ((rng = (rng * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 2 - 1;
  for (let s = 20; s < 50; s += 0.001) {
    const pos = Math.round(s * FS);
    if (pos >= n) break;
    const frac = s / beat - Math.floor(s / beat);
    if (frac < 0.08) d[pos] += Math.sin(2 * Math.PI * 200 * frac * beat) * Math.exp(-frac * 40);
    d[pos] += azar() * 0.12;
  }
  const { v, global } = detectarBpm(d, FS, { anclas: [30, 40] });
  const leidos = v.filter((x) => x > 0);
  assert.ok(leidos.length > 0, 'no se midió ningún punto aunque el audio tiene pulso');
  assert.ok(leidos.every((x) => Math.abs(x - 128) <= 2), `leyó ${leidos.join(', ')}`);
  // Da igual lo que dé el global: lo que no puede pasar es devolver nada.
  assert.ok(global === 0 || Math.abs(global - 128) <= 2, `global=${global}`);
});

test('los puntos que caen fuera del audio se cuentan aparte', () => {
  // Clase de 45 min con un mix de 8: los puntos de la parte final no tienen
  // canción debajo. No es que el detector falle, así que no deben mezclarse con
  // "no hay pulso": se devuelven aparte para poder decirlo con otras palabras.
  const d = metronomo(128, 480); // 8 minutos
  const { v, fuera } = detectarBpm(d, FS, { anclas: [300, 1200, 1800] });
  assert.ok(v[Math.floor(300 / 4)] > 0, 'el punto dentro del audio sí debe medir');
  assert.equal(fuera, 2, `los 2 puntos fuera del audio no se contaron (${fuera})`);
  assert.ok(v.slice(Math.floor(1200 / 4)).every((x) => x === 0), 'fuera del audio no hay BPM');
});

test('audio largo no se queda sin medir', () => {
  // Un MP3 largo (o un mix de varias canciones) es el caso que más se quejaba:
  // tiene que seguir dando BPM en los puntos, no quedarse vacío.
  const { v, fuera } = detectarBpm(metronomo(128, 1800, { ruido: 0.4 }), FS, { anclas: [600, 1200, 1700] });
  assert.equal(fuera, 0, `puntos marcados como fuera del audio sin motivo (${fuera})`);
  assert.ok(v.filter((x) => x > 0).length >= 3, 'no midió los puntos del audio largo');
});

test('cada punto se mide sin salirse del tempo de la canción', () => {
  // El tempo global sigue mandando (±4 %): sirve de red contra las octavas. Un
  // punto dentro de ese margen da el tempo real, no el del vecino ni la mitad.
  for (const bpm of [110, 128, 150]) {
    const { v, global } = detectarBpm(metronomo(bpm, 40, { deriva: 0.008, ruido: 0.4 }), FS, { anclas: [6, 18, 33] });
    for (const t of [6, 18, 33]) {
      const leido = v[Math.floor(t / 4)];
      assert.ok(Math.abs(leido - global) <= global * 0.04 + 1,
        `${bpm} BPM: en el punto de ${t} s leyó ${leido} y el global es ${global.toFixed(1)}`);
      assert.ok(Math.abs(leido - bpm) <= 1, `${bpm} BPM: en el punto de ${t} s leyó ${leido}`);
    }
  }
});