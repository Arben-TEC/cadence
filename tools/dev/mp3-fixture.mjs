/**
 * Fixture de audio para el smoke test: genera un MP3 real, sin ffmpeg.
 *
 * El smoke necesita un MP3 de 3 minutos que el navegador acepte y que la app
 * reconozca por contenido, y además que suene de verdad: si el grafo de Web Audio
 * no da muestras, la exportación de vídeo aborta con "el audio no suena" y el
 * smoke no llegaría a grabarla. Por eso el fichero se codifica con LAME (lamejs)
 *   npm i --no-save puppeteer lamejs
 * Un MP3 formado solo por tramas con cabecera válida y payload ruido no vale:
 * el decodificador se atasca y la página se queda colgada.
 *
 * El tono es de 128 BPM con golpe en cada pulso, así que el detector de BPM de la
 * app (que necesita audio, no bits) tiene con qué trabajar.
 *
 *   uso: import { testMp3 } from './mp3-fixture.mjs';
 *        testMp3(180) -> Buffer
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
export const BPM = 128;

/**
 * lamejs 1.2.1 publica un bundle UMD (lame.min.js) cuyo entry ESM está roto
 * (lanza ReferenceError: MPEGMode is not defined). Se carga el bundle dentro de
 * un contexto vm con los objetos que espera y se le pide Mp3Encoder.
 */
function loadLame() {
  const bundle = require.resolve('lamejs/lame.min.js');
  const sandbox = {
    console, Math, Date, JSON, Symbol, Map, Set, Promise, RegExp, Function, Object,
    Array, String, Number, Boolean, Error, TypeError, RangeError,
    Int8Array, Int16Array, Int32Array, Uint8Array, Uint8ClampedArray, Uint16Array, Uint32Array,
    Float32Array, Float64Array, ArrayBuffer, DataView, BigInt,
    isNaN, isFinite, parseInt, parseFloat, Infinity, NaN, undefined,
  };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(readFileSync(bundle, 'utf8'), sandbox, { filename: bundle });
  if (!sandbox.lamejs?.Mp3Encoder) throw new Error('lamejs no expone Mp3Encoder');
  return sandbox.lamejs;
}

/**
 * MP3 de `seconds` segundos a `BPM` pulsos por minuto.
 * @param {number} seconds
 * @param {{rate?:number, bitrate?:number, channels?:number, freq?:number}} [opts]
 * @returns {Buffer}
 */
export function testMp3(seconds, opts = {}) {
  const { rate = 44100, bitrate = 128, channels = 2, freq = 220 } = opts;
  const lame = loadLame();
  const enc = new lame.Mp3Encoder(channels, rate, bitrate);

  const period = 60 / BPM;
  const block = 1152 * 40; // fotogramas por llamada al codificador
  const left = new Int16Array(block);
  const right = new Int16Array(block);
  const parts = [];
  const total = Math.round(seconds * rate);

  for (let pos = 0; pos < total; pos += block) {
    const n = Math.min(block, total - pos);
    for (let i = 0; i < n; i++) {
      const s = pos + i;
      // golpe corto en cada pulso y un tono de fondo: da señal y un tempo claro
      const phase = (s / rate) % period;
      const env = phase < 0.06 ? 1 : 0.25;
      const v = Math.round(Math.sin((2 * Math.PI * freq * s) / rate) * 14000 * env);
      left[i] = v;
      right[i] = v;
    }
    const chunk = enc.encodeBuffer(left.subarray(0, n), right.subarray(0, n));
    if (chunk.length) parts.push(Buffer.from(chunk));
  }
  const tail = enc.flush();
  if (tail.length) parts.push(Buffer.from(tail));

  const out = Buffer.concat(parts);
  if (out.length < 1024) throw new Error('el MP3 generado sale vacío');
  return out;
}

/**
 * WAV PCM 16 bits estéreo con un tono. La app debe rechazarlo por no ser MP3:
 * el vídeo exportado solo incrusta MP3 tal cual, así que un WAV colado acabaría
 * en un MP4 larguísimo sin sonido.
 * @param {number} seconds
 * @returns {Buffer}
 */
export function testWav(seconds, opts = {}) {
  const { rate = 44100, channels = 2, freq = 440 } = opts;
  const frames = Math.round(seconds * rate);
  const bytes = frames * channels * 2;
  const data = Buffer.alloc(bytes);
  for (let n = 0; n < frames; n++) {
    const v = Math.round(Math.sin((2 * Math.PI * freq * n) / rate) * 12000);
    for (let c = 0; c < channels; c++) data.writeInt16LE(v, n * channels * 2 + c * 2);
  }
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + bytes, 4);
  h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); // PCM
  h.writeUInt16LE(channels, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * channels * 2, 28);
  h.writeUInt16LE(channels * 2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(bytes, 40);
  return Buffer.concat([h, data]);
}