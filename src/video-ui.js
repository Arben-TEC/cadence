// src/video-ui.js — la exportación de vídeo (MP4/WEBM con la música).
//
// El diálogo de exportación, los dos métodos de grabar (el rápido, que
// codifica con WebCodecs, y el de tiempo real, que graba la pantalla) y el
// montaje del MP4 con el MP3 original dentro.
//
// Antes vivía dentro de main.js, que tenía ya casi tres mil líneas. Aquí
// recibe en `ctx` lo que necesita del resto de la app, en vez de fiarse de
// las variables sueltas que hay sueltas por aquel archivo.

import { fmt, clamp } from './utils.js';
import { $x } from './dom.js';
import { pickRecorderType, createRecorder, tieneAudio, drawExportFrame } from './video.js';
import { parseMp3, isMp3File, spoolMux, muxMp4 } from './mp4.js';
import { enMovil, abrirSpoolVideo, rutaVisible } from './mobile.js';
import { esZip, abrirZip, extraerEntrada } from './zip.js';
import { parseProject, download } from './export.js';
import { uiSound } from './sound.js';
import { bpmAt } from './bpm.js';
import { yieldUI, waitDequeue } from './yield-ui.js';

/**
 * Crea la exportación de vídeo.
 * @param {Object} ctx lo que necesita del resto de la app (lo pone main.js):
 *   el, state, chart, audio, pantalla, projectData, setStatus, closeIntro,
 *   loadFile, togglePlay, updateCounters, onAbrirCadence,
 *   commitHistory, scheduleSave, setShape, setSnapChoice, abrirBiblioteca.
 * @returns {Object} openVideoDialog, beginVideoExport, cancelVideo, estado
 */
export function creaVideoUi(ctx) {
  const {
    el, state, chart, audio, pantalla, projectData, setStatus, closeIntro,
    loadFile, togglePlay, updateCounters, onAbrirCadence,
    commitHistory, scheduleSave, setShape, setSnapChoice, abrirBiblioteca,
  } = ctx;

  let vid = null; // estado de la grabación de vídeo (exportMP4)
  /* exportación de vídeo (MP4/WEBM + audio)                              */
  /* ------------------------------------------------------------------ */

  function openVideoDialog() {
    if (vid) return;
    const type = pickRecorderType();
    if (!type) {
      setStatus('Este navegador no puede grabar vídeo', 5000);
      return;
    }
    const hasAudio = !!audio.el;
    el.vAudio.checked = hasAudio;
    el.vAudio.disabled = false;
    el.vAudio.parentElement.querySelector('span').textContent = hasAudio
      ? 'Incluir el audio'
      : 'Incluir el audio (sin MP3 cargado: saldrá mudo)';
    el.vAudio.title = hasAudio ? '' : 'Carga un MP3 para poder añadir la música';
    el.vFormat.classList.toggle('is-warn', type.kind !== 'h264aac' || !hasAudio);
    const codecNote =
      type.kind === 'h264aac'
        ? 'Se grabará en MP4 (H.264 + AAC): compatible con cualquier reproductor, incluido iPhone.'
        : type.kind === 'web-mp4'
          ? 'Este navegador genera un .MP4 (con códec VP9): se ve en VLC, navegadores y Windows'
            + ' moderno, pero iPhone/QuickTime puede no abrirlo. En Safari se obtiene MP4 H.264 real.'
          : 'Este navegador no soporta MP4 al grabar: se generará WEBM (compatible con YouTube, Whatsapp y VLC).';
    el.vFormat.textContent = hasAudio ? codecNote : codecNote + ' Sin audio cargado, el vídeo saldrá mudo.';
    if (hasAudio && audio.isMp3 === false) {
      el.vFormat.textContent =
        'Este audio NO es un MP3 (es un ' + (audio.fileName.split('.').pop() || '?').toUpperCase() + ').'
        + ' El render rápido solo puede incrustar el MP3 tal cual, así que no puede usarse:'
        + ' se grabaría en tiempo real, tardando lo que dura la clase.';
      el.vFormat.classList.add('is-warn');
    }
    el.videoDialog.showModal();
  }

  async function beginVideoExport() {
    if (vid) return;
    try {
      if (await beginVideoOffline()) return;
      // el render rápido no pudo con esta clase: se avisa, porque el modo en
      // vivo tarda lo que dura la clase y no se nota que se ha degradado
      setStatus('El render rápido no ha podido con esta clase: se graba en tiempo real, Tardará lo que dure la clase', 9000);
    } catch (err) {
      console.warn('Render rápido no disponible', err);
      setStatus('El render rápido falló (' + (err?.message || err) + '): se graba en tiempo real', 9000);
      vid = null;
      el.videoProgress.open && el.videoProgress.close();
    }
    beginVideoLive();
  }

  async function beginVideoLive() {
    if (vid) return;
    if (!chart.getPoints().length) {
      setStatus('Añade primero puntos de intensidad', 3000);
      return;
    }
    const dur = audio.duration || chart.totalDuration;
    if (!(dur > 0)) {
      setStatus('Sin duración: carga un MP3 o usa el perfil Ejemplo', 4000);
      return;
    }
    const type = pickRecorderType();
    if (!type) {
      setStatus('Grabación de vídeo no disponible', 5000);
      return;
    }
    const w = Number(el.vRes.value);
    const o = {
      width: w,
      height: w === 1920 ? 1080 : 720,
      fps: Math.max(1, Number(el.vFps.value) || 30),
      viewMode: el.vView.value,
      monitor: el.vMonitor.value === 'on',
      withAudio: el.vAudio.checked && !!audio.el,
    };

    // canvas de grabación oculto (el fotograma se dibuja aquí)
    const vc = document.createElement('canvas');
    vc.width = o.width;
    vc.height = o.height;
    vc.style.cssText =
      'position:fixed;left:-9999px;top:0;width:' + o.width + 'px;height:' + o.height + 'px;background:#000000;'; // --bg
    document.body.appendChild(vc);
    const vctx = vc.getContext('2d');

    let vstream = null;
    let manual = false;
    let vtrack = null;
    if (typeof vc.captureStream === 'function') {
      const probe = vc.captureStream(0);
      const probeTrack = probe.getVideoTracks()[0] || null;
      // requestFrame() vive en la pista de vídeo, no en el stream.
      manual = typeof probeTrack?.requestFrame === 'function';
      if (manual) {
        vstream = probe;
        vtrack = probeTrack;
      } else {
        // En navegadores sin requestFrame (p. ej. Firefox) se captura solo:
        // captureStream(fps) emite un fotograma por cada repintado del canvas.
        vstream = vc.captureStream(o.fps);
        vtrack = vstream.getVideoTracks()[0] || null;
      }
    }
    if (!vstream || !vstream.getVideoTracks().length) {
      vc.remove();
      setStatus('No se pudo capturar el canvas en este navegador', 5000);
      return;
    }

    const tracks = [vstream.getVideoTracks()[0]];
    if (o.withAudio) {
      const at = audio.getStreamDestStream()?.getAudioTracks?.()[0];
      if (at) tracks.push(at);
    }
    const ms = new MediaStream(tracks);

    const prevPos = audio.currentTime;
    const wasPlaying = audio.isPlaying;
    audio.pause();
    chart.setExportPaused(true);

    const made = await createRecorder(ms, {
      videoBitsPerSecond: o.width >= 1920 ? 5_000_000 : 3_500_000,
      audioBitsPerSecond: 192_000,
    });
    if (!made) {
      vc.remove();
      chart.setExportPaused(false);
      if (wasPlaying) audio.play();
      setStatus('Este navegador no puede grabar con ningún formato de vídeo', 6000);
      return;
    }
    const { rec, type: madeType } = made;
    const blobs = [];
    rec.ondataavailable = (e) => e.data && e.data.size && blobs.push(e.data);
    const done = new Promise((r) => {
      rec.onstop = () => r(new Blob(blobs, { type: madeType.type.split(';')[0] }));
    });

    vid = {
      ...o,
      type: madeType,
      rec,
      blobs,
      done,
      vc,
      vctx,
      vstream,
      vtrack,
      manual,
      cancelled: false,
      finished: false,
      vt: 0,
      acc: 0,
      last: 0,
      onEnded: null,
      restore: { prevPos, wasPlaying },
    };

    /* capa estática cacheada (vista completa): cada fotograma solo pega la base y dibuja la bici */
    vid.points = chart.getPoints();
    if (o.viewMode !== 'follow') {
      const bc = document.createElement('canvas');
      bc.width = o.width;
      bc.height = o.height;
      drawExportFrame(bc.getContext('2d'), {
        width: o.width, height: o.height, duration: dur, points: vid.points,
        time: 0, follow: false, name: state.name, mode: 'static', shape: state.shape, monitor: o.monitor,
      });
      vid.base = bc;
    }

    /* primer fotograma para que el reproductor tenga pista */
    renderExportFrame(0, true);
    if (vid.manual) vid.vtrack.requestFrame();

    // createRecorder ya lo dejó grabando: si arrancara aquí, un formato que
    // falla en silencio dejaría la exportación sin grabar nada.
    // Si acabó en un formato sin audio (porque el códec de audio no arrancó), la
    // clase se grabaría muda: se avisa ahora, no al ver el vídeo.
    vid.sinAudio = o.withAudio && !tieneAudio(madeType);
    el.videoDialog.close();
    el.videoProgress.showModal();
    updateVideoProgress(0, 0);

    if (o.withAudio) {
      audio.seek(0);
      await audio.play();
      // Si el grafo de Web Audio quedó suspendido, la pista se grabaría muda:
      // mejor fallar en 2 s que invertir 45 min en un vídeo sin sonido.
      const lvl = await waitForAudioSignal(audio);
      if (!lvl.ok) {
        vid.cancelled = true;
        vid.abortMsg = 'El audio no suena: vuelve a cargar el MP3 y reintenta (no se ha grabado nada)';
        await finishVideo();
        return;
      }
      // Registrar el ended DESPUÉS de revivir el grafo: reviveAudioGraph cambia
      // el elemento <audio>, y un listener puesto antes quedaría colgado.
      const ended = () => finishVideo();
      audio.el.addEventListener('ended', ended);
      vid.onEnded = ended;
      vid.onEndedEl = audio.el;
    }

    vid.t0 = performance.now();
    vid.last = 0;
    vid.anchorNow = null;
    vid.stopTicker = makeTicker(1000 / vid.fps, videoTick);
  }

  /* Temporizador en un Worker: no se frena al minimizar/ocultar la ventana (rAF sí) */
  function makeTicker(ms, fn) {
    try {
      const url = URL.createObjectURL(
        new Blob([`const id=setInterval(()=>postMessage(0),${ms});onmessage=()=>{clearInterval(id);close()}`], {
          type: 'text/javascript',
        })
      );
      const w = new Worker(url);
      w.onmessage = fn;
      return () => {
        try { w.postMessage(0); w.terminate(); } catch { /* ya cerrado */ }
        URL.revokeObjectURL(url);
      };
    } catch {
      const id = setInterval(fn, ms);
      return () => clearInterval(id);
    }
  }

  function videoTick() {
    if (!vid || vid.finished) return;
    const now = performance.now();
    const frameMs = 1000 / vid.fps;
    if (now - vid.last < frameMs * 0.6) return; // ticks acumulados tras un bloqueo: se descartan
    vid.last = now;
    const dur = audio.duration || chart.totalDuration;

    if (vid.withAudio) {
      // audio.currentTime avanza a saltos: reloj propio, resincronizado si se desvía >80 ms
      const a = audio.currentTime;
      if (vid.anchorNow == null || Math.abs(vid.anchorT + (now - vid.anchorNow) / 1000 - a) > 0.08) {
        vid.anchorT = a;
        vid.anchorNow = now;
      }
      vid.vt = Math.min(dur, vid.anchorT + (now - vid.anchorNow) / 1000);
    } else {
      vid.vt = Math.min(dur, (now - vid.t0) / 1000);
    }

    const ui = now - (vid.uiLast || 0) > 250; // miniatura y barra: 4 veces por segundo
    if (ui) vid.uiLast = now;
    renderExportFrame(vid.vt, ui);
    if (vid.manual) vid.vtrack.requestFrame();
    if (ui) updateVideoProgress(vid.vt, 250);

    if (!vid.withAudio && vid.vt >= dur - 0.02) finishVideo();
  }

  function renderExportFrame(t, preview) {
    const dur = audio.duration || chart.totalDuration;
    drawExportFrame(vid.vctx, {
      width: vid.width,
      height: vid.height,
      duration: dur,
      points: vid.points || chart.getPoints(),
      time: t,
      follow: vid.viewMode === 'follow',
      name: state.name,
      mode: vid.base ? 'cursor' : 'all',
      base: vid.base,
      shape: state.shape,
      monitor: vid.monitor,
      bpmAt,
    });
    if (preview) {
      const pc = el.vPreview.getContext('2d');
      pc.imageSmoothingEnabled = true;
      pc.drawImage(vid.vc, 0, 0, el.vPreview.width, el.vPreview.height);
    }
  }

  function updateVideoProgress(t, elapsedMs) {
    const dur = audio.duration || chart.totalDuration;
    const pct = dur > 0 ? Math.min(1, t / dur) : 0;
    el.vBar.style.width = (pct * 100).toFixed(2) + '%';
    if (elapsedMs >= 250 || !vid._pLast) {
      vid._pLast = performance.now();
      el.vProgText.textContent = `${fmt(t)} / ${fmt(dur)} · ${Math.round(pct * 100)} %`;
    }
  }

  /**
   * Espera a que el grafo de Web Audio emita muestras reales.
   * Reanuda el contexto y, si sigue mudo, lo reconstruye; solo devuelve ok:false
   * cuando hay que rendirse (audio en silencio real, p. ej. un MP3 de silencio).
   * @param {AudioEngine} audio
   * @param {number} ms presupuesto total de espera
   */
  async function waitForAudioSignal(audio, ms = 2500) {
    const t0 = performance.now();
    let lvl = { rms: 0, state: audio.ctx?.state || 'none', ok: false };
    let tried = false;
    do {
      lvl = await audio.audioGraphLevel();
      if (lvl.ok) return lvl;
      // tras ~600 ms sin señal se intenta reanudar/reconstruir el grafo
      if (!tried && performance.now() - t0 > 600) { tried = true; lvl = await audio.reviveAudioGraph(); }
      if (!lvl.ok) await new Promise((r) => setTimeout(r, 250));
    } while (performance.now() - t0 < ms);
    return lvl;
  }

  async function finishVideo() {
    if (!vid || vid.finished) return;
    vid.finished = true;
    vid.stopTicker?.();
    try {
      if (vid.rec && vid.rec.state !== 'inactive') vid.rec.stop();
    } catch {
      /* ya detenido */
    }
    if (vid.onEnded && vid.onEndedEl) vid.onEndedEl.removeEventListener('ended', vid.onEnded);
    audio.pause();

    let blob = null;
    if (!vid.cancelled) {
      try {
        blob = await vid.done;
      } catch {
        blob = null;
      }
    }

    const wasPlaying = vid.restore?.wasPlaying;
    const prevPos = vid.restore?.prevPos;
    audio.pause();
    if (wasPlaying || prevPos) audio.seek(prevPos || 0);
    audio.pause();
    if (wasPlaying) audio.play();

    chart.setExportPaused(false);
    el.videoProgress.close();
    vid.vc.remove();
    if (blob && blob.size > 0) {
      const guardado = await download(blob, `${fileBase(state.name) || 'clase-cadence'}-video.${vid.type.ext}`);
      const donde = rutaVisible(guardado);
      setStatus(
        guardado?.modo === 'cancelado'
          ? 'Vídeo cancelado: no se ha escrito'
          : guardado?.modo === 'fallo'
            ? `Vídeo ${vid.type.ext.toUpperCase()} generado pero no se pudo guardar` + (guardado.error ? ': ' + guardado.error : '')
            : donde
              ? `Vídeo ${vid.type.ext.toUpperCase()} guardado en ${donde} (${(blob.size / 1048576).toFixed(1)} MB)`
              : `Vídeo ${vid.type.ext.toUpperCase()} exportado (${(blob.size / 1048576).toFixed(1)} MB)`,
        guardado?.modo === 'fallo' ? 10000 : 7000
      );
      if (guardado?.modo === 'fallo') uiSound.error();
      else uiSound.exportDone();
    } else {
      setStatus(vid.abortMsg || (vid.cancelled ? 'Grabación cancelada' : 'No se pudo generar el vídeo'), vid.abortMsg ? 9000 : 5000);
      if (!vid.cancelled) uiSound.error();
    }
    vid = null;
  }

  function cancelVideo() {
    if (!vid || vid.finished) return;
    if (vid.offline) { vid.cancelled = true; return; }
    vid.cancelled = true;
    finishVideo();
  }

  el.btnVideo.addEventListener('click', openVideoDialog);
  el.vCancelBtn.addEventListener('click', () => el.videoDialog.close());
  el.vStartBtn.addEventListener('click', beginVideoExport);
  el.vStopBtn.addEventListener('click', cancelVideo);

  async function openSpool(fileName) {
    // En el escritorio el proceso principal ofrece el "guardar como" del sistema:
    // OPFS es temporal y el usuario no vería el archivo hasta descargar, y el
    // selector del navegador aquí no acaba en un sitio conocido.
    const escritorio = window.cadence;
    if (escritorio && escritorio.guardarVideo) {
      const destino = await escritorio.guardarVideo(fileName);
      if (!destino) return { cancelled: true };
      try {
        return await escritorio.escribirVideo(destino);
      } catch (err) {
        setStatus('No se pudo escribir el vídeo: ' + (err?.message || err), 8000);
        return null;
      }
    }
    const spoolFor = async (handle, saved) => {
      let w;
      try { w = await handle.createWritable(); } catch { return null; }
      let pending = [], pendLen = 0, pos = 0;
      const flush = async () => {
        if (!pendLen) return;
        const b = pending.length === 1 ? pending[0] : cat(...pending);
        pending = []; pendLen = 0;
        await w.write(b); pos += b.byteLength;
      };
    return {
      saved,
      name: handle.name,
      get pos() { return pos; },
      // file.slice() devuelve un Blob: hay que pasarlo a bytes antes de contabilizar
      async write(bytes) {
        const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(await bytes.arrayBuffer());
        pending.push(b); pendLen += b.byteLength;
        if (pendLen >= 4 << 20) await flush();
      },
      // tras escribir con posición, Chrome deja el cursor allí: hay que volver
      // al final del mdat o el índice se escribiría encima de los fotogramas
      async patch(at, bytes) { await flush(); await w.write({ type: 'write', position: at, data: bytes }); await w.seek(pos); },
      async file() { await flush(); await w.close(); return handle.getFile(); },
      // se borra más tarde: si no, la descarga se corta al leer el fichero
      async cleanup() { if (!saved) setTimeout(() => handle.remove().catch(() => {}), 30000); },
      // abort() descarta lo escrito: el archivo elegido por el usuario queda intacto
      async abort() { pending = []; pendLen = 0; try { await w.abort(); } catch { try { await w.close(); } catch { /* ya cerrado */ } } },
    };
  };
  try {
    if (!location.protocol.startsWith('file') && navigator.storage?.getDirectory) {
      const root = await navigator.storage.getDirectory();
      try { // restos de exportaciones anteriores (si el navegador cerró a mitad)
        for await (const [n] of root.entries()) if (n.startsWith('spool-')) await root.removeEntry(n).catch(() => {});
      } catch { /* sin permisos de listado */ }
      const name = `spool-${Date.now()}.mp4`;
      const s = await spoolFor(await root.getFileHandle(name, { create: true }), false);
      if (s) return s;
    }
  } catch { /* sin OPFS: se prueba el selector */ }
  if (enMovil) {
    // OPFS es lo ideal (tiene posición), pero no está en todas las WebView. Si
    // no está, se escribe por trozos en el archivo del usuario: así una clase
    // larga no depende de que quepa entera en memoria.
    const porTrozos = await abrirSpoolVideo(fileName);
    if (porTrozos) return porTrozos;
    // Último recurso, y se avisa antes de empezar (ver quien llama): montar una
    // clase de 45 min en memoria puede tumbar la app.
    return { sinDestino: true };
  }
  if (typeof window.showSaveFilePicker !== 'function') return null;
  try {
    const handle = await window.showSaveFilePicker({
      suggestedName: fileName,
      types: [{ description: 'Vídeo MP4', accept: { 'video/mp4': ['.mp4'] } }],
    });
    return await spoolFor(handle, true);
  } catch (e) {
    if (e?.name === 'AbortError') return { cancelled: true };
    console.warn('No se pudo escribir el vídeo en disco', e);
    return null;
  }
}
async function beginVideoOffline() {
  if ($x('#vMethod')?.value === 'live') return false;
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') return false;
  if (!chart.getPoints().length) { setStatus('Añade primero puntos de intensidad', 3000); return true; }
  const dur = audio.duration || chart.totalDuration;
  if (!(dur > 0)) { setStatus('Sin duración: carga un MP3 o usa el perfil Ejemplo', 4000); return true; }
  const W = Number(el.vRes.value), H = W === 1920 ? 1080 : 720, fps = Math.max(1, Number(el.vFps.value) || 30);
  const withAudio = el.vAudio.checked && !!audio.el;
  // El render rápido solo puede incrustar el MP3 original byte a byte. Si el audio
  // no es MP3, paramos AQUÍ (antes incluso de pedir archivo de destino) y no
  // caemos al modo en vivo: una clase de 45 min grabada en tiempo real acaba
  // sin sonido, que es el fallo que más tiempo wasted deja al usuario.
  if (withAudio && audio.isMp3 === false) {
    setStatus(
      'El audio cargado es ' + (audio.fileName.split('.').pop() || 'otro formato').toUpperCase()
      + ', no MP3: el render rápido no puede incrustarlo y se grabaría en tiempo real sin sonido. Conviértelo a MP3.',
      14000
    );
    return true;
  }
  const outName = `${fileBase(state.name) || 'clase-cadence'}-video.mp4`;
  // el selector de archivo hay que pedirlo con el gesto del botón: antes de cualquier await
  const spool = await openSpool(outName);
  // openSpool ya ha creado el destino: si algo falla antes de montar el muxer,
  // hay que abortarlo para no dejar un MP4 vacío o a medias.
  const abortarSpool = async () => {
    if (!spool || spool.sinDestino || spool.cancelled) return;
    try { await spool.abort?.(); } catch { /* ya cerrado */ }
  };
  if (spool?.sinDestino) {
    // No hay a dónde escribir: el MP4 se monta entero en memoria. Para una clase
    // larga eso es cientos de megabytes y la app puede morir, así que se dice
    // antes de empezar en lugar de fallar a mitad de la grabación.
    if (dur > 600) {
      setStatus(
        enMovil
          ? 'En este móvil no se puede escribir el vídeo a disco: una clase de esta duración se montaría en memoria y puede fallar. Prueba con una clase más corta o usa el PC'
          : 'Exportación cancelada: sin elegir archivo no se puede grabar una clase larga en memoria',
        9000
      );
      await abortarSpool();
      return true;
    }
    setStatus('El vídeo se montará en memoria y al final podrás guardarlo o compartirlo', 7000);
  } else if (spool?.cancelled) {
    // El usuario cerró el diálogo: no es un fallo, pero una clase larga en
    // memoria tampoco es lo que quiere sin saberlo.
    if (dur > 600) { await abortarSpool(); setStatus('Exportación cancelada: sin elegir archivo no se puede grabar una clase larga en memoria', 8000); return true; }
    setStatus('Se guardará en memoria: para clases largas es mejor elegir archivo (puede fallar por memoria)', 7000);
  }
  let mp3 = null;
  if (withAudio) {
    if (!audio.file) { await abortarSpool(); setStatus('No encuentro el archivo de audio cargado', 5000); return true; }
    mp3 = parseMp3(await audio.file.arrayBuffer());
    // Un MP3 que nuestro lector no entiende tampoco se puede incrustar: se avisa
    // y se detiene, en lugar de degradar en silencio a la grabación en vivo.
    if (!mp3) { await abortarSpool(); setStatus('El MP3 cargado no se puede leer: el render rápido no puede incrustarlo', 10000); return true; }
  }
  const cands = W === 1920 ? ['avc1.640028', 'avc1.42002a', 'vp09.00.40.08'] : ['avc1.64001f', 'avc1.42001f', 'vp09.00.31.08'];
  let cfg = null, codec = '';
  for (const c of cands) {
    const base = { codec: c, width: W, height: H, bitrate: W === 1920 ? 4e6 : 2.5e6, framerate: fps, latencyMode: 'quality', ...(c.startsWith('avc1') ? { avc: { format: 'avc' } } : {}) };
    try { if ((await VideoEncoder.isConfigSupported(base)).supported) { cfg = base; codec = c; break; } } catch { /* siguiente */ }
  }
  if (!cfg) { await abortarSpool(); return false; }

  audio.pause();
  const points = chart.getPoints(), follow = el.vView.value === 'follow';
  const vc = document.createElement('canvas'); vc.width = W; vc.height = H;
  const vctx = vc.getContext('2d');
  const common = { width: W, height: H, duration: dur, points, follow, name: state.name, shape: state.shape, monitor: el.vMonitor.value === 'on' };
  let base = null;
  if (!follow) { base = document.createElement('canvas'); base.width = W; base.height = H; drawExportFrame(base.getContext('2d'), { ...common, time: 0, mode: 'static' }); }
  vid = { offline: true, cancelled: false, finished: false, type: { ext: 'mp4', type: 'video/mp4' }, vt: 0, fps, width: W, height: H };
  el.videoDialog.close(); el.videoProgress.showModal();

  // Un destino válido es el que sabe escribir. `cancelled` (el usuario cerró el
// diálogo) y `sinDestino` (no hay a dónde escribir) no lo son: en los dos casos el
// MP4 se monta en memoria.
const mux0 = spool && !spool.cancelled && !spool.sinDestino ? spool : null;
  let mux = null;
  const chunks = mux0 ? null : [];
  if (mux0) mux = spoolMux({ spool: mux0, fps, W, H, mp3, file: audio.file });
  let desc = null, err = null;
  const enc = new VideoEncoder({
    output: (c, m) => {
      const d = new Uint8Array(c.byteLength); c.copyTo(d);
      if (mux) mux.push(d, c.type === 'key'); else chunks.push({ d, key: c.type === 'key' });
      const x = m?.decoderConfig?.description; if (x && !desc) desc = Uint8Array.from(ArrayBuffer.isView(x) ? new Uint8Array(x.buffer, x.byteOffset, x.byteLength) : new Uint8Array(x));
    },
    error: (e) => { err = e; },
  });
  enc.configure(cfg);
  const N = Math.ceil(dur * fps), us = 1e6 / fps, t0 = performance.now();
  let lastUi = 0;
  for (let i = 0; i < N && !vid.cancelled && !err; i++) {
    const t = Math.min(dur, i / fps); vid.vt = t;
    drawExportFrame(vctx, { ...common, time: t, mode: base ? 'cursor' : 'all', base });
    const f = new VideoFrame(vc, { timestamp: Math.round(i * us), duration: Math.round(us) });
    enc.encode(f, { keyFrame: i % (fps * 2) === 0 }); f.close();
    while (enc.encodeQueueSize > 6 && !err) await waitDequeue(enc);
    const now = performance.now();
    if (now - lastUi > 200) {
      lastUi = now;
      const pct = Math.round((i / N) * 100), sp = t / Math.max(0.1, (now - t0) / 1000);
      el.vBar.style.width = pct + '%';
      el.vProgText.textContent = `${fmt(t)} / ${fmt(dur)} · ${pct} % · ${sp.toFixed(1)}× más rápido que el tiempo real`;
      el.vPreview.getContext('2d').drawImage(vc, 0, 0, el.vPreview.width, el.vPreview.height);
      await yieldUI();
    }
  }
  let blob = null;
  try {
    if (!vid.cancelled && !err) {
      el.vProgText.textContent = 'Terminando y montando el MP4⬦';
      await enc.flush();
      if (!err) blob = mux ? await mux.finish({ codec, desc }) : muxMp4({ chunks, fps, W, H, codec, desc, mp3, file: audio.file });
    } else if (mux) await mux.abort();
  } catch (e) { err = e; if (mux) await mux.abort().catch(() => {}); }
  try { enc.close(); } catch { /* ya cerrado */ }
  const cancelled = vid.cancelled;
  const sinAudio = vid.sinAudio;
  el.videoProgress.close(); vid = null;
  if (blob && blob.size > 0) {
    const secs = ((performance.now() - t0) / 1000).toFixed(0);
    const mudo = sinAudio ? ', SIN AUDIO (el navegador no pudo codificarlo)' : '';
    const tam = `${(blob.size / 1048576).toFixed(1)} MB${mp3 ? '' : ', sin audio'}${mudo}`;
    if (mux?.saved) {
      setStatus(`Vídeo MP4 guardado en ${mux.spool.ruta || mux.spool.name} en ${secs} s (${tam})`, mudo ? 12000 : 7000);
    } else {
      // Sin destino en disco: el archivo se monta en memoria y se entrega como
      // se pueda en cada plataforma.
      const guardado = await download(blob, outName);
      const donde = rutaVisible(guardado);
      setStatus(
        guardado?.modo === 'cancelado' ? `Vídeo MP4 generado (${tam}); guardado cancelado`
          : guardado?.modo === 'fallo' ? `Vídeo MP4 generado (${tam}) pero no se ha podido guardar` + (guardado.error ? ': ' + guardado.error : '')
          : donde ? `Vídeo MP4 guardado en ${donde} (${tam})`
          : `Vídeo MP4 exportado en ${secs} s (${tam})`,
        mudo || guardado?.modo === 'fallo' ? 12000 : 7000
      );
    }
    uiSound.exportDone();
  } else {
    setStatus(cancelled ? 'Exportación cancelada' : 'No se pudo generar el vídeo' + (err ? ': ' + (err.message || err) : ''), 6000);
    if (!cancelled) uiSound.error();
  }
  if (mux) await mux.cleanup().catch(() => {});
  return true;
}

  /**
   * El estado de la grabación, para las pruebas y para depurar.
   * @returns {object|null}
   */
  function estado() {
    if (!vid) return null;
    return {
      active: !vid.finished,
      cancelled: vid.cancelled,
      ext: vid.type.ext,
      mime: vid.type.type,
      recState: vid.rec?.state || null,
      fps: vid.fps,
      width: vid.width,
      height: vid.height,
      withAudio: vid.withAudio,
      viewMode: vid.viewMode,
      vt: vid.vt,
      chunks: vid.blobs?.length ?? 0,
    };
  }

  return { openVideoDialog, beginVideoExport, cancelVideo, estado };
}
