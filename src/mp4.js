// mp4.js — montador de MP4 propio para el render rápido: WebCodecs entrega H.264/VP9
// en AVCC/VP9 y aquí se empaqueta junto al MP3 original (sin recodificar el audio).
//
// Hay dos caminos con el mismo resultado byte a byte en las tablas:
//   - muxMp4(): todo en memoria (clases cortas).
//   - spoolMux(): escribe ftyp/mdat en un fichero según llegan los fotogramas e
//     intercalando el MP3 por segundos, y solo monta el índice (moov) al final.
//     Así una clase de 45 min no necesita ~2 GB de RAM.

/* ---- render rápido: WebCodecs + MP4 propio (H.264/VP9 + MP3 sin recodificar) ---- */
const MP3_B1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const MP3_B2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
const MP3_SR = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };

/**
 * Valida la cabecera de una trama MPEG en `p`. Devuelve null si ahí no empieza una
 * trama de Layer III válida, o sus datos si la hay. Lo comparten el lector de MP3 y
 * el detector de formato, para que los dos acepten exactamente los mismos ficheros.
 * @returns {{len:number, sr:number, ch:number, ver:number}|null}
 */
function mp3FrameAt(u, p) {
  if (p + 4 > u.length) return null;
  if (u[p] !== 0xff || (u[p + 1] & 0xe0) !== 0xe0) return null;
  const v = (u[p + 1] >> 3) & 3, l = (u[p + 1] >> 1) & 3, bi = u[p + 2] >> 4, si = (u[p + 2] >> 2) & 3;
  const pad = (u[p + 2] >> 1) & 1, cm = u[p + 3] >> 6;
  if (v === 1 || l !== 1 || bi === 0 || bi === 15 || si === 3) return null;
  const br = (v === 3 ? MP3_B1[bi] : MP3_B2[bi]) * 1000, s = MP3_SR[v][si];
  return { len: Math.floor((v === 3 ? (144 * br) / s : (72 * br) / s)) + pad, sr: s, ch: cm === 3 ? 1 : 2, ver: v };
}

function parseMp3(buf) {
  const u = new Uint8Array(buf); let p = 0;
  if (u[0] === 0x49 && u[1] === 0x44 && u[2] === 0x33) p = 10 + (((u[6] & 127) << 21) | ((u[7] & 127) << 14) | ((u[8] & 127) << 7) | (u[9] & 127));
  const frames = []; let sr = 0, ch = 0, ver = 0;
  const sync = (i) => u[i] === 0xff && (u[i + 1] & 0xe0) === 0xe0;
  while (p + 4 <= u.length) {
    if (!sync(p)) { p++; continue; }
    const f = mp3FrameAt(u, p);
    if (!f) { p++; continue; }
    const len = f.len;
    if (p + len > u.length) break;
    if (p + len + 2 <= u.length && !sync(p + len) && p + len + 200 < u.length) { p++; continue; }
    if (!sr) { sr = f.sr; ch = f.ch; ver = f.ver; } else if (f.sr !== sr) { p++; continue; }
    frames.push([p, len]); p += len;
  }
  return frames.length < 10 ? null : { frames, sr, ch, ver, spf: ver === 3 ? 1152 : 576 };
}

/**
 * ¿Es realmente un MP3? Decide por el contenido, no por la extensión: al arrastrar
 * o pegar un fichero se salta el `accept` del input, y un .wav renombrado a .mp3
 * colaría. Delega en parseMp3 —la misma función que usa el exportador— para que no
 * pueda pasar un fichero que luego el vídeo no sepa incrustar.
 * @param {File|Blob} file
 * @returns {Promise<boolean>}
 */
async function isMp3File(file) {
  try {
    // 4 MB bastan de sobra para saltar una etiqueta ID3v2 y tener más de 10 tramas.
    return parseMp3(await file.slice(0, 1 << 22).arrayBuffer()) !== null;
  } catch {
    /* si no se puede leer, loadFile lo acaba rechazando con su mensaje */
    return false;
  }
}
const cat = (...a) => { const l = a.map((x) => (x instanceof Uint8Array ? x : Uint8Array.from(x))); const o = new Uint8Array(l.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of l) { o.set(x, p); p += x.length; } return o; };
const b32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255], b16 = (n) => [(n >> 8) & 255, n & 255], tg = (s) => [...s].map((c) => c.charCodeAt(0));
const bx = (t, ...p) => { const b = cat(...p); return cat(b32(b.length + 8), tg(t), b); };
const fbx = (t, v, f, ...p) => bx(t, [v, (f >> 16) & 255, (f >> 8) & 255, f & 255], ...p);
const u32a = (l) => { const o = new Uint8Array(l.length * 4), d = new DataView(o.buffer); l.forEach((x, i) => d.setUint32(i * 4, x)); return o; };
const MAT = [0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x40, 0, 0, 0];
function track(id, video, ts, mdur, movDur, stsd, tables, W, H) {
  const tkhd = fbx('tkhd', 0, 3, b32(0), b32(0), b32(id), b32(0), b32(movDur), new Uint8Array(8), b16(0), b16(0), b16(video ? 0 : 0x100), b16(0), MAT, b32(video ? W << 16 : 0), b32(video ? H << 16 : 0));
  const mdhd = fbx('mdhd', 0, 0, b32(0), b32(0), b32(ts), b32(mdur), b16(0x55c4), b16(0));
  const hdlr = fbx('hdlr', 0, 0, b32(0), tg(video ? 'vide' : 'soun'), new Uint8Array(12), tg(video ? 'Video\0' : 'Audio\0'));
  const mh = video ? fbx('vmhd', 0, 1, new Uint8Array(8)) : fbx('smhd', 0, 0, new Uint8Array(4));
  const dinf = bx('dinf', fbx('dref', 0, 0, b32(1), fbx('url ', 0, 1)));
  return bx('trak', tkhd, bx('mdia', mdhd, hdlr, bx('minf', mh, dinf, bx('stbl', fbx('stsd', 0, 0, b32(1), stsd), ...tables))));
}
function tables(sizes, cc, offs, delta, keys) {
  const runs = []; cc.forEach((c, i) => { if (!runs.length || runs[runs.length - 1][1] !== c) runs.push([i + 1, c]); });
  const t = [fbx('stts', 0, 0, b32(1), b32(sizes.length), b32(delta)), fbx('stsc', 0, 0, b32(runs.length), ...runs.map((r) => cat(b32(r[0]), b32(r[1]), b32(1)))),
    fbx('stsz', 0, 0, b32(0), b32(sizes.length), u32a(sizes)), fbx('stco', 0, 0, b32(offs.length), u32a(offs))];
  if (keys) t.push(fbx('stss', 0, 0, b32(keys.length), u32a(keys)));
  return t;
}
const ftypBox = () => bx('ftyp', tg('isom'), b32(512), tg('isom'), tg('iso2'), tg('avc1'), tg('mp41'));
/** Reparte los fotogramas en trozos de 1 s (así se intercalan los del MP3). */
function secondCounts(N, fps) {
  const secs = Math.ceil(N / fps), vCC = [];
  for (let s = 0; s < secs; s++) vCC.push(Math.min(N, (s + 1) * fps) - s * fps);
  return { secs, vCC };
}
/** moov (índice) del MP4: mismo resultado con escritura en memoria o en disco. */
function buildMoov({ N, secs, vCC, vOff, vSizes, keys, aCC, aOff, aSizes, fps, W, H, codec, desc, mp3, adur }) {
  const vh = [...new Uint8Array(6), ...b16(1), ...new Uint8Array(16), ...b16(W), ...b16(H), ...b32(0x480000), ...b32(0x480000), ...b32(0), ...b16(1), ...new Uint8Array(32), ...b16(0x18), ...b16(0xffff)];
  let vEntry;
  if (codec.startsWith('avc1')) vEntry = bx('avc1', vh, bx('avcC', desc));
  else { const q = codec.split('.'); vEntry = bx('vp09', vh, fbx('vpcC', 1, 0, [+q[1], +q[2], (+q[3] << 4) | 2, 1, 1, 1], b16(0))); }
  const vTrak = track(1, true, fps * 1000, N * 1000, Math.round((N / fps) * 1000), vEntry, tables(vSizes, vCC, vOff, 1000, keys), W, H);
  let aTrak = new Uint8Array(0);
  if (mp3) {
    const ot = mp3.ver === 3 ? 0x6b : 0x69;
    const esds = fbx('esds', 0, 0, [3, 21, 0, 2, 0, 4, 13, ot, 0x15], new Uint8Array(11), [6, 1, 2]);
    const ae = bx('mp4a', new Uint8Array(6), b16(1), new Uint8Array(8), b16(mp3.ch), b16(16), b16(0), b16(0), b32(mp3.sr << 16), esds);
    aTrak = track(2, false, mp3.sr, mp3.frames.length * mp3.spf, Math.round(adur * 1000), ae, tables(aSizes, aCC, aOff, mp3.spf, null));
  }
  const movMs = Math.round(Math.max(N / fps, adur) * 1000);
  const mvhd = fbx('mvhd', 0, 0, b32(0), b32(0), b32(1000), b32(movMs), b32(0x10000), b16(0x100), new Uint8Array(10), MAT, new Uint8Array(24), b32(mp3 ? 3 : 2));
  return bx('moov', mvhd, vTrak, aTrak);
}

/**
 * Escritor incremental del MP4: el mdat se va vaciando a disco mientras se
 * codifica, así una clase de 45 min a 1080p/60 ya no necesita ~2 GB de RAM
 * (justo lo que hacía caer el render rápido en el modo en vivo, que grababa mudo).
 * Se usa OPFS cuando la página se sirve por http (sin diálogos) y, en file://
 * (donde OPFS está bloqueado), el selector de archivo del navegador.
 * @returns {Promise<null|{cancelled:true}|object>} null si no hay escritura en disco

/**
 * Muxer incremental sobre el spool: va escribiendo ftyp/mdat según llegan los
 * fotogramas (intercalando el MP3 por segundos) y solo monta el índice al final.
 */
function spoolMux({ spool, fps, W, H, mp3, file }) {
  const ftyp = ftypBox();
  const vOff = [], vSizes = [], keys = [], aOff = [], aCC = [];
  let pos = ftyp.length + 8, ai = 0, sealed = 0, curSec = -1;
  const fa = mp3 ? mp3.sr / mp3.spf : 0;
  let queue = Promise.resolve();
  const write = (bytes) => { queue = queue.then(() => spool.write(bytes)); return queue; };
  const flushAudio = (s, isLast) => {
    if (!mp3) return;
    const a1 = isLast ? mp3.frames.length : Math.min(mp3.frames.length, Math.ceil((s + 1) * fa));
    if (a1 <= ai) return;
    aOff.push(pos); aCC.push(a1 - ai);
    for (let k = ai; k < a1;) {
      let e = k;
      while (e + 1 < a1 && mp3.frames[e][0] + mp3.frames[e][1] === mp3.frames[e + 1][0]) e++;
      const st = mp3.frames[k][0], en = mp3.frames[e][0] + mp3.frames[e][1];
      pos += en - st;
      write(file.slice(st, en));
      k = e + 1;
    }
    ai = a1;
  };
  write(ftyp);
  write(new Uint8Array(8)); // cabecera mdat: se parchea al cerrar
  return {
    push(d, key) {
      const i = vSizes.length;
      const sec = Math.floor(i / fps);
      // el audio de los segundos ya cerrados va justo antes que el vídeo del
      // segundo nuevo (el mismo orden que muxMp4); por eso se sella antes de
      // anotar el offset del chunk
      for (let s = sealed; s < sec; s++) flushAudio(s, false);
      sealed = sec;
      // stco lleva un offset por trozo de 1 s (no por fotograma): el chunk
      // empieza aquí y contiene los fps fotogramas del segundo
      if (sec !== curSec) { vOff.push(pos); curSec = sec; }
      vSizes.push(d.length);
      if (key) keys.push(i + 1);
      pos += d.length;
      write(d);
    },
    async finish({ codec, desc }) {
      const N = vSizes.length, { secs, vCC } = secondCounts(N, fps);
      if (mp3) flushAudio(secs - 1, true);
      if (pos > 4e9) throw new Error('El vídeo supera 4 GB: baja la resolución');
      await queue;
      await spool.patch(ftyp.length, cat(b32(pos - ftyp.length), tg('mdat')));
      const moov = buildMoov({ N, secs, vCC, vOff, vSizes, keys, aCC, aOff, aSizes: mp3 ? mp3.frames.map((f) => f[1]) : null, fps, W, H, codec, desc, mp3, adur: mp3 ? (mp3.frames.length * mp3.spf) / mp3.sr : 0 });
      await spool.write(moov);
      const f = await spool.file();
      if (f.size !== pos + moov.length) throw new Error(`El MP4 quedó incompleto (${f.size} de ${pos + moov.length} bytes): se exportará en memoria`);
      return f;
    },
    saved: spool.saved,
    get spool() { return spool; },
    abort: () => spool.abort(),
    cleanup: () => spool.cleanup(),
  };
}
function muxMp4({ chunks, fps, W, H, codec, desc, mp3, file }) {
  const N = chunks.length, { secs, vCC } = secondCounts(N, fps);
  const ftyp = ftypBox();
  let pos = ftyp.length + 8; const parts = [], vOff = [], aOff = [], aCC = [], keys = [];
  chunks.forEach((c, i) => c.key && keys.push(i + 1));
  const fa = mp3 ? mp3.sr / mp3.spf : 0; let ai = 0;
  for (let s = 0; s < secs; s++) {
    const v0 = s * fps, v1 = Math.min(N, (s + 1) * fps); vOff.push(pos); 
    for (let i = v0; i < v1; i++) { parts.push(chunks[i].d); pos += chunks[i].d.length; }
    if (mp3) {
      const a1 = s === secs - 1 ? mp3.frames.length : Math.min(mp3.frames.length, Math.ceil((s + 1) * fa));
      if (a1 > ai) {
        aOff.push(pos); aCC.push(a1 - ai);
        // Igual que spoolMux: cada tramo contiguo acaba al final de su última trama.
        // Antes acababa en el inicio de la siguiente (arrastrando la basura entre
        // tramas) o en file.byteLength, que en un File no existe: pos quedaba NaN
        // y el MP4 salía con el mdat roto.
        for (let k = ai; k < a1;) { let e = k; while (e + 1 < a1 && mp3.frames[e][0] + mp3.frames[e][1] === mp3.frames[e + 1][0]) e++; const st = mp3.frames[k][0], en = mp3.frames[e][0] + mp3.frames[e][1]; parts.push(file instanceof ArrayBuffer ? new Uint8Array(file, st, en - st) : file.slice(st, en)); pos += en - st; k = e + 1; }
        ai = a1;
      }
    }
  }
  if (pos > 4e9) throw new Error('El vídeo supera 4 GB: baja la resolución');
  const moov = buildMoov({ N, secs, vCC, vOff, vSizes: chunks.map((c) => c.d.length), keys, aCC, aOff, aSizes: mp3 ? mp3.frames.map((f) => f[1]) : null, fps, W, H, codec, desc, mp3, adur: mp3 ? (mp3.frames.length * mp3.spf) / mp3.sr : 0 });
  return new Blob([ftyp, cat(b32(pos - ftyp.length), tg('mdat')), ...parts, moov], { type: 'video/mp4' });
}

export { parseMp3, isMp3File, spoolMux, muxMp4 };
