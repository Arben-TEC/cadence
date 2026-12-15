// tests/mp4.test.mjs — el MP4 que genera el render rápido (sin navegador ni códecs).
//
// Se comprueba sobre el fichero real que devuelve spoolMux():
//   1. cada muestra de vídeo apunta a datos AVCC válidos (cadena de NAL coherente),
//   2. los trozos de stco cubren todos los fotogramas (un offset por segundo),
//   3. el audio intercalado no pisa ningún fotograma de vídeo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spoolMux, muxMp4, isMp3File } from '../src/mp4.js';

/** MP3 mínimo y válido: tramas MPEG-1 Layer III de 128 kbps a 44100 Hz. */
function fakeMp3(fileBytes, frames = 300, sr = 44100) {
  const len = Math.floor((144 * 128000) / sr); // tamaño de trama sin padding
  const data = new Uint8Array(len);
  for (let i = 0; i < len; i++) data[i] = 0;
  const put = (o, arr) => { const u = new Uint8Array(arr); data.set(u, o); };
  put(0, [0xff, 0xfb, 0x90, 0x64]); // sync + MPEG1 Layer3 128k 44.1k + CRC
  const out = new Uint8Array(len * frames);
  for (let f = 0; f < frames; f++) out.set(data, f * len);
  const mp3 = { frames: [], sr, ch: 2, ver: 3, spf: 1152 };
  for (let f = 0; f < frames; f++) mp3.frames.push([f * len, len]);
  return { file: new File([out], 'x.mp3'), mp3 };
}

/** Un fotograma AVCC: [NAL de 4 bytes + payload]; el payload es único y recognizable. */
function frame(id, size) {
  const nal = size - 4;
  const d = new Uint8Array(size);
  new DataView(d.buffer).setUint32(0, nal);
  d.fill(id & 0xff, 4);
  return d;
}

/**
 * Spool de mentira con la misma semántica que el real (openSpool): buffer de
 * escritura pendiente, patch con posición que además devuelve el cursor al final
 * (como hace Chrome tras un write posicional) y lectura del fichero al cerrar.
 */
function memSpool() {
  let data = new Uint8Array(1 << 16);
  let pos = 0, cursor = 0;
  const log = [];
  const put = (at, bytes) => {
    const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (at + u.length > data.length) { const g = new Uint8Array(Math.max(data.length * 2, at + u.length)); g.set(data); data = g; }
    data.set(u, at);
  };
  return {
    cancelled: false, saved: false, name: 'mem.bin',
    get pos() { return pos; },
    async write(b) {
      const u = b instanceof Uint8Array ? b : new Uint8Array(await b.arrayBuffer());
      log.push('w' + u.length);
      put(cursor, u);
      cursor += u.length;
      pos = cursor;
    },
    // tras un write posicional Chrome deja el cursor allí: el spool real hace seek(pos)
    async patch(at, b) {
      const u = b instanceof Uint8Array ? b : new Uint8Array(await b.arrayBuffer());
      log.push('p' + at);
      put(at, u);
      cursor = pos;
    },
    async file() { return { get size() { return pos; }, bytes: () => data.subarray(0, pos) }; },
    async abort() { log.push('abort'); },
    async cleanup() { log.push('cleanup'); },
    _log: () => log,
  };
}

/** Recorre las cajas de primer nivel y devuelve [tipo, inicio, tamaño] de cada una. */
function boxes(b, from, to, acc = []) {
  while (from + 8 <= to) {
    const size = new DataView(b.buffer, b.byteOffset).getUint32(from);
    const type = String.fromCharCode(b[from + 4], b[from + 5], b[from + 6], b[from + 7]);
    const boxSize = size === 0 ? to - from : size;
    if (boxSize < 8) break;
    acc.push([type, from, boxSize]);
    if (['moov', 'trak', 'mdia', 'minf', 'stbl'].includes(type)) boxes(b, from + 8, from + boxSize, acc);
    from += boxSize;
  }
  return acc;
}
const dv = (b) => new DataView(b.buffer, b.byteOffset);
const find = (all, t) => all.find((x) => x[0] === t);

/**
 * Devuelve las tablas de la pista indicada ('video' o 'audio'): el MP4 tiene un
 * stsz y un stco por pista y hay que elegir la buena.
 */
function trackTables(b, kind) {
  const all = boxes(b, 0, b.length);
  const track = all.find((x) => x[0] === 'trak' && hasCodec(b, all, x, kind));
  assert.ok(track, `no se encuentra la pista ${kind}`);
  const inner = all.filter((x) => x[1] > track[1] && x[1] + x[2] <= track[1] + track[2]);
  const get = (t) => {
    const box = inner.find((x) => x[0] === t);
    assert.ok(box, `falta ${t} en la pista ${kind}`);
    return box[1] + 8; // inicio del contenido (tras la cabecera de la caja)
  };
  return { all, stsz: get('stsz'), stco: get('stco'), stsc: get('stsc') };
}
/** ¿La pista lleva el códec indicado? (stsd es una lista de entradas) */
function hasCodec(b, all, trak, kind) {
  const stsd = all.find((x) => x[0] === 'stsd' && x[1] > trak[1] && x[1] + x[2] <= trak[1] + trak[2]);
  if (!stsd) return false;
  // contenido = version+flags(4) + entry_count(4); luego la entrada, cuyo tipo
  // va tras sus 4 bytes de tamaño
  const e = stsd[1] + 8 + 8 + 4;
  const et = String.fromCharCode(b[e], b[e + 1], b[e + 2], b[e + 3]);
  return kind === 'video' ? ['avc1', 'vp09'].includes(et) : et === 'mp4a';
}

test('spoolMux produce un MP4 cuyas muestras de vídeo son NAL válidos', async () => {
  const fps = 30, N = 90, size = 64;
  const { file, mp3 } = fakeMp3(new Uint8Array(0), 300);
  const sp = memSpool();
  const mux = spoolMux({ spool: sp, fps, W: 320, H: 180, mp3, file });
  for (let i = 0; i < N; i++) mux.push(frame(i, size), i % (fps * 2) === 0);
  const out = await mux.finish({ codec: 'avc1.42001f', desc: new Uint8Array([1, 0x42, 0xe0, 1, 0, 0x1e, 0xff]) });
  assert.ok(out.size > 0, 'el MP4 no puede estar vacío');

  const b = await sp.file().then((f) => f.bytes());
  const T = trackTables(b, 'video');

  // stsz: version+flags(4), sample_size(4), sample_count(4), luego un tamaño por muestra
  const nSamples = dv(b).getUint32(T.stsz + 8);
  const nChunks = dv(b).getUint32(T.stco + 4);
  assert.equal(nSamples, N, 'stsz debe listar todos los fotogramas');
  assert.equal(nChunks, Math.ceil(N / fps), 'stco debe traer un offset por segundo');

  // cada muestra debe ser una cadena de NAL que consuma exactamente su tamaño.
  // Ojo: los chunks están separados por el audio intercalado, así que el inicio
  // de cada uno se lee de stco (no se puede ir sumando en línea recta).
  const sizes = [];
  for (let i = 0; i < nSamples; i++) sizes.push(dv(b).getUint32(T.stsz + 12 + i * 4));
  // stsc: version+flags(4), entry_count(4), luego first_chunk/samples_per_chunk/desc
  const spc = dv(b).getUint32(T.stsc + 12);
  for (let c = 0; c < nChunks; c++) {
    let off = dv(b).getUint32(T.stco + 8 + c * 4);
    const inChunk = Math.min(spc, nSamples - c * spc);
    for (let k = 0; k < inChunk; k++) {
      const sz = sizes[c * spc + k];
      let p = off;
      const end = off + sz;
      while (p < end) {
        const nal = dv(b).getUint32(p);
        assert.ok(nal > 0 && p + 4 + nal <= end, `NAL inválida en la muestra ${c * spc + k} (tamaño ${nal})`);
        p += 4 + nal;
      }
      assert.equal(p, end, 'la cadena de NAL debe llenar la muestra exacta');
      off = end;
    }
  }
});

test('spoolMux no pisa los fotogramas con el audio intercalado', async () => {
  const fps = 30, N = 60, size = 32;
  const { file, mp3 } = fakeMp3(new Uint8Array(0), 200);
  const sp = memSpool();
  const mux = spoolMux({ spool: sp, fps, W: 320, H: 180, mp3, file });
  const idens = [];
  for (let i = 0; i < N; i++) { mux.push(frame(i, size), i % (fps * 2) === 0); idens.push(i); }
  await mux.finish({ codec: 'avc1.42001f', desc: new Uint8Array([1, 0x42, 0xe0, 1, 0, 0x1e, 0xff]) });

  const b = await sp.file().then((f) => f.bytes());
  const T = trackTables(b, 'video');
  const nSamples = dv(b).getUint32(T.stsz + 8);
  assert.equal(nSamples, N, 'stsz debe listar todos los fotogramas');
  const sizes = [];
  for (let i = 0; i < nSamples; i++) sizes.push(dv(b).getUint32(T.stsz + 12 + i * 4));

  // tras el NAL, cada muestra lleva el identificador del fotograma que pusimos.
  // De nuevo se usa stco para saltar de chunk en chunk (hay audio en medio).
  const nChunks = dv(b).getUint32(T.stco + 4);
  const spc = dv(b).getUint32(T.stsc + 12);
  for (let c = 0; c < nChunks; c++) {
    let off = dv(b).getUint32(T.stco + 8 + c * 4);
    const inChunk = Math.min(spc, nSamples - c * spc);
    for (let k = 0; k < inChunk; k++) {
      const i = c * spc + k;
      assert.equal(b[off + 4], i & 0xff, `el fotograma ${i} está corrupto: el audio se ha escrito encima`);
      off += sizes[i];
    }
  }
});

test('el índice se escribe al final del mdat, no al principio', async () => {
  const { file, mp3 } = fakeMp3(new Uint8Array(0), 120);
  const sp = memSpool();
  const mux = spoolMux({ spool: sp, fps: 30, W: 320, H: 180, mp3, file });
  for (let i = 0; i < 30; i++) mux.push(frame(i, 48), i % 60 === 0);
  await mux.finish({ codec: 'avc1.42001f', desc: new Uint8Array([1, 0x42, 0xe0, 1, 0, 0x1e, 0xff]) });
  const b = await sp.file().then((f) => f.bytes());
  const all = boxes(b, 0, b.length);
  const moov = find(all, 'moov');
  assert.ok(moov, 'falta el moov');
  assert.ok(moov[1] > 0 && moov[1] + moov[2] <= b.length, 'el moov está fuera del fichero');
  // el mdat debe empezar justo tras el ftyp, y su primer chunk 8 bytes después
  const ftyp = find(all, 'ftyp'), mdat = find(all, 'mdat');
  assert.equal(mdat[1], ftyp[1] + ftyp[2], 'el mdat debe empezar justo tras el ftyp');
  assert.equal(dv(b).getUint32(trackTables(b, 'video').stco + 8), mdat[1] + 8, 'el primer chunk debe ir tras la cabecera del mdat');
  assert.ok(mdat[1] < moov[1], 'el moov debe ir después del mdat');
});

test('spoolMux y muxMp4 generan el mismo índice (byte a byte)', async () => {
  const fps = 30, N = 75, size = 40;
  const { file, mp3 } = fakeMp3(new Uint8Array(0), 250);
  const chunks = [];
  for (let i = 0; i < N; i++) chunks.push({ d: frame(i, size), key: i % (fps * 2) === 0 });

  const sp = memSpool();
  const mux = spoolMux({ spool: sp, fps, W: 320, H: 180, mp3, file });
  for (const c of chunks) mux.push(c.d, c.key);
  const spBlob = await mux.finish({ codec: 'avc1.42001f', desc: new Uint8Array([1, 0x42, 0xe0, 1, 0, 0x1e, 0xff]) });

  const memBlob = muxMp4({ chunks, fps, W: 320, H: 180, codec: 'avc1.42001f', desc: new Uint8Array([1, 0x42, 0xe0, 1, 0, 0x1e, 0xff]), mp3, file });

  const spB = await spBlob.bytes();
  const memB = new Uint8Array(await memBlob.arrayBuffer());
  const moovOf = (b) => { const m = find(boxes(b, 0, b.length), 'moov'); return b.subarray(m[1], m[1] + m[2]); };
  assert.deepEqual([...moovOf(spB)], [...moovOf(memB)], 'los dos caminos deben producir el mismo índice');
});

/**
 * MP3 con huecos: un ID3 al principio y basura entre dos tramas. Sirve para
 * comprobar que el audio se copia trama a trama sin arrastrar los huecos y sin
 * quedarse corto, que es el fallo que se notificaba en clases largas.
 */
function gappedMp3(frames = 200, gapAt = 77) {
  const len = 417; // MPEG1 Layer3 128 kbps 44.1 kHz
  const head = new Uint8Array(66); // ID3 delante: los frames no empiezan en 0
  const gap = new Uint8Array(29); // basura entre tramas
  const total = head.length + gap.length + frames * len;
  const out = new Uint8Array(total);
  out.set(head, 0);
  const table = [];
  let p = head.length;
  for (let f = 0; f < frames; f++) {
    if (f === gapAt) { out.fill(0x5a, p, p + gap.length); p += gap.length; }
    const tr = out.subarray(p, p + len);
    tr.set([0xff, 0xfb, 0x90, 0x64], 0);
    tr.fill((f + 1) & 0xff, 4); // marca reconocible por trama
    table.push([p, len]);
    p += len;
  }
  const mp3 = { frames: table, sr: 44100, ch: 2, ver: 3, spf: 1152 };
  return { file: new File([out], 'huecos.mp3'), mp3, src: out, headLen: head.length, gapLen: gap.length, len };
}

test('el audio se copia completo y sin bytes de más, aunque el MP3 tenga huecos', async () => {
  const fps = 30;
  const { file, mp3, src } = gappedMp3(400, 77);
  const sp = memSpool();
  const mux = spoolMux({ spool: sp, fps, W: 320, H: 180, mp3, file });
  // 8 s de vídeo: obliga a sellar audio en varios segundos
  for (let i = 0; i < fps * 8; i++) mux.push(frame(i, 40), i % 60 === 0);
  await mux.finish({ codec: 'avc1.42001f', desc: new Uint8Array([1, 0x42, 0xe0, 1, 0, 0x1e, 0xff]) });

  const b = await sp.file().then((f) => f.bytes());
  const T = trackTables(b, 'audio');
  const nSamples = dv(b).getUint32(T.stsz + 8);
  assert.equal(nSamples, mp3.frames.length, 'la pista de audio debe contener todas las tramas');

  const sizes = [];
  for (let i = 0; i < nSamples; i++) sizes.push(dv(b).getUint32(T.stsz + 12 + i * 4));
  assert.deepEqual(sizes, mp3.frames.map((f) => f[1]), 'cada muestra debe medir lo que su trama original');

  // recorrer chunk a chunk (el audio está separado por los trozos de vídeo)
  const runs = [];
  for (let r = 0, n = dv(b).getUint32(T.stsc + 4); r < n; r++) {
    const o = T.stsc + 8 + r * 12;
    runs.push([dv(b).getUint32(o), dv(b).getUint32(o + 4)]);
  }
  const perChunk = (c) => { let v = runs[0][1]; for (const [f0, n] of runs) if (c + 1 >= f0) v = n; return v; };

  let idx = 0;
  for (let c = 0; c < dv(b).getUint32(T.stco + 4) && idx < nSamples; c++) {
    let off = dv(b).getUint32(T.stco + 8 + c * 4);
    for (let k = 0, n = Math.min(perChunk(c), nSamples - idx); k < n; k++, idx++) {
      const [fo, fl] = mp3.frames[idx];
      for (let j = 0; j < fl; j++) {
        assert.equal(b[off + j], src[fo + j], `la trama ${idx} no coincide con el MP3 original`);
      }
      off += fl;
    }
  }
  // el total debe ser exactamente la suma de las tramas: ni el ID3 ni la basura
  assert.equal(sizes.reduce((a, c) => a + c, 0), mp3.frames.reduce((a, f) => a + f[1], 0), 'no debe copiarse ningún byte extra');
});

test('muxMp4 (en memoria) copia el audio igual que spoolMux aunque el MP3 tenga huecos', async () => {
  const fps = 30;
  const desc = new Uint8Array([1, 0x42, 0xe0, 1, 0, 0x1e, 0xff]);
  const { file, mp3 } = gappedMp3(400, 77);
  const chunks = [];
  for (let i = 0; i < fps * 8; i++) chunks.push({ d: frame(i, 40), key: i % 60 === 0 });

  const sp = memSpool();
  const mux = spoolMux({ spool: sp, fps, W: 320, H: 180, mp3, file });
  for (const c of chunks) mux.push(c.d, c.key);
  const spB = await (await mux.finish({ codec: 'avc1.42001f', desc })).bytes();
  const memB = new Uint8Array(await muxMp4({ chunks, fps, W: 320, H: 180, codec: 'avc1.42001f', desc, mp3, file }).arrayBuffer());

  assert.equal(memB.length, spB.length, 'los dos caminos deben dar un MP4 del mismo tamaño');
  assert.deepEqual([...memB], [...spB], 'los dos caminos deben dar el mismo MP4 byte a byte');
});

test('isMp3File acepta MP3 (con y sin ID3) y rechaza el resto de formatos', async () => {
  const { file: mp3 } = fakeMp3(null, 60);
  assert.equal(await isMp3File(mp3), true, 'MP3 sin etiqueta');

  const conId3 = new Uint8Array(10 + mp3.size);
  conId3.set([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 10]); // "ID3", tamaño 0
  conId3.set(new Uint8Array(await mp3.arrayBuffer()), 10);
  assert.equal(await isMp3File(new File([conId3], 'x.mp3')), true, 'MP3 con etiqueta ID3');

  // Formatos que el reproductor acepta (accept="audio/mpeg,audio/*,.mp3,.m4a,...")
  // pero que el render rápido NO puede incrustar: con estos hay que avisar antes
  // de exportar, o el rápido se rinde en silencio y acaba grabándose en vivo.
  const otros = {
    'x.m4a': [0, 0, 0, 0x1c, 0x66, 0x74, 0x79, 0x70],
    'x.ogg': [0x4f, 0x67, 0x67, 0x53, 0, 2, 0, 0],
    'x.flac': [0x66, 0x4c, 0x61, 0x43, 0, 0, 0, 0x22],
    'x.wav': [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0],
    'x.opus': [0x4f, 0x67, 0x67, 0x53, 0, 2, 0, 0],
    'x.aac': [0xff, 0xf1, 0x50, 0x80, 0, 0, 0, 0],
  };
  for (const [name, bytes] of Object.entries(otros)) {
    assert.equal(await isMp3File(new File([bytes], name)), false, name + ' no debe pasar por MP3');
  }
});
