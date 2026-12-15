// audio.js — carga del MP3 y reproductor.
//
// Estrategia:
//  · La reproducción usa un <audio> + MediaElementAudioSourceNode (streaming, sin
//    copiar los ~100 MB en memoria, con seek/pause nativos del elemento).
//   · La duración se conoce por los metadatos del elemento (<audio>.duration),
//     sin decodificar el archivo: se evita el coste (~1 GB de RAM y segundos
//     de espera) que tenía obtener el waveform. Ya no hay onda que dibujar.

import { isMp3File } from './mp4.js';

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.el = null;
    this.source = null;
    this.gain = null;
    this.streamDest = null;
    this.duration = 0;
    this.fileName = '';
    this.isMp3 = false;
    /* El archivo tal como lo eligió el usuario. Se guarda aparte del object URL
       porque hace falta volver a leer sus bytes para empaquetar la clase en un
       `.cadence`: decodificar el MP3 para sacarlo otra vez sería tonto. */
    this.file = null;
    this.rafId = 0;
    this._timeupdate = this._timeupdate.bind(this);
  }

  /** Crea el AudioContext de forma perezosa (requiere gesto del usuario en algunos navegadores). */
  ensureContext() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new Ctx({ latencyHint: 'playback' });
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    return this.ctx;
  }

  /**
   * Carga un archivo de audio. Solo lee metadatos (sin decodificar el PCM),
   * así que es casi instantáneo incluso para pistas de 45 min.
   * @param {File} file
   * @param {(pct:number, label:string)=>void} onProgress
   */
  async load(file, onProgress = () => {}) {
    this.stop();
    this.onProgress = onProgress;
    onProgress(25, 'Preparando reproductor…');

    try {
      this.ensureContext();
      this._attachElement(file);
    } catch (err) {
      throw new Error('No se pudo preparar el audio: ' + (err?.message || err));
    }

    onProgress(55, 'Leyendo duración…');
    const d = await this._waitDuration(12000);
    this.duration = d > 0 ? d : 0;
    this.fileName = file.name || 'audio.mp3';
    this.file = file;
    // El render rápido solo puede copiar el MP3 original byte a byte. Lo
    // comprobamos aquí para poder avisar ANTES de exportar en lugar de que el
    // render rápido se rinda en silencio y la clase acabe grabada en tiempo real.
    this.isMp3 = await isMp3File(file);

    onProgress(100, 'Listo');
    return { duration: this.duration, fileName: this.fileName };
  }

  /** Espera a que el elemento informe una duración finita (metadatos del blob). */
  _waitDuration(timeoutMs) {
    return new Promise((resolve) => {
      const el = this.el;
      if (Number.isFinite(el.duration) && el.duration > 0 && !el.seekable.length === false) {
        resolve(el.duration);
        return;
      }
      let settled = false;
      const finish = (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        el.removeEventListener('loadedmetadata', check);
        el.removeEventListener('durationchange', check);
        resolve(value);
      };
      const check = () => {
        const d = el.duration;
        if (Number.isFinite(d) && d > 0 && el.seekable && el.seekable.length > 0) {
          finish(d);
        }
      };
      const timer = setTimeout(() => {
        const d = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0;
        finish(d);
      }, timeoutMs);
      el.addEventListener('loadedmetadata', check);
      el.addEventListener('durationchange', check);
    });
  }

  _attachElement(file) {
    if (!this.el) {
      this.el = new Audio();
      this.el.preload = 'auto';
      this.el.crossOrigin = 'anonymous';
      this.el.addEventListener('ended', () => this.onEnded?.());
      this.el.addEventListener('timeupdate', this._timeupdate);
      this.source = this.ctx.createMediaElementSource(this.el);
      this.gain = this.ctx.createGain();
      this.source.connect(this.gain);
      this.gain.connect(this.ctx.destination);
    }
    if (this._url) URL.revokeObjectURL(this._url);
    this._url = URL.createObjectURL(file);
    this.el.src = this._url;
    this.el.currentTime = 0;
  }

  _timeupdate() {
    this.onTime?.(this.el.currentTime, this.duration);
  }

  get currentTime() {
    return this.el ? this.el.currentTime : 0;
  }

  /** Stream de audio (MediaStreamAudioDestinationNode) para grabar el vídeo exportado. */
  getStreamDestStream() {
    if (!this.ctx || !this.source) return null;
    if (!this.streamDest) {
      this.streamDest = this.ctx.createMediaStreamDestination();
      this.gain.connect(this.streamDest);
    }
    return this.streamDest.stream;
  }

  /**
   * Comprueba que el grafo de Web Audio está dando muestras de verdad.
   * Si el AudioContext quedó suspendido (típico tras un render largo o al volver
   * de segundo plano) la pista del vídeo exportado se grabaría muda, así que
   * conviene detectarlo ANTES de invertir 45 min grabando.
   * @returns {Promise<{rms:number, state:string, ok:boolean}>}
   */
  async audioGraphLevel() {
    if (!this.ctx || !this.gain || !this.el || this.el.paused) return { rms: 0, state: this.ctx?.state || 'none', ok: false };
    try {
      const an = this.ctx.createAnalyser();
      an.fftSize = 2048;
      this.gain.connect(an);
      const buf = new Float32Array(an.fftSize);
      let peak = 0;
      // 3 lecturas en ~120 ms: el resto del tiempo no produce audio
      for (let k = 0; k < 3; k++) {
        await new Promise((r) => setTimeout(r, 40));
        an.getFloatTimeDomainData(buf);
        for (let i = 0; i < buf.length; i++) { const a = Math.abs(buf[i]); if (a > peak) peak = a; }
      }
      try { this.gain.disconnect(an); } catch { /* ya desconectado */ }
      return { rms: peak, state: this.ctx.state, ok: peak > 1e-4 };
    } catch (e) {
      return { rms: 0, state: this.ctx?.state || 'none', ok: false, err: e?.message };
    }
  }

  /** Reanuda el contexto y, si sigue mudo, reconstruye el grafo con un <audio> nuevo. */
  async reviveAudioGraph() {
    this.ensureContext();
    if (this.ctx.state !== 'running') {
      try { await this.ctx.resume(); } catch { /* lo intentamos de nuevo abajo */ }
    }
    let lvl = await this.audioGraphLevel();
    if (lvl.ok) return lvl;
    // el contexto no arranca (política de autoplay tras mucho tiempo sin gesto):
    // se rehace el nodo de elemento, que es lo único que no se puede reutilizar
    try {
      if (this.ctx.state !== 'running') { try { await this.ctx.close(); } catch { /* ya cerrado */ } }
      this.ctx = null; this.source = null; this.gain = null; this.streamDest = null;
      const old = this.el;
      const url = old?.src;
      const pos = old?.currentTime || 0;
      old?.pause();
      const el = new Audio();
      el.preload = 'auto';
      el.crossOrigin = 'anonymous';
      el.addEventListener('ended', () => this.onEnded?.());
      el.addEventListener('timeupdate', this._timeupdate);
      el.src = url;
      if (pos > 0) el.addEventListener('loadedmetadata', () => { try { el.currentTime = pos; } catch { /* ignorar */ } }, { once: true });
      this.el = el;
      this.ensureContext();
      this.source = this.ctx.createMediaElementSource(el);
      this.gain = this.ctx.createGain();
      this.source.connect(this.gain);
      this.gain.connect(this.ctx.destination);
      await this.ctx.resume().catch(() => {});
      await el.play().catch(() => {});
      lvl = await this.audioGraphLevel();
    } catch (e) {
      return { rms: 0, state: this.ctx?.state || 'none', ok: false, err: e?.message };
    }
    return lvl;
  }

  get isPlaying() {
    return this.el ? !this.el.paused && !this.el.ended : false;
  }

  async play() {
    if (!this.el) return;
    this.ensureContext();
    try {
      await this.el.play();
    } catch (e) {
      this.onError?.(e);
    }
  }
  pause() {
    this.el?.pause();
  }
  toggle() {
    return this.isPlaying ? (this.pause(), false) : (this.play(), true);
  }
  seek(t) {
    if (!this.el) return;
    const d = this.duration || 0;
    this.el.currentTime = Math.max(0, Math.min(t, d ? d - 0.05 : t));
    this.onTime?.(this.el.currentTime, this.duration);
  }
  /** Bucle suave de reloj para actualizar el cursor y la intensidad actual.
   *  Idempotente: si ya corre, solo sustituye la función de frame. */
  startClock(onFrame) {
    this._clockCb = onFrame;
    if (this._clockRunning) return;
    this._clockRunning = true;
    const tick = () => {
      this._clockCb?.(this.currentTime, this.duration, this.isPlaying);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }
  stopClock() {
    cancelAnimationFrame(this.rafId);
    this.rafId = 0;
    this._clockRunning = false;
  }
  stop() {
    this.pause();
    this.stopClock();
  }
  destroy() {
    this.stop();
    if (this._url) URL.revokeObjectURL(this._url);
    this.el?.removeEventListener('timeupdate', this._timeupdate);
    this.el = null;
    this.ctx?.close?.();
  }
}
