// Genera un MP3 de prueba con lamejs. Sirve para lo mismo que serviría una
// pista real: comprobar que el audio se carga, que se detecta su duración y que
// el viaje de un .cadence funciona de punta a punta sin internet.
//
//   uso: node tools/dev/make-test-mp3.mjs [segundos] [salida.mp3]
//
// lamejs solo se puede cargar así: su entrada ESM está rota y hay que meterla en
// un contexto vm con `window` debajo.
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const segundos = Number(process.argv[2]) || 20;
const salida = process.argv[3] || join(root, 'tests', 'fixtures', 'tono.mp3');

const rutaLame = require.resolve('lamejs/lame.min.js');
const contexto = { window: {}, Uint8Array, Int16Array, Float32Array, Math, Date };
contexto.window = contexto;
vm.createContext(contexto);
vm.runInContext(readFileSync(rutaLame, 'utf8'), contexto, { filename: 'lame.min.js' });
const lame = contexto.lamejs || contexto.window.lamejs;
if (!lame) throw new Error('lamejs no se ha podido cargar: ' + rutaLame);

const FUERZA = 44100;
const CANALES = 1;
const BITRATE = 128;
const mp3 = new lame.Mp3Encoder(CANALES, FUERZA, BITRATE);
const trozo = 1152;
const trozos = [];
const total = FUERZA * segundos;

// Un tono que sube y baja despacio: al oírlo se sabe de un vistazo si el audio
// va bien, sin mirar nada.
for (let i = 0; i < total; i += trozo) {
  const buf = new Int16Array(trozo);
  const t = i / FUERZA;
  for (let k = 0; k < trozo; k++) {
    const s = i + k;
    const f = 220 + 160 * Math.sin((2 * Math.PI * s) / (FUERZA * 4));
    buf[k] = Math.round(Math.sin((2 * Math.PI * f * s) / FUERZA) * 12000);
  }
  const out = mp3.encodeBuffer(buf);
  if (out.length) trozos.push(Buffer.from(out));
  if ((i / (FUERZA * trozo)) % 20 === 0) {
    process.stdout.write(`\r  codificando ${Math.round((i / total) * 100)} %`);
  }
}
const fin = mp3.flush();
if (fin.length) trozos.push(Buffer.from(fin));

const mp3Completo = Buffer.concat(trozos);
mkdirSync(dirname(salida), { recursive: true });
writeFileSync(salida, mp3Completo);
console.log(`\n${salida}: ${segundos}s, ${(mp3Completo.length / 1024).toFixed(0)} KB, ${BITRATE} kbps`);
