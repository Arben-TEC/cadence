// src/pantalla.js — la pantalla de reproducción a pantalla completa.
//
// Es la pantalla con la que se da la clase: la montaña a pantalla completa con el
// audio sonando y, arriba, los recuadros con los datos (intensidad, cadencia,
// esfuerzo y lo que queda) y la franja con el método y la cuenta atrás al
// siguiente cambio.
//
// Antes vivía dentro de main.js, que tiene ya casi tres mil líneas. Aquí recibe
// todo lo que necesita en `ctx`, en vez de fiarse de las variables sueltas que
// hay sueltas por aquel archivo. Así se puede razonar sobre esta pantalla sin
// tener que abrir el editor entero.

import { fmt, zoneOf, nextChange, trendArrow, noteAt, cadenciaDe } from './utils.js';
import { drawExportFrame } from './video.js';
import { enMovil, pantallaCompleta, girarPantalla, sePuedeGirar } from './mobile.js';

/**
 * Crea la pantalla de reproducción.
 * @param {Object} ctx lo que esta pantalla necesita del resto de la app:
 *   chart, audio, state, $x, bpmAt, setStatus, togglePlay, setPlayButton,
 *   abrirBiblioteca (para volver a "Mis clases"), pausaAlSalir.
 * @returns {Object} open, close, siguientePunto, tiempo, estaAbierta, marcarVolver
 */
export function creaPantalla(ctx) {
  const { chart, audio, state, $x, bpmAt, setStatus, togglePlay, setPlayButton, abrirBiblioteca } = ctx;

  const ins = {
    // span: 0 = la clase entera de una vez (vista desde lejos, con el cursor
    // avanzando por encima). Antes arrancaba en 150 s, que es la vista cercana
    // "seguir cursor": la montaña salía cortada y no se leía de un vistazo.
    on: false, t: 0, playing: false, span: 0, last: 0, raf: 0, lock: null, audioFin: false,
    ocultar: 0, aviso: 0, giro: 0, monitor: false,
    volverA: null // {portada} si se abrió desde "Mis clases": la flecha vuelve allí
  };
  const SEGUNDOS_INFO = 3.2; // cuánto se ve la información tras tocarla
  const SEGUNDOS_AVISO = 1.1; // cuánto se ve el aviso de reproducir o pausa

  const insDur = () => chart.totalDuration || audio.duration || 0;
  const insTime = () => {
    // Con audio cargado, el reloj es el del audio mientras dure. Cuando se pasa del
    // final del MP3 (la montaña es más larga que la canción), el reloj sigue andando
    // solo: si no, el cursor se queda clavado en el último segundo y no hay forma de
    // avanzar por el gráfico.
    if (!audio.el) return ins.t;
    const audioAcabado = audio.currentTime >= audio.duration - 0.05;
    return audioAcabado ? ins.t : audio.currentTime;
  };
  const insPlaying = () => (audio.el ? audio.isPlaying : ins.playing);
  function insSeek(t) {
    t = Math.max(0, Math.min(insDur(), t));
    ins.audioFin = false;
    if (audio.el) {
      // Más allá del final del audio no se puede pedir al elemento que avance: se
      // mueve el cursor y el reloj sigue solo.
      if (t <= audio.duration) audio.seek(t);
      ins.t = t;
    } else {
      ins.t = t;
    }
  }

  /** Pausa o reanuda. `togglePlay` es el mismo camino que el botón de la barra. */
  function insToggle() {
    void togglePlay();
    ins.playing = audio.el ? !!audio.isPlaying : !ins.playing;
    insAviso(insPlaying() ? '▶' : '❚❚');
  }

  /** Enseña la información y programa que se vuelva a esconder. */
  function insMostrarInfo() {
    const raiz = $x('#instr');
    if (!raiz) return;
    raiz.classList.add('con-info');
    raiz.classList.remove('sin-info', 'sin-cursor');
    clearTimeout(ins.ocultar);
    ins.ocultar = setTimeout(() => {
      raiz.classList.add('sin-info', 'sin-cursor');
    }, SEGUNDOS_INFO * 1000);
  }

  /** Un aviso grande en el centro ("▶" o "❚❚"), un momento y fuera. */
  function insAviso(texto) {
    const raiz = $x('#instr');
    const caja = $x('#insAviso');
    if (!caja) return;
    caja.textContent = texto;
    raiz.classList.add('aviso-visible');
    clearTimeout(ins.aviso);
    ins.aviso = setTimeout(() => raiz.classList.remove('aviso-visible'), SEGUNDOS_AVISO * 1000);
  }

  /**
   * Al tocar la pantalla: si la información está escondida, se enseña (así se ve
   * dónde estás sin pausar); si ya se ve, se pausa o reanuda.
   */
  function insTocar() {
    const raiz = $x('#instr');
    if (raiz.classList.contains('sin-info')) {
      insMostrarInfo();
      return;
    }
    insToggle();
    insMostrarInfo();
  }

  /* ---- girar ---- */

  // Tres estados: el móvil manda (auto), horizontal forzado y vertical forzado. Se
  // cicla en ese orden porque "auto" es el estado natural al entrar: si el usuario
  // tiene el móvil en horizontal, se queda en horizontal.
  const GIROS = [
    { modo: 'auto', icono: '⤾', titulo: 'Girar la pantalla (que manda el móvil)' },
    { modo: 'horizontal', icono: '⟳', titulo: 'Girar la pantalla (horizontal)' },
    { modo: 'vertical', icono: '⟲', titulo: 'Girar la pantalla (vertical)' }
  ];

  /** Pinta el botón de girar con el estado actual. */
  function insPintarGiro() {
    const boton = $x('#insGirar');
    if (!boton) return;
    const g = GIROS[ins.giro];
    boton.textContent = g.icono;
    boton.title = g.titulo;
    boton.setAttribute('aria-label', g.titulo);
  }

  /** Pasa al siguiente estado de giro y lo pide al sistema. */
  function insGirar() {
    ins.giro = (ins.giro + 1) % GIROS.length;
    insPintarGiro();
    const g = GIROS[ins.giro];
    void girarPantalla(g.modo).then((ok) => {
      if (!ok) setStatus('Aquí no se puede girar la pantalla', 3000);
    });
    insMostrarInfo();
  }

  /**
   * Salta al siguiente punto de la montaña: el primero que está por delante, que es
   * el cambio de intensidad más próximo. Al llegar al final vuelve al primero, para
   * que se pueda repasar la clase entera dando toques sin tener que volver atrás.
   */
  function insSiguientePunto() {
    const pts = [...chart.getPoints()].sort((a, b) => a.t - b.t);
    if (!pts.length) {
      insAviso('—');
      return;
    }
    const t = insTime();
    // +0,25 s de margen para que, estando justo sobre un punto, salte al siguiente y
    // no al mismo.
    const siguiente = pts.find((p) => p.t > t + 0.25) || pts[0];
    insSeek(siguiente.t);
    insAviso(`${Math.round(siguiente.i)}%`);
    insMostrarInfo();
  }

  function open() {
    if (ins.on) return;
    ins.on = true;
    ins.playing = !!audio.el;
    ins.audioFin = false;
    ins.last = performance.now();
    const raiz = $x('#instr');
    raiz.hidden = false;
    // La interfaz de la app se quita del todo mientras se reproduce: no basta con
    // taparla, porque al esconderse las barras del sistema en Android el área
    // visible puede dejar una franja por la que se asoma.
    document.body.classList.add('reproduciendo');
    // En el móvil la información empieza escondida; en el ordenador, visible.
    raiz.classList.add('con-info');
    raiz.classList.toggle('sin-info', enMovil);
    if (!enMovil) clearTimeout(ins.ocultar);

    // El botón de girar solo aparece donde puede girar de verdad. Al entrar se
    // vuelve al estado "que manda el móvil": si el usuario ya lo tenía en
    // horizontal, se respeta; no se le fuerza una orientación.
    ins.giro = 0;
    const botonGiro = $x('#insGirar');
    if (botonGiro) botonGiro.hidden = !sePuedeGirar();
    insPintarGiro();

    // Pantalla completa. En el navegador y en Electron vale requestFullscreen; en
    // Android no, porque dentro de una WebView no quita las barras del sistema,
    // así que allí se pide además el modo inmersivo al código nativo.
    try { raiz.requestFullscreen?.().catch(() => {}); } catch { /* sin pantalla completa */ }
    void pantallaCompleta(true);
    // El botón "atrás" de Android lo gestiona main.js (manejarAtras).

    try {
      navigator.wakeLock?.request('screen').then((l) => {
        if (!ins.on) { try { l.release(); } catch { /* ya liberado */ } }
        else ins.lock = l;
      }).catch(() => {});
    } catch { /* sin wake lock */ }
    raiz.onmousemove = insMostrarInfo;
    ins.raf = requestAnimationFrame(insLoop);
  }

  function close() {
    if (!ins.on) return;
    ins.on = false;
    cancelAnimationFrame(ins.raf);
    clearTimeout(ins.ocultar);
    clearTimeout(ins.aviso);
    const raiz = $x('#instr');
    raiz.onmousemove = null;
    raiz.hidden = true;
    document.body.classList.remove('reproduciendo');
    raiz.classList.remove('con-info', 'sin-info', 'sin-cursor', 'aviso-visible');
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    void pantallaCompleta(false);
    // La orientación vuelve a ser la del móvil: si el instructor la giró para dar la
    // clase, al salir la app no debe quedarse sideways.
    if (ins.giro) {
      ins.giro = 0;
      void girarPantalla('auto');
    }
    try { ins.lock?.release(); } catch { /* ya liberado */ }
    ins.lock = null;
    // Si la clase se abrió desde "Mis clases", volver es regresar a la lista (y de
    // ahí, con su flecha, a la portada), no quedarse en el editor.
    const volver = ins.volverA;
    ins.volverA = null;
    if (volver && abrirBiblioteca) {
      audio.pause();
      setPlayButton(false);
      abrirBiblioteca({ esPortada: volver.portada });
    }
  }

  function insLoop(now) {
    if (!ins.on) return;
    const raiz = $x('#instr');
    const dt = (now - ins.last) / 1000; ins.last = now;
    const dur = insDur();
    // El reloj propio avanza cuando no hay audio, o cuando el audio se ha acabado pero
    // la montaña sigue (un MP3 de 3 minutos en una clase de 45). Si no, el cursor se
    // queda clavado en el final del audio y no hay forma de avanzar por el gráfico.
    const audioAcabado = audio.el && audio.currentTime >= audio.duration - 0.05;
    if (audioAcabado && !ins.audioFin) {
      ins.t = Math.max(ins.t, audio.duration || 0);
      ins.audioFin = true;
    } else if (!audioAcabado) ins.audioFin = false;
    if ((!audio.el && ins.playing) || (audio.el && audioAcabado && ins.playing)) {
      ins.t = Math.min(dur, ins.t + dt);
      if (ins.t >= dur) ins.playing = false;
    }
    const t = insTime(), pts = chart.getPoints();
    const cv = $x('#insCv'), r = cv.getBoundingClientRect();
    // El tamaño del lienzo se recorta a un máximo razonable. En una pantalla 4K con
    // escalado 200 %, el lienzo saldría de 5120×2880: catorce millones de píxeles
    // redibujados en cada fotograma. En un equipo con GPU modesta eso son segundos
    // por fotograma, y como al cambiar el tamaño se limpia el lienzo, la pantalla se
    // queda a medio borrar, que es justo lo que se ha visto ("no aparece la gráfica,
    // es como que se borra"). La montaña son curvas suaves: dibujar a 2560 de ancho y
    // estirar se ve igual de bien que dibujar a 5120, y va cuatro veces más rápido.
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const anchoDeseado = r.width * dpr;
    const altoDeseado = r.height * dpr;
    const LADO_MAXIMO = 2560;
    // Además del lado, se limita el área: con los recuadros al lado la gráfica es
    // menos panorámica y, con el mismo lado máximo, salían más píxeles que antes.
    const AREA_MAXIMA = 2560 * 1440;
    const factor = Math.min(1, LADO_MAXIMO / Math.max(anchoDeseado, altoDeseado),
      Math.sqrt(AREA_MAXIMA / Math.max(1, anchoDeseado * altoDeseado)));
    const cw = Math.max(1, Math.round(anchoDeseado * factor));
    const ch = Math.max(1, Math.round(altoDeseado * factor));
    // Solo se redimensiona si de verdad cambia. Asignar cv.width limpia el lienzo
    // entero, así que si el tamaño baila un píxel entre fotogramas (tamaños
    // fraccionarios al redondear) se limpiaría siempre y no se vería nada. Con dos
    // píxeles de margen, ese baile ya no borra nada y el recorte es imperceptible.
    if (Math.abs(cv.width - cw) > 2 || Math.abs(cv.height - ch) > 2) {
      cv.width = cw;
      cv.height = ch;
    }
    const ctx2d = cv.getContext('2d');
    ctx2d.setTransform(cv.width / r.width, 0, 0, cv.height / r.height, 0, 0);
    // La bici y los puntos se miden respecto al ancho de la pantalla, con topes. Con
    // un tamaño fijo (22 px) la bici ocupaba un 6 % del ancho en un móvil de 360 px y
    // un 1 % en un monitor de 1920: en el móvil parecía enorme. Aquí no hay puntos que
    // arrastrar, así que pueden ser más pequeños sin estorbar.
    const escala = r.width / 1000;
    const bici = Math.max(10, Math.min(22, Math.round(escala * 22)));
    const punto = Math.max(3, Math.min(7, Math.round(escala * 7)));
    drawExportFrame(ctx2d, { width: r.width, height: r.height, duration: dur, points: pts, time: t,
      follow: ins.span > 0, span: ins.span || undefined, name: '', pointRadius: punto, bikeSize: bici,
      monitor: ins.monitor, shape: state.shape, bpmAt, minimal: true });
    const v = chart.valueAt(t), z = zoneOf(v), has = pts.length > 0;
    const nx = nextChange(pts, t).next;
    const set = (id, txt, col) => {
      const e = $x('#' + id);
      if (e.textContent !== txt) e.textContent = txt;
      if (col !== undefined) e.style.color = col;
    };
    const queda = Math.max(0, dur - t);
    const nextRest = pts.find((p) => p.t > t + 0.05 && (p.i < 35 || /descanso/i.test(p.note || '')));
    const restSecs = nextRest ? Math.max(0, nextRest.t - t) : queda;
    const resLbl = v < 20 ? 'Baja' : v < 40 ? 'Media-baja' : v < 60 ? 'Media' : v < 80 ? 'Media-alta' : 'Alta';
    set('insNow', has ? String(Math.round(v)) : '—');
    $x('#insTileInt')?.classList.toggle('sin-dato', !has);
    let seg = null;
    for (const p of pts) {
      if (p.t <= t + 1e-6) seg = p;
      else break;
    }
    const cad = seg ? cadenciaDe(seg, bpmAt(t)) : 0;
    set('insCad', has ? String(cad) : '-');
    $x('#insTileCad')?.classList.toggle('sin-dato', !has);
    set('insZone', has ? `${resLbl} (${z.label})` : '-');
    set('insQuedan', fmt(restSecs));
    set('insTimeLeft', fmt(t));
    set('insTimeRight', fmt(dur));
    const metodo = $x('#insMetodo');
    if (metodo) metodo.style.borderColor = has ? z.color : '';
    set('insNota', noteAt(pts, t) || 'Cambio');
    if (nx) {
      const c = nx.t - t, nz = zoneOf(nx.i);
      set('insCount', fmt(c));
      $x('#insCount')?.classList.toggle('ins-ya', c <= 10);
      set('insNext', `${trendArrow(v, nx.i)} ${Math.round(nx.i)}% · ${nz.label}`, nz.color);
    } else {
      set('insCount', has ? 'Fin' : '—');
      $x('#insCount')?.classList.remove('ins-ya');
      set('insNext', has ? 'sin más cambios' : 'dibuja la clase', '');
    }
    raiz.onmousemove = insMostrarInfo;
    ins.raf = requestAnimationFrame(insLoop);
  }

  /** Mezcla dos colores '#rrggbb' (p = cuánto del primero) y devuelve 'rgb(...)'. */
  function mezclaColor(a, b, p) {
    const n = (h) => { const x = parseInt(h.slice(1), 16); return [(x >> 16) & 255, (x >> 8) & 255, x & 255]; };
    const [ca, cb] = [n(a), n(b)];
    return `rgb(${ca.map((v, i) => Math.round(v * p + cb[i] * (1 - p))).join(', ')})`;
  }

  function insKey(e) {
    if (!ins.on) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key, t = insTime();
    if (k === ' ' || k === 'Spacebar') insToggle();
    else if (k === 'ArrowLeft') insSeek(t - 10);
    else if (k === 'ArrowRight') insSeek(t + 10);
    else if (k === 'Home') insSeek(0);
    else if (k === 'n' || k === 'N') insSiguientePunto();
    else if (k === '+' || k === '=') ins.span = Math.max(30, (ins.span || insDur()) / 1.5);
    else if (k === '-') ins.span = ins.span >= 900 ? 0 : (ins.span || insDur()) * 1.5;
    else if (k === 'v' || k === 'V') ins.span = ins.span ? 0 : 150;
    else if (k === 'i' || k === 'I') { insMostrarInfo(); }
    else if (k === 'Escape') close();
    else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  return {
    open,
    close,
    siguientePunto: insSiguientePunto,
    /** El tiempo que ve la pantalla. Con audio cargado es el del elemento; sin él,
     *  un reloj propio. Lo usan las pruebas para comprobar los saltos. */
    tiempo: insTime,
    estaAbierta: () => ins.on,
    /** Apunta de dónde se viene, para que la flecha de volver funcione. */
    marcarVolver: (destino) => { ins.volverA = destino; },
    alAbrir: insTocar,
    alPulsarTecla: insKey,
    girar: insGirar,
  };
}