// main.js — el arranque de la app: carga de MP3, transporte, edición de
// puntos, zoom, portada y exportación.
//
// Lo que aquí está es lo que la app necesita para funcionar; el cableado de
// la interfaz vive en ui.js, el historial en historial.js, la exportación de
// vídeo en video-ui.js y la biblioteca de clases en clases-ui.js. Cada uno
// recibe en `ctx` lo que necesita, en vez de fiarse de las variables sueltas
// que hay sueltas por este archivo.

import { AudioEngine } from './audio.js';
import { IntensityChart } from './chart.js';
import {
  ZONES,
  intensityAt,
  zoneOf,
  normalizePoints,
  clamp,
  noteAt,
  nextChange,
  toBlockLevel,
  trendArrow,
  smoothPoints,
  fmt,
} from './utils.js';
import { uiSound, setMusicPlaying, getPrefs, setPrefs } from './sound.js';
import {
  exportPNG,
  exportJSON,
  parseProject,
  saveProject,
  loadProject,
  loadProjectSeguro,
  buildProject,
  fileBase,
  download,
  normalizeSnapMode,
  normalizeTsig,
  normalizeShape,
  buildCadence,
  nombreCadence,
  renderPNGCanvas,
  SNAP_MODES,
} from './export.js';
import { esZip, abrirZip, extraerEntrada, nombresZip } from './zip.js';
import { pickRecorderType, createRecorder, tieneAudio, drawExportFrame } from './video.js';
import { parseMp3, isMp3File, spoolMux, muxMp4 } from './mp4.js';
import { enMovil, abrirSpoolVideo, pantallaCompleta, manejarAtras, girarPantalla, sePuedeGirar, rutaVisible } from './mobile.js';
import { creaPantalla } from './pantalla.js';
import { creaUi } from './ui.js';
import { creaHistorial } from './historial.js';
import { creaVideoUi } from './video-ui.js';
import { creaClases } from './clases-ui.js';
import {
  guardarEnBiblioteca,
  listarBiblioteca,
  leerBiblioteca,
  leerIndice,
  anotarEnIndice,
  puedeGuardarBiblioteca,
  puedeEscanearCarpetas,
  escanearCarpeta,
  leerDeCarpeta,
  listarCarpetaRecordada,
  carpetaRecordada,
  preparaAlmacen,
} from './biblioteca.js';
import { publicarBibliotecaEnRed } from './transferencia.js';
import { generateTemplate, templates, duracionIntervalos } from './templates.js';
import { getSnapInterval } from './beatsnap.js';
import { bpmAt, bpmTrack, detectarBpm } from './bpm.js';
import { calculaEnvolvente } from './energia.js';
import { perfilDesdeEnergia, resumenEnergia, describeAuto } from './autoenergia.js';
import {
  SESIONES_KEY,
  normalizaSesiones,
  agregaSesion,
  quitaSesion,
  totalesSesiones,
  resumenSemanal,
  rachaSesiones,
  fraseCarga,
} from './sesiones.js';
import { aviso, vigilaErrores } from './avisos.js';
import { guardaCombo, leeCombo } from './almacen.js';
import { yieldUI } from './yield-ui.js';
import { classStats } from './stats.js';

import { $, $x } from './dom.js';
import { renderProfile } from './render.js';

/* Marca en <html> para que el CSS sepa en qué plataforma corre esto. Todo lo que
   se oculta con `es-apk` es solo de la APK del móvil: el navegador y el programa de
   escritorio se ven igual aunque la ventana sea estrecha. */
if (enMovil) document.documentElement.classList.add('es-apk');

/* Al girar el móvil, el WebView puede entregar el viewport del gesto anterior
   durante un instante: las unidades dvh y los ResizeObserver se quedan con la
   medida vieja y la gráfica aparece encogida hasta que algo más la despierta.
   Aquí se fuerza un reflow y un evento resize un par de frames después del giro.
   En el PC no hace nada: no hay orientationchange, y el resize ya llega solo. */
if (enMovil) {
  const reajustar = () => {
    void document.documentElement.offsetHeight;
    window.dispatchEvent(new Event('resize'));
  };
  window.addEventListener('orientationchange', () => {
    reajustar();
    setTimeout(reajustar, 120);
    setTimeout(reajustar, 400);
  });
  window.visualViewport?.addEventListener('resize', reajustar);
}

const el = {
  stage: $('stage'),
  canvas: $('chart'),
  intro: $('introOverlay'),
  introNew: $('introNew'),
  introLoad: $('introLoad'),
  dropOverlay: $('dropOverlay'),
  loadOverlay: $('loadOverlay'),
  loadTitle: $('loadTitle'),
  loadSub: $('loadSub'),
  className: $('className'),
  durationBadge: $('durationBadge'),
  fileBadge: $('fileBadge'),
  fileInput: $('fileInput'),
  jsonInput: $('jsonInput'),
  btnLoad: $('btnLoad'),
  btnDemo: $('btnDemo'),
  btnPlay: $('btnPlay'),
  btnBack: $('btnBack'),
  btnFwd: $('btnFwd'),
  timeReadout: $('timeReadout'),
  pointNote: $('pointNote'),
  pointCad: $('pointCad'),
  noteNow: $('noteNow'),
  btnUndo: $('btnUndo'),
  btnRedo: $('btnRedo'),
  btnDelete: $('btnDelete'),
  btnSmooth: $('btnSmooth'),
  btnClear: $('btnClear'),
  snapSelect: $('snapSelect'),
  tsigField: $('tsigField'),
  tsigSel: $('tsigSel'),
  modeEdit: $('modeEdit'),
  modeSeek: $('modeSeek'),
  btnTools: $('btnTools'),
  btnToolsClose: $('btnToolsClose'),
  toolbar: $('toolbar'),
  sheetBackdrop: $('sheetBackdrop'),
  shapeLine: $('shapeLine'),
  shapeBlocks: $('shapeBlocks'),
  btnZoomIn: $('btnZoomIn'),
  btnZoomOut: $('btnZoomOut'),
  btnFit: $('btnFit'),
  btnVideo: $('btnVideo'),
  btnSummary: $('btnSummary'),
  btnPng: $('btnPng'),
  btnJson: $('btnJson'),
  btnCadence: $('btnCadence'),
  btnImport: $('btnImport'),
  videoDialog: $('videoDialog'),
  vRes: $('vRes'),
  vFps: $('vFps'),
  vView: $('vView'),
  vMonitor: $('vMonitor'),
  vAudio: $('vAudio'),
  vFormat: $('vFormat'),
  videoProgress: $('videoProgress'),
  vPreview: $('vPreview'),
  vBar: $('vBar'),
  vProgText: $('vProgText'),
  vCancelBtn: $('vCancelBtn'),
  vStartBtn: $('vStartBtn'),
  vStopBtn: $('vStopBtn'),
  intensityValue: $('intensityValue'),
  intensityZone: $('intensityZone'),
  pointsCount: $('pointsCount'),
  statusMsg: $('statusMsg'),
};

const state = {
  name: el.className.value,
  desc: '', // descripción breve de la clase (la del diálogo "Nueva clase")
  snap: 10,
  shape: 'line',
  mode: 'edit',
  undo: [],
  redo: [],
  ready: false,
  // FTP del instructor en vatios (0 = no se ha puesto). Con él, la intensidad
  // abstracta se lee como porcentaje del FTP, que es lo que usa un instructor.
  ftp: 0,
};

// historial: state.undo guarda los snapshots anteriores; history.last es el
// último estado conocido (punto de referencia para deshacer/rehacer).
const history = { last: null };

// La rejilla de tiempo: 'free' (ajuste en segundos) o una rejilla musical
// (beat, medio beat, dos beats o compás). Es estado compartido: lo usan la
// barra, el autoguardado y la biblioteca.
const beatState = { mode: 'free', tsig: '4/4' };

// Si la cámara sigue al cursor al reproducir. Es un objeto y no un booleano
// porque lo cambian dos sitios (el atajo F y la barra) y tiene que ser el
// mismo valor para los dos.
const seguimiento = { auto: true };

// Lo que la interfaz necesita saber de la app (y al revés). El gráfico avisa
// de que se ha seleccionado otro punto, y la interfaz rellena el campo de la
// cadencia con el valor de ese punto.
const chartHooks = { seleccion: null, cambio: null };

// Fuera de Electron (doble clic en index.html) el puente no existe y todo
// sigue igual: <input type="file"> y <a download>. Dentro, los diálogos son
// los del sistema y el proyecto se puede abrir o guardar desde el menú.
const desktop = typeof window !== 'undefined' ? window.cadence : null;
const enEscritorio = !!(desktop && desktop.enEscritorio);

const audio = new AudioEngine();
const chart = new IntensityChart(el.canvas, {
  onChange: (points, commit) => {
    if (commit) commitHistory();
    updateCounters();
    scheduleSave();
    reprogramarBpm(); // el BPM se mide en los puntos: al moverlos, se vuelve a medir
    chartHooks.cambio?.(); // la cadencia automática depende de la intensidad
  },
  onAdd: (p, i, desvio) =>
    setStatus(
      desvio
        ? `Punto en ${fmt(p.t)} · ${Math.round(p.i)}% (ajustado a la rejilla; Mayús para dejarlo donde hiciste clic)`
        : `Punto añadido en ${fmt(p.t)} · ${Math.round(p.i)}`
    ),
  onDelete: (p) => setStatus(`Punto borrado (${fmt(p.t)})`),
  onSelect: () => {
    updateCounters();
    chartHooks.seleccion?.();
    // En el móvil, tocar un punto abre el inspector con sus datos y su nota.
    if (enMovil && chart.selected >= 0) poneInspector(true);
  },
  onSeek: (t) => {
    // Solo hace seek en el audio si estamos dentro de su duración.
    // Si el usuario arrastra el minimap más allá del audio, actualiza la gráfica
    // pero no toca el reproductor (evita el clamp a audio.duration).
    if (audio.el && t <= audio.duration) audio.seek(t);
    chart.setPlayhead(t);
    updateReadout(t);
    el.timeReadout.textContent = `${fmt(t)} / ${fmt(audio.duration || chart.totalDuration)}`;
  },
  onHover: (t, v) => {
    if (!audio.isPlaying) updateReadout(t, v);
  },
  onView: () => {},
});

/* ------------------------------------------------------------------ */
/* carga de audio                                                       */
/* ------------------------------------------------------------------ */

/**
 * Token de la carga en curso.
 *
 * Si el usuario arrastra dos MP3 seguidos (o elige otro mientras se está
 * analysing the first one), el `await audio.load()` del primero puede terminar
 * DESPUÉS del segundo. Sin este token, la app se quedaba con el audio viejo
 * en pantalla mientras el pie decía que era el nuevo: la clase sonaba con una
 * canción y la montaña era de otra.
 */
let loadToken = 0;

async function loadFile(file) {
  if (!file) return false;
  const tok = ++loadToken;
  // Solo se admiten MP3, y comprobado por contenido: el `accept` del input no protege contra
  // arrastrar/pegar ni contra un .wav renombrado a .mp3. El vídeo exportado
  // incrusta el MP3 tal cual, así que cualquier otro formato acabaría en un MP4
  // larguísimo sin sonido (el rápido se rinde y la clase se graba en tiempo real).
  if (!(await isMp3File(file))) {
    const ext = (file.name.split('.').pop() || '').toUpperCase();
    setStatus(
      ext
        ? 'Solo se admiten ficheros MP3. Ese archivo es ' + ext + ': conviértelo con  ffmpeg -i tu-audio.' + ext.toLowerCase() + ' -b:a 192k clase.mp3'
        : 'Solo se admiten ficheros MP3',
      9000
    );
    aviso('Ese archivo no es un MP3. La app solo acepta MP3 (se comprueba por contenido).', 'error', 6000);
    if (el.fileInput) el.fileInput.value = ''; // permite reintentar con el mismo fichero
    return false;
  }
  if (tok !== loadToken) return false; // otra carga ha empezado mientras se comprobaba
  el.loadOverlay.hidden = false;
  el.dropOverlay.classList.add('is-hidden');
  el.loadTitle.textContent = 'Cargando audio⬦';
  el.loadSub.textContent = '0 %';
  const wasPlaying = audio.isPlaying;
  audio.pause();
  let ok = false;
  try {
    const info = await audio.load(file, (pct, label) => {
      if (tok !== loadToken) return;
      el.loadSub.textContent = `${pct} % · ${label}`;
    });
    if (tok !== loadToken) return false; // otra carga ha ganado: esta ya no vale
    audio.file = file;
    analyzeBpm(file);
    // La clase dura lo que dura la montaña. Si el audio es más corto, el gráfico manda:
    // si no, al avanzar manualmente más allá del final del MP3 el reproductor se
    // atasca y no avanza nada. El audio se acaba antes, pero la clase sigue.
    // OJO: no usar chart.totalDuration aquí. Sin duración devuelve los 45 min por
    // defecto, y así cualquier MP3 acababa en una clase de 45:00.
    //  · Si la clase tiene una duración fijada a propósito (ejemplo, plantilla,
    //    clase abierta), se respeta.
    //  · Si no (gráfica nueva), manda la montaña ya dibujada: su último punto.
    const finGrafica = chart.getPoints().reduce((m, p) => Math.max(m, p.t || 0), 0);
    const duracion = Math.max(chart.duration > 0 ? chart.duration : finGrafica, info.duration);
    chart.setDuration(duracion);
    el.durationBadge.textContent = fmt(duracion);
    el.fileBadge.textContent = file.name;
    el.fileBadge.title = file.name;
    el.dropOverlay.classList.add('is-hidden');
    setStatus(`Audio listo: ${file.name} (${(file.size / 1048576).toFixed(1)} MB)`);
    state.ready = true;
    ok = true;
    audio.startClock(clockTick);
    updateCounters();
    updateReadout(0);
    if (wasPlaying) audio.play();
    closeIntro();
    // Si la canción es más corta que la clase, la clase manda pero conviene avisar: si
    // no, el usuario ve 45:00 en el contador con una canción de 3 minutos. Va después
    // de closeIntro() porque ese pone su propio mensaje y lo pisaría.
    if (chart.totalDuration > info.duration + 1) {
      setStatus(
        `La clase dura ${fmt(chart.totalDuration)} pero el audio solo tiene ${fmt(info.duration)}: ` +
          'la música se acabará antes.',
        6000
      );
    }
  } catch (err) {
    console.error(err);
    if (tok === loadToken) {
      setStatus('Error: ' + (err?.message || err), 6000);
      aviso('No se pudo cargar el audio: ' + (err?.message || err), 'error', 6000);
    }
  } finally {
    // Solo el que sigue en curso cierra el overlay: si ha entrado otra carga,
    // el overlay que se cierra es el suyo.
    if (tok === loadToken) {
      el.loadOverlay.hidden = true;
      el.fileInput.value = '';
    }
  }
  return ok && tok === loadToken;
}

/* ------------------------------------------------------------------ */
/* transporte                                                           */
/* ------------------------------------------------------------------ */

audio.onTime = (t, d) => {
  updateReadout(t);
  if (seguimiento.auto && audio.isPlaying) {
    const v = chart.view;
    if (t < v.start + (v.end - v.start) * 0.05 || t > v.end - (v.end - v.start) * 0.12) {
      chart.panTo(t);
    }
  }
  el.timeReadout.textContent = `${fmt(t)} / ${fmt(d || chart.totalDuration)}`;
};
audio.onEnded = () => {
  setPlayButton(false);
  setStatus('Fin de la pista');
  // La clase ha terminado: se apunta en el historial de trabajo. Es lo que
  // espera el instructor (la clase ya está hecha) y lo que guardan las
  // herramientas grandes de indoor.
  registrarSesionActual(true);
};

function clockTick(time) {
  if (!audio.el) return; // sin audio no hay reloj real: el cursor lo fija la interacción
  chart.setPlayhead(time);
  updateReadout(time);
  if (seguimiento.auto && audio.isPlaying) {
    const v = chart.view;
    const vw = v.end - v.start;
    if (time < v.start + vw * 0.05 || time > v.end - vw * 0.12) chart.panTo(time);
  }
}

const PLAY_SVG = '<svg class="icon icon-sm" viewBox="0 0 24 24" aria-hidden="true"><polygon points="6,4 20,12 6,20" fill="currentColor" stroke="none"/></svg>';
const PAUSE_SVG = '<svg class="icon icon-sm" viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="4" width="4" height="16" fill="currentColor" stroke="none"/><rect x="14" y="4" width="4" height="16" fill="currentColor" stroke="none"/></svg>';

function setPlayButton(playing) {
  el.btnPlay.innerHTML = playing ? PAUSE_SVG : PLAY_SVG;
  el.btnPlay.classList.toggle('is-playing', playing);
  el.btnPlay.title = playing ? 'Pausar (Espacio)' : 'Reproducir (Espacio)';
  el.btnPlay.setAttribute('aria-label', playing ? 'Pausar' : 'Reproducir');
  setMusicPlaying(playing);
}

let manualBpmOffset = 0;

function updateInspector() {
  const pts = chart.getPoints();
  const sel = chart.selected >= 0 ? pts[chart.selected] : null;
  const ptBox = $x('#inspectorPoint');
  const sumBox = $x('#inspectorSummary');
  const titleEl = $x('#insPanelTitle');
  if (!ptBox || !sumBox || !titleEl) return;

  if (sel) {
    titleEl.textContent = 'Punto seleccionado';
    ptBox.hidden = false;
    sumBox.hidden = true;
    const z = zoneOf(sel.i);
    const res = sel.i < 20 ? 'Baja' : sel.i < 40 ? 'Media-baja' : sel.i < 60 ? 'Media' : sel.i < 80 ? 'Media-alta' : 'Alta';
    $x('#inspTime').textContent = fmt(sel.t);
    $x('#inspInt').textContent = `${Math.round(sel.i)}%`;
    $x('#inspZoneDot').style.background = z.color;
    $x('#inspZoneName').textContent = `${z.label} (${z.short}%)`;
    $x('#inspRes').textContent = res;
    return;
  }

  titleEl.textContent = 'Resumen de clase';
  ptBox.hidden = true;
  sumBox.hidden = false;
  const dur = audio.duration || chart.totalDuration || 0;
  const s = classStats(pts, dur, { step: state.shape === 'blocks' });
  $x('#inspSumDur').textContent = dur ? fmt(dur) : '0:00';
  $x('#inspSumAvg').textContent = pts.length && dur ? `${Math.round(s.intensity.avg)}%` : '—';
  const zWrap = $x('#inspSumZones');
  if (zWrap) {
    zWrap.textContent = '';
    for (const z of s.zones) {
      const pct = dur > 0 ? Math.round((z.seconds / dur) * 100) : 0;
      const row = document.createElement('div');
      row.className = 'insp-zrow';
      row.innerHTML = `<span class="insp-zname">${z.label}</span><span class="insp-zbar"><i style="width:${pct}%;background:${z.color}"></i></span><span class="insp-ztime">${fmt(z.seconds)}</span>`;
      zWrap.append(row);
    }
  }
}

function renderIntroContinueCard() {
  const seg = $x('#introSeguir');
  const newBtn = el.introNew;
  const hasPts = chart.getPoints().length > 0;
  if (seg) seg.hidden = !hasPts;
  if (newBtn) newBtn.classList.toggle('btn-primary', !hasPts);
  if (!hasPts || !seg) return;
  const nameEl = $x('#introContName');
  const metaEl = $x('#introContMeta');
  if (nameEl) nameEl.textContent = state.name || 'Clase sin título';
  const dur = audio.duration || chart.totalDuration || 0;
  if (metaEl) metaEl.textContent = `${fmt(dur)} · ${countLabel(chart.getPoints().length)}`;
  const cv = $x('#introMiniCv');
  if (cv) {
    const ctx2d = cv.getContext('2d');
    renderProfile(ctx2d, {
      width: cv.width,
      height: cv.height,
      plot: { left: 4, right: cv.width - 4, top: 6, bottom: cv.height - 6 },
      duration: Math.max(1, dur),
      points: chart.getPoints(),
      background: true,
      axis: false,
      zoneLabels: false,
      frame: false,
      pointRadius: 2,
      shape: state.shape,
    });
  }
}

function togglePlay() {
  if (!audio.el) {
    setStatus('Carga un MP3 para reproducir el audio', 3000);
    return;
  }
  const p = audio.toggle();
  setPlayButton(!!p);
}

let lastReadout = null;
function updateReadout(t, forced) {
  const time = t ?? audio.currentTime ?? 0;
  updateNoteNow(time);
  const has = chart.getPoints().length > 0;
  const v = forced != null ? forced : chart.valueAt(time);
  const z = zoneOf(v);
  const zone = has ? Math.min(5, Math.floor(v / 20) + 1) : '';
  const key = `${has}:${has ? Math.round(v) : ''}:${has ? zone : ''}`;
  if (key === lastReadout) return;
  lastReadout = key;
  el.intensityValue.textContent = has ? Math.round(v) : '—';
  el.intensityValue.style.color = has ? z.color : '';
  el.intensityZone.textContent = has ? `z${zone}` : 'sin puntos';
  el.intensityZone.style.color = has ? z.color : '';
}

/**
 * "13 puntos" o "13 bloques", según el perfil activo. En el perfil de bloques
 * los puntos son bloques de resistencia constante, y llamarlos puntos confunde.
 */
function countLabel(n) {
  const one = state.shape === 'blocks' ? 'bloque' : 'punto';
  return `${n} ${n === 1 ? one : one + 's'}`;
}

function updateCounters() {
  const n = chart.getPoints().length;
  el.pointsCount.textContent = countLabel(n);
  el.btnUndo.disabled = !state.undo.length;
  el.btnRedo.disabled = !state.redo.length;
  el.btnDelete.disabled = chart.selected < 0;
  const sel = chart.selected >= 0 ? chart.getPoints()[chart.selected] : null;
  el.pointNote.disabled = !sel;
  el.pointNote.placeholder = sel ? 'Nota de este punto⬦' : 'Selecciona un punto para anotarlo';
  if (document.activeElement !== el.pointNote) {
    el.pointNote.value = sel?.note || '';
  }
  const emptyCta = $x('#emptyCta');
  if (emptyCta) emptyCta.hidden = audio.duration > 0 || n > 0;
  updateInspector();
  updateReadout();
}

let lastNote = '\u0000';
/** Actualiza el badge "ahora estamos en⬦" según el segmento que toca el cursor. */
function updateNoteNow(t) {
  const note = noteAt(chart.getPoints(), t ?? audio.currentTime ?? 0);
  if (note === lastNote) return;
  lastNote = note;
  el.noteNow.hidden = !note;
  el.noteNow.textContent = note ? 'ahora: ' + note : '';
  el.noteNow.title = note ? `Segmento actual: ${note}` : '';
}

let statusTimer = 0;
function setStatus(msg, ms = 2600) {
  el.statusMsg.textContent = msg;
  clearTimeout(statusTimer);
  if (ms) statusTimer = setTimeout(() => (el.statusMsg.textContent = 'Listo'), ms);
}

/* ------------------------------------------------------------------ */
/* portada de inicio                                                    */
/* ------------------------------------------------------------------ */

function closeIntro() {
  // Si se estaba viendo "Mis clases", esa pantalla se aparta: si no, la portada se
  // abriría detrás de ella y no se vería.
  cerrarBiblioteca();
  el.intro.hidden = true;
  if (chart.getPoints().length) el.dropOverlay.classList.add('is-hidden');
  chart.fit();
  setStatus('Nueva gráfica lista');
}

/** Empieza desde cero: limpia la sesión restaurada, sin audio ni puntos. */
/** Lo que el usuario ha ido metiendo en el diálogo de nueva clase. */
const nueva = { archivo: null };
/** El MP3 que se está eligiendo va al diálogo y no a la sesión (ver pickNewMp3). */
let elegirParaDialogo = false;

function openNewDialog() {
  const dlg = $x('#newDialog');
  if (!dlg) return;
  // Se vacía al abrir: si se cerró sin crear nada, el siguiente intento no
  // hereda la canción ni el nombre del anterior.
  nueva.archivo = null;
  $x('#newName').value = '';
  $x('#newDesc').value = '';
  const info = $x('#newMp3Info');
  info.textContent = 'Sin canción todavía';
  info.classList.remove('cargada');
  if (!dlg.open) dlg.showModal();
  // El foco al nombre: es lo primero que hay que decidir y en el móvil abre
  // el teclado directamente.
  $x('#newName').focus();
}

/** Elige el MP3 dentro del diálogo, sin cerrar ni crear la clase todavía. */
function pickNewMp3() {
  elegirParaDialogo = true;
  if (enEscritorio) void abrirDesdeEscritorio();
  else el.fileInput.click();
}

/** El MP3 que llega del diálogo del sistema o del input, sin crear la clase. */
function setNewMp3(file) {
  elegirParaDialogo = false;
  nueva.archivo = file || null;
  const info = $x('#newMp3Info');
  if (info) {
    info.textContent = file ? file.name : 'Sin canción todavía';
    info.classList.toggle('cargada', !!file);
  }
}

/** Crea la clase de verdad. Si no hay canción ni nombre, se vuelve a la portada. */
async function createNewClass() {
  const dlg = $x('#newDialog');
  const nombre = $x('#newName').value.trim();
  const desc = $x('#newDesc').value.trim();

  // Sin canción y sin nombre no hay clase que crear: el usuario se ha
  // arrepentido, así que se cierra el diálogo y se vuelve a la portada sin
  // haber tocado nada.
  if (!nueva.archivo && !nombre) {
    dlg.close();
    showIntro();
    return;
  }

  dlg.close();
  resetSession();
  if (nombre) {
    state.name = nombre;
    el.className.value = nombre;
  }
  state.desc = desc;
  if (nueva.archivo) await loadFile(nueva.archivo);
  setStatus(
    desc ? `Clase creada · ${desc}` : 'Clase creada'
  );
}

/** Vuelve a mostrar la portada (abandono de la clase en curso, sin guardar nada). */
function showIntro() {
  cerrarBiblioteca();
  renderIntroContinueCard();
  el.intro.hidden = false;
  setStatus('');
}

/** Deja la sesión como al arrancar: sin audio, sin puntos y sin nombre puesto. */
function resetSession() {
  state.name = 'Clase sin título';
  state.classId = null;
  state.desc = '';
  state.snap = 10;
  el.className.value = state.name;
  setSnapChoice('10', '4/4');
  setShape('line', { announce: false });
  chart.setPoints([]);
  chart.setSelected(-1);
  chart.setDuration(0);
  el.durationBadge.textContent = fmt(0);
  el.fileBadge.textContent = 'sin audio';
  audio.pause();
  el.dropOverlay.classList.remove('is-hidden');
  el.dropOverlay.classList.remove('is-drag');
  closeIntro();
  commitHistory();
  updateCounters();
  scheduleSave();
}

function newGraph() {
  openNewDialog();
}

el.introNew.addEventListener('click', newGraph);

// Botones del diálogo "Nueva clase". Se enlazan al cargar porque el diálogo
// está en el HTML estático, pero el código va después de `newGraph`.
document.addEventListener('DOMContentLoaded', () => {
  const crear = () => {
    const b = $x('#newCreate');
    if (b && !b.dataset.on) {
      b.dataset.on = '1';
      b.addEventListener('click', () => void createNewClass());
    }
    const canc = $x('#newCancel');
    if (canc && !canc.dataset.on) {
      canc.dataset.on = '1';
      canc.addEventListener('click', () => {
        $x('#newDialog')?.close();
        showIntro();
      });
    }
    const mp3 = $x('#newMp3');
    if (mp3 && !mp3.dataset.on) {
      mp3.dataset.on = '1';
      mp3.addEventListener('click', pickNewMp3);
    }
  };
  crear();
  // Por si el DOMContentLoaded ya pasó (el script va al final del body).
  if (document.readyState !== 'loading') crear();
});
el.introLoad.addEventListener('click', () => {
  // En el escritorio el diálogo es el del sistema, no el input oculto.
  if (enEscritorio) void abrirDesdeEscritorio();
  else el.jsonInput.click();
});

/* ------------------------------------------------------------------ */
/* demo                                                                */
/* ------------------------------------------------------------------ */

const DEMO_DURATION = 45 * 60;
const DEMO_SHAPE = [
  [0, 30], [180, 45], [420, 70], [660, 85], [900, 55], [1140, 40], [1320, 62],
  [1500, 78], [1620, 90], [1740, 45], [1980, 35], [2160, 58], [2340, 74],
  [2460, 88], [2580, 40], [2700, 25],
];
function loadDemo() {
  chart.setDuration(DEMO_DURATION);
  el.durationBadge.textContent = fmt(DEMO_DURATION);
  el.fileBadge.textContent = 'perfil de ejemplo';
  const pts = DEMO_SHAPE.map(([t, i]) => ({ t, i }));
  chart.setPoints(pts);
  chart.setSelected(-1);
  el.dropOverlay.classList.add('is-hidden');
  setStatus('Perfil de ejemplo de 45 min cargado (sin audio)');
  commitHistory();
  updateCounters();
  scheduleSave();
}

/* ------------------------------------------------------------------ */
/* plantillas de clase                                                 */
/* ------------------------------------------------------------------ */

/**
 * Cablea el diálogo de plantillas: selector, duración, BPM y aplicar.
 * `generateTemplate()` es puro (templates.js), aquí solo se aplica el resultado
 * al gráfico con el mismo criterio que loadDemo().
 */
function initTemplates() {
  const sel = $x('#tplSel'), dur = $x('#tplDur'), bpm = $x('#tplBpm');
  const desc = $x('#tplDesc'), dlg = $x('#tplDialog'), btn = $x('#tplBtn');
  const paramsBox = $x('#tplParams');
  if (!sel || !dlg || !btn || sel.options.length) return; // ya montado

  for (const key of Object.keys(templates)) {
    const o = document.createElement('option');
    o.value = key;
    o.textContent = templates[key].name;
    sel.append(o);
  }

  // Los parámetros de cada plantilla (los segundos de trabajo, las
  // repeticiones...). Se dibujan según la plantilla elegida.
  const valores = {};
  function dibujaParams() {
    if (!paramsBox) return;
    const t = templates[sel.value] || templates.custom;
    paramsBox.textContent = '';
    const defs = t.params || [];
    for (const p of defs) {
      if (valores[p.key] === undefined) valores[p.key] = p.value;
      const label = document.createElement('label');
      label.className = 'field field-tpl';
      const span = document.createElement('span');
      span.className = 'field-label';
      span.textContent = p.label;
      const input = document.createElement('input');
      input.className = 'note-input';
      input.type = 'number';
      input.min = String(p.min);
      input.max = String(p.max);
      input.step = String(p.step);
      input.value = String(valores[p.key]);
      input.addEventListener('input', () => {
        valores[p.key] = Number(input.value) || 0;
        if (t.autoDuracion) dur.value = String(Math.round(duracionIntervalos(valores) / 60));
      });
      label.append(span, input);
      paramsBox.append(label);
    }
    paramsBox.hidden = !defs.length;
  }

  // La duración sigue a la plantilla, pero solo cuando cambia: si el usuario
  // la ajusta a mano y vuelve a abrir el diálogo, no se le pisa.
  let lastKey = null;
  const sync = () => {
    const t = templates[sel.value] || templates.custom;
    desc.textContent = `${t.desc} · esfuerzo ${t.kcal} · duración típica ${t.typical} min`;
    if (lastKey !== sel.value) {
      dur.value = String(t.typical);
      lastKey = sel.value;
    }
    dibujaParams();
    // Las plantillas que calculan su duración (los intervalos) mandan sobre el
    // campo de minutos: el instructor no tiene que hacer la cuenta.
    if (t.autoDuracion) dur.value = String(Math.round(duracionIntervalos(valores) / 60));
  };
  sel.addEventListener('change', sync);

  btn.addEventListener('click', () => { sync(); dlg.showModal(); });
  $x('#tplCancel').addEventListener('click', () => dlg.close());
  $x('#tplApply').addEventListener('click', () => {
    const key = sel.value;
    const t = templates[key] || templates.custom;
    const mins = clamp(Math.round(Number(dur.value) || t.typical), 5, 120);
    const secs = mins * 60;
    const b = clamp(Math.round(Number(bpm.value) || 0), 0, 200);
    const pts = generateTemplate(key, secs, b, valores);
    dlg.close();
    if (!pts || !pts.length) { setStatus('No se pudo generar esa plantilla', 3000); return; }

    if (!audio.duration) {                    // sin MP3 la escala la fija la plantilla
      chart.setDuration(secs);
      el.durationBadge.textContent = fmt(secs);
      el.dropOverlay.classList.add('is-hidden');
    }
    // en bloques la plantilla se lleva a los niveles de zona: una rampa continua
    // no tiene sentido si cada punto tiene que ser un bloque de resistencia
    const out = state.shape === 'blocks' ? pts.map((p) => ({ ...p, i: toBlockLevel(p.i) })) : pts;
    chart.setPoints(out);
    chart.setSelected(-1);
    chart.fit();
    if (!state.name || state.name === 'Clase sin título' || state.name === 'Clase nueva') {
      state.name = `${t.name} ${mins} min`;
      el.className.value = state.name;
    }
    setStatus(audio.duration > 0 && Math.abs(audio.duration - secs) > 30
      ? `Plantilla «${t.name}» aplicada sobre el audio cargado (no encaja con ${mins} min)`
      : `Plantilla «${t.name}» aplicada: ${countLabel(out.length)} · ${mins} min${b ? ` · snap a ${b} BPM` : ''}`);
    commitHistory();
    updateCounters();
    scheduleSave();
  });

  sync();
}

const pantalla = creaPantalla({
  chart,
  audio,
  state,
  $x,
  bpmAt,
  setStatus,
  togglePlay,
  setPlayButton,
  // La biblioteca aún no existe: se le pasa una flecha, que se resuelve
  // cuando se llama (que es cuando alguien vuelve desde "Mis clases").
  abrirBiblioteca: () => clases.abrirBiblioteca(),
});

/* ------------------------------------------------------------------ */
/* los módulos de la app                                               */
/* ------------------------------------------------------------------ */

/*
 * Lo que antes estaba dentro de este archivo, repartido en módulos que
 * reciben en `ctx` lo que necesitan del resto de la app, en vez de fiarse de
 * las variables sueltas que hay sueltas por aquí (el patrón que ya usaba
 * pantalla.js).
 *
 * Lo que se pasa como flecha (() => clases.algo) se resuelve cuando se
 * llama, no al crear. Eso es lo que permite que los módulos se cyclen entre
 * ellos sin que ninguno tenga que existir antes que el otro.
 */

const clases = creaClases({
  el, state, chart, audio, pantalla, beatState,
  setStatus, updateCounters, projectData, onImportJSON, onAbrirCadence, cerrarDialogos,
  initExtras,
  commitHistory: () => historial.commitHistory(),
  scheduleSave: () => historial.scheduleSave(),
  setShape: (...a) => ui.setShape(...a),
  setSnapChoice: (...a) => ui.setSnapChoice(...a),
});

const historial = creaHistorial({
  state, history, chart, el, beatState, audio,
  updateCounters, setStatus,
  libSaveCurrent: () => clases.guardarClaseActual(),
});

const video = creaVideoUi({
  el, state, chart, audio, pantalla, projectData, setStatus, closeIntro,
  loadFile, togglePlay, updateCounters, onAbrirCadence,
  commitHistory: () => historial.commitHistory(),
  scheduleSave: () => historial.scheduleSave(),
  setShape: (...a) => ui.setShape(...a),
  setSnapChoice: (...a) => ui.setSnapChoice(...a),
  abrirBiblioteca: () => clases.abrirBiblioteca(),
});

const ui = creaUi({
  el, state, chart, audio, pantalla, desktop, beatState, seguimiento, chartHooks,
  setStatus, updateCounters, updateReadout, updateNoteNow, projectData,
  onExportPNG, onExportJSON, onExportCadence, onImportJSON,
  loadFile, setNewMp3, esElegirParaDialogo: () => elegirParaDialogo, newGraph,
  irAPortada, cerrarDialogos, loadDemo, togglePlay, setPlayButton,
  commitHistory: () => historial.commitHistory(),
  setHistoryLast: (s) => { history.last = s; },
  undo: () => historial.undo(),
  redo: () => historial.redo(),
  scheduleSave: () => historial.scheduleSave(),
  snapshot: () => historial.snapshot(),
  cancelVideo: () => video.cancelVideo(),
  abrirBiblioteca: () => clases.abrirBiblioteca(),
});

// Lo que este archivo necesita de los módulos.
const { commitHistory, undo, redo, scheduleSave, snapshot } = historial;
const { setShape, setMode, setTools, setSnapChoice, abrirDesdeEscritorio } = ui;
const { openVideoDialog, beginVideoExport, cancelVideo, estado: estadoVideo } = video;
const {
  guardarClaseActual: libSaveCurrent,
  archivoABiblioteca,
  abrirBiblioteca,
  cerrarBiblioteca,
  bibliotecaAbierta,
  recogerClases,
  conectaBiblioteca,
  restauraClaseActual,
} = clases;

  async function onImportJSON(file) {
    if (!file) return;
    try {
      // Un .cadence es un ZIP; un proyecto es JSON. Se decide por los primeros
      // bytes y no por la extensión: el móvil entrega el nombre que sea y un
      // fichero con la extensión equivocada debe abrirse igual.
      if (await esZip(file)) await onAbrirCadence(file);
      else await aplicarProyecto(await file.text(), `Importado: ${file.name}`);
    } catch (err) {
      setStatus('Error al importar: ' + (err?.message || err), 5000);
    }
  }

  /**
   * Abre una clase `.cadence`: la montaña, las notas y el MP3, todo en un fichero.
   *
   * Si el ZIP trae audio, se carga y la clase se abre en pantalla completa ya
   * sonando: el caso de uso es "me mandan la clase, la pongo y a dar la clase".
   * Si no lo trae, se aplica solo la gráfica, como siempre.
   *
   * @param {File} file
   */
  async function onAbrirCadence(file) {
    setStatus('Abriendo la clase…');
    const zip = await abrirZip(file);
    if (!zip.entradas.some((e) => e.nombre === 'proyecto.json')) {
      throw new Error(`El fichero no es una clase de Cadence. Lleva: ${nombresZip(zip).join(', ')}.`);
    }
    const texto = await (await extraerEntrada(zip, 'proyecto.json')).text();
    const llevaAudio = zip.entradas.some((e) => e.nombre === 'audio.mp3');
    const totalMb = (file.size / (1 << 20)).toFixed(1);
    await aplicarProyecto(texto, `Clase abierta: ${totalMb} MB${llevaAudio ? ' con audio' : ' sin audio'}`);

    if (!llevaAudio) {
      setStatus('La clase no traía MP3: la gráfica está lista, pero sin sonido.', 5000);
      return;
    }
    // El MP3 sale del ZIP por trozos: son decenas de MB y conviene poder decir en
    // qué va, no dejar la app en silencio durante medio minuto.
    const audioBlob = await extraerEntrada(zip, 'audio.mp3', (hecho, total) => {
      if (total > 4 << 20) setStatus(`Sacando el audio… ${Math.round((hecho / total) * 100)} %`);
    });
    setStatus('Cargando el audio…');
    const cargado = await loadFile(new File([audioBlob], audioBlobName(zip, texto), { type: 'audio/mpeg' }));
    if (!cargado) return;
    await reproducirClase();
  }

  /** Nombre que se le pone al MP3: el del proyecto, para que se reconozca. */
  function audioBlobName(zip, textoProyecto) {
    try {
      return (parseProject(textoProyecto).fileName || 'audio.mp3').replace(/\.[^.]+$/, '') + '.mp3';
    } catch {
      return 'audio.mp3';
    }
  }

  /**
   * Abre la pantalla de reproducción a pantalla completa y empieza a sonar.
   * Se espera un poco a que la pantalla se dimensione antes de dibujar, que si no
   * el primer fotograma sale con el tamaño viejo y da un tirón visible.
   */
  async function reproducirClase() {
    pantalla.open();
    await new Promise((r) => setTimeout(r, 260));
    await togglePlay();
    setStatus('Reproduciendo la clase a pantalla completa');
  }

  /**
   * La pantalla de reproducción a pantalla completa. Vive en src/pantalla.js y
   * recibe aquí lo que necesita: si se rompe algo de ella, ese archivo está
   * aislado del resto del editor.
   */

  /**
   * Aplica un proyecto ya leído (JSON) al editor: puntos, notas, nombre, rejilla y
   * forma del perfil. Es lo que hay detrás tanto de "Importar" como de abrir un
   * `.cadence`, para que las dos puertas hagan exactamente lo mismo.
   *
   * @param {string} texto
   * @param {string} [aviso] lo que se dice al terminar
   * @returns {Promise<object>} el proyecto ya validado
   */
  async function aplicarProyecto(texto, aviso) {
    const data = parseProject(texto);
    state.name = data.name;
    state.desc = data.desc || '';
    el.className.value = data.name;
    setSnapChoice(data.snapMode !== 'free' ? data.snapMode : data.snap, data.tsig);
    setShape(data.shape, { announce: false });
    state.ftp = data.ftp || 0;
    const ftpInput = $x('#sumFtp');
    if (ftpInput) ftpInput.value = String(state.ftp);
    chart.setPoints(data.points);
    if (data.duration > 0 && !audio.duration) {
      chart.setDuration(data.duration);
      el.durationBadge.textContent = fmt(data.duration);
    }
    el.dropOverlay.classList.add('is-hidden');
    commitHistory();
    updateCounters();
    scheduleSave();
    closeIntro();
    setStatus(aviso || `Importado: ${data.points.length} puntos (${data.name})`);
    return data;
  }

  /* ------------------------------------------------------------------ */
/* exportación                                                          */
/* ------------------------------------------------------------------ */

function projectData() {
  return {
    name: state.name,
    // La clase dura lo que dura la montaña. El audio puede ser más corto (un MP3 de
    // 3 minutos para una clase de 45), pero el gráfico es lo que define la duración
    // de la clase. Si se guardara con la duración del audio, los puntos de más se
    // quedarían fuera del alcance del botón de siguiente punto y del reloj.
    duration: chart.totalDuration || audio.duration || 0,
    snap: state.snap,
    snapMode: beatState.mode,
    tsig: beatState.tsig,
    shape: state.shape,
    fileName: audio.fileName,
    desc: state.desc,
    ftp: state.ftp,
    points: chart.getPoints(),
  };
}

/** Exporta la gráfica como una imagen 1920×1080. */
async function onExportPNG() {
  const p = projectData();
  el.btnPng.disabled = true;
  setStatus('Generando PNG 1920×1080…');
  try {
    const { guardado } = await exportPNG(p);
    const donde = rutaVisible(guardado);
    if (guardado?.modo === 'cancelado') {
      setStatus('Exportación PNG cancelada', 4000);
    } else if (guardado?.modo === 'fallo') {
      setStatus('No se pudo guardar el PNG' + (guardado.error ? ': ' + guardado.error : ''), 7000);
      uiSound.error();
    } else if (donde) {
      setStatus('PNG guardado en ' + donde, 6000);
      aviso('PNG guardado en ' + donde, 'ok', 8000);
      uiSound.exportDone();
    } else {
      setStatus('PNG exportado: ' + fileBase(p.name) + '.png');
      uiSound.exportDone();
    }
  } catch (err) {
    setStatus('Error al exportar PNG: ' + err.message, 5000);
    uiSound.error();
  } finally {
    el.btnPng.disabled = false;
  }
}

/** Exporta el proyecto en JSON: la clase sin audio, la versión ligera. */
async function onExportJSON() {
  try {
    const guardado = await exportJSON(projectData());
    const donde = rutaVisible(guardado);
    if (guardado?.modo === 'cancelado') {
      setStatus('Exportación JSON cancelada', 4000);
      return;
    }
    if (guardado?.modo === 'fallo') {
      setStatus('No se pudo guardar el JSON' + (guardado.error ? ': ' + guardado.error : ''), 7000);
      uiSound.error();
      return;
    }
    setStatus(donde ? 'Proyecto JSON guardado en ' + donde : 'Proyecto JSON exportado', 6000);
    if (donde) aviso('Proyecto JSON guardado en ' + donde, 'ok', 8000);
    uiSound.save();
  } catch (err) {
    setStatus('No se pudo guardar el JSON: ' + (err?.message || err), 7000);
    uiSound.error();
  }
}

/**
 * Guarda la clase entera (montaña + notas + MP3) en un único fichero `.cadence`.
 *
 * Es el formato para llevarse la clase a otro sitio —al móvil, a otro portátil—
 * y que suene allí sin exportar nada ni necesitar internet. El MP3 entra tal cual
 * (sin recomprimir) para no perder calidad ni tardar una eternidad.
 */
async function onExportCadence() {
  const p = projectData();
  if (!chart.getPoints().length) {
    setStatus('La clase está vacía: dibuja algo antes de guardarla.', 4000);
    return;
  }
  el.btnCadence.disabled = true;
  try {
    // OJO: esta variable no puede llamarse `audio`. La constante se declara en su
    // propio ámbito y, mientras se inicializa, ese nombre ya está en uso: al poner
    // `audio.file` en la derecha se estaba leyendo la variable nueva, que todavía no
    // existe, y saltaba un ReferenceError ("Cannot access 'audio' before
    // initialization"). El botón no guardaba nada y solo se veía el aviso de error.
    const ficheroAudio = audio.file || null;
    if (ficheroAudio) setStatus('Empaquetando la clase con el audio…');
    else setStatus('Guardando la clase (sin audio: no has cargado ningún MP3)…', 4000);
    const blob = await buildCadence(p, ficheroAudio, (hecho, total) => {
      if (total > 1 << 20) setStatus(`Empaquetando… ${Math.round((hecho / total) * 100)} %`);
    });
    const nombre = nombreCadence(p.name);
    const guardado = await download(blob, nombre);
    if (guardado?.modo === 'cancelado') {
      setStatus('Guardado cancelado: la clase no se ha escrito', 4000);
      return;
    }
    if (guardado?.modo === 'fallo') {
      throw new Error(guardado.error || 'el sistema no ha dejado escribir el archivo');
    }
    // A la vez se deja una copia en la biblioteca de la app. Así "Mis clases" la
    // encuentra siempre y en todas las plataformas: en el móvil es la única manera
    // de volver a abrirla, porque el sistema no deja listar la carpeta de Descargas.
    const enBib = await archivoABiblioteca(nombre, blob, p, !!ficheroAudio);
    const donde = rutaVisible(guardado);
    setStatus(
      (donde
        ? `Clase guardada en ${donde}`
        : `Clase guardada: ${nombre}`) +
        (ficheroAudio ? ` · ${(blob.size / (1 << 20)).toFixed(1)} MB con audio` : ' · sin audio') +
        (enBib ? ' · en Mis clases' : ''),
      9000
    );
    if (donde) aviso(`Clase guardada en ${donde}`, 'ok', 10000);
    uiSound.save();
  } catch (err) {
    setStatus('No se pudo guardar la clase: ' + (err?.message || err), 6000);
    uiSound.error();
  } finally {
    el.btnCadence.disabled = false;
  }
}

/** Rellena el diálogo de resumen con las estadísticas de la clase actual. */
function renderSummary() {
  const dlg = $x("#sumDialog");
  if (!dlg) return null;
  const kg = clamp(Number($x("#sumWeight").value) || 70, 30, 200);
  const ftp = clamp(Number($x("#sumFtp")?.value) || 0, 0, 600);
  const s = classStats(chart.getPoints(), audio.duration || chart.totalDuration, {
    weightKg: kg,
    step: state.shape === 'blocks',
    ftp,
  });
  const set = (id, txt) => {
    const e = $x('#' + id);
    if (e) e.textContent = txt;
  };
  const bloques = state.shape === 'blocks';
  set('sumDur', s.duration ? fmt(s.duration) : '—');
  // el recuento y la nota hablan del perfil que está activo, no de la montaña
  set('sumPts', countLabel(s.segments));
  set('sumScale', bloques
    ? 'Cada bloque es un nivel constante; el reparto por zonas es el de la gráfica'
    : 'Intensidad de esfuerzo 0–100 (la misma de la montaña)');
  // puntos que se han quedado fuera del audio: hay que decirlo, porque el resumen
  // los excluye del máximo y del recuento
  if (s.dropped > 0) {
    set('sumOut', `${s.dropped} ${s.dropped === 1 ? 'punto fuera' : 'puntos fuera'} del audio (no se cuentan)`);
  } else {
    set('sumOut', '');
  }
  set('sumAvg', s.duration ? String(Math.round(s.intensity.avg)) : '—');
  set('sumMax', s.segments ? String(Math.round(s.max)) : '—');
  set('sumTss', String(Math.round(s.tss)));
  set('sumKcal', String(Math.round(s.kcal)));
  set('sumDiff', s.duration ? `${s.difficulty}` : '—');
  set('sumMed', s.duration ? String(Math.round(s.intensity.median)) : '—');
  const dEl = $x('#sumDiff');
  if (dEl) dEl.title = `Puntuación de dificultad ${s.diffScore}/10 (media ${Math.round(s.intensity.avg)}, variación ±${Math.round(s.intensity.std)})`;
  set('sumVariation', s.duration ? `±${Math.round(s.intensity.std)}` : '—');
  // Con el FTP puesto, la intensidad se lee como porcentaje del FTP: es la
  // medida con la que trabaja un instructor de verdad.
  const notaFtp = $x('#sumFtpNota');
  if (ftp > 0) {
    const pct = Math.round(s.ifMedio * 100);
    const w = Math.round(s.vatiosMedios);
    if (notaFtp) {
      notaFtp.textContent =
        `Con tu FTP de ${ftp} W, esta clase es de media el ${pct} % del FTP (≈${w} W) ` +
        `y la carga es ${Math.round(s.tssFtp)} TSS.`;
    }
    const kpis = $x('#sumKpisFtp');
    if (kpis) {
      kpis.textContent = '';
      const pares = [
        ['% del FTP', `${pct} %`],
        ['TSS con FTP', String(Math.round(s.tssFtp))],
        ['watios medios', `${w} W`],
      ];
      for (const [etiqueta, valor] of pares) {
        const d = document.createElement('div');
        d.className = 'sum-kpi';
        const b = document.createElement('b');
        b.textContent = valor;
        const sp = document.createElement('span');
        sp.textContent = etiqueta;
        d.append(b, sp);
        kpis.append(d);
      }
    }
  } else {
    if (notaFtp) notaFtp.textContent = '';
    const kpis = $x('#sumKpisFtp');
    if (kpis) kpis.textContent = '';
  }
  const box = $x('#sumZones');
  box.textContent = '';
  for (const z of s.zones) {
    const row = document.createElement('div');
    row.className = 'sum-row';
    const dot = document.createElement('span');
    dot.className = 'sum-dot';
    dot.style.background = z.color;
    const name = document.createElement('span');
    name.className = 'sum-name';
    name.textContent = z.label;
    const bar = document.createElement('span');
    bar.className = 'sum-bar';
    const fill = document.createElement('i');
    fill.style.width = `${Math.max(z.pct, z.seconds > 0 ? 1.5 : 0).toFixed(1)}%`;
    fill.style.background = z.color;
    bar.append(fill);
    const time = document.createElement('span');
    time.className = 'sum-time';
    time.textContent = z.seconds >= 1 ? fmt(z.seconds) : '—';
    const pct = document.createElement('span');
    pct.className = 'sum-pct';
    pct.textContent = `${Math.round(z.pct)} %`;
    row.append(dot, name, bar, time, pct);
    box.append(row);
  }
  return s;
}

function openSummary() {
  renderSummary();
  const dlg = $x("#sumDialog");
  if (!dlg) { initExtras(); } // ensure dialogs exist
  const dlg2 = $x("#sumDialog");
  if (dlg2 && !dlg2.open) dlg2.showModal();
}


/* ------------------------------------------------------------------ */
function cerrarDialogos() {
  for (const d of document.querySelectorAll('dialog[open]')) d.close();
}

/** Vuelve a la portada desde el editor. El trabajo se queda guardado. */
function irAPortada() {
  cerrarDialogos();
  audio.pause();
  setPlayButton(false);
  if (chart.getPoints().length || state.classId) libSaveCurrent();
  renderIntroContinueCard();
  el.intro.hidden = false;
}

/**
 * Botón "atrás" de Android: retrocede un paso (pantalla completa → Mis clases o
 * editor → portada) y solo cierra la app desde la portada. Devuelve si lo ha
 * gestionado; si no, mobile.js deja que la app se cierre.
 */
function pasoAtras() {
  if (pantalla.estaAbierta()) { pantalla.close(); return true; }
  const abierto = document.querySelector('dialog[open]');
  if (abierto) { abierto.close(); return true; }
  if (bibliotecaAbierta()) { cerrarBiblioteca(); return true; }
  if (el.intro.hidden) { irAPortada(); return true; }
  return false;
}

/* ---- detector de BPM solo en los puntos (automático, en segundo plano) ---- */

// El audio decodificado a mono 8 kHz se guarda: el detector solo mira el trozo que
// hay alrededor de cada punto, pero_decodeAudioData de una canción entera es lo que
// tarda, y eso solo hay que pagarlo una vez (al cargar el MP3). Añadir o mover un
// punto vuelve a medir, pero ya sobre las muestras en memoria.
let bpmAudio = null;   // {muestras, fs}
let bpmEspera = 0;     // temporizador del re-análisis con rebote

async function analyzeBpm(file) {
  const tok = ++bpmTrack.token;
  bpmTrack.v = null; bpmTrack.busy = true;
  try {
    // La detección vive en src/bpm.js (detectarBpm) para poder probarla sin
    // navegador. Aquí solo se decodifica el audio y se le pasa.
    const ab = await new OfflineAudioContext(1, 1, 8000).decodeAudioData(await file.arrayBuffer()); // mono 8 kHz
    if (tok !== bpmTrack.token) return;
    bpmAudio = { muestras: ab.getChannelData(0), fs: ab.sampleRate };
    // Con las mismas muestras se ve cómo de fuerte suena la música en cada
    // momento: sirve para diseñar la clase encima del mix.
    chart.setEnergia(calculaEnvolvente(bpmAudio.muestras, bpmAudio.fs));
    await medirBpm();
  } catch (err) {
    console.warn('BPM no disponible', err);
    if (tok === bpmTrack.token) setStatus('No se pudo analizar el BPM de este audio', 4000);
  } finally {
    if (tok === bpmTrack.token) bpmTrack.busy = false;
  }
}

/**
 * Vuelve a medir el BPM de los puntos actuales.
 *
 * Solo mide el audio que hay alrededor de cada punto: un punto se pone cuando
 * cambia el ritmo o el esfuerzo, y es justo donde la rejilla tiene que caer bien.
 * Entre dos puntos no se detecta nada.
 */
async function medirBpm() {
  if (!bpmAudio) return;
  const tok = ++bpmTrack.token;
  bpmTrack.busy = true;
  try {
    await yieldUI();
    const anclas = chart.getPoints().map((p) => p.t);
    const { v, global, fuera } = detectarBpm(bpmAudio.muestras, bpmAudio.fs, { anclas });
    if (tok !== bpmTrack.token) return;
    bpmTrack.v = v;
    bpmTrack.global = Math.round(global);
    const medidos = v.filter((x) => x > 0);
    if (!anclas.length) {
      // Todavía no hay puntos: no hay dónde poner la rejilla.
      setStatus(
        global
          ? `BPM del audio: ${Math.round(global)} · añade un punto para colocar la rejilla`
          : 'Añade un punto para detectar el BPM',
        5000
      );
    } else if (!medidos.length) {
      // Hay puntos pero ninguno cae donde hay canción. Es el caso normal de una
      // clase de 45 min con un mix de 8, o de un MP3 que se acaba antes que la
      // clase: no es que falle el detector, es que no hay audio ahí. Decirlo así
      // evita que el aviso parezca un fallo cuando la rejilla funciona bien en
      // todos los puntos que sí tienen canción debajo.
      const dur = audio.duration || 0;
      setStatus(
        `No hay canción en esos puntos: el audio dura ${fmt(dur)} y los puntos están fuera`,
        6000
      );
    } else if (fuera > 0) {
      // Parte de los puntos sí tienen canción y parte no: se informa de ambos.
      const mn = Math.min(...medidos), mx = Math.max(...medidos);
      setStatus(
        `BPM en los puntos: ${mn === mx ? mn : mn + '–' + mx} · ${fuera} punto(s) fuera del audio (${fmt(audio.duration)})`,
        6000
      );
    } else {
      const mn = Math.min(...medidos), mx = Math.max(...medidos);
      setStatus(
        mn === mx
          ? `BPM en los puntos: ${mn}`
          : `BPM en los puntos: ${mn}–${mx} (cambia de un tramo a otro)`,
        5000
      );
    }
    // el análisis tarda: al terminar, la rejilla musical ya puede activarse
    if (beatState.mode !== 'free') { chart.setBeat({ mode: beatState.mode, tsig: beatState.tsig, bpmAt }); }
  } catch (err) {
    console.warn('BPM no disponible', err);
    if (tok === bpmTrack.token) setStatus('No se pudo analizar el BPM de este audio', 4000);
  } finally {
    if (tok === bpmTrack.token) bpmTrack.busy = false;
  }
}

/**
 * Vuelve a medir cuando cambian los puntos, con rebote.
 *
 * Arrastrar un punto dispara `onChange` en cada píxel: sin rebote se mediría
 * cientos de veces seguidas. 700 ms es lo que tarda una persona en dejar de
 * arrastrar y mirar si la rejilla ha caído donde toca.
 */
function reprogramarBpm() {
  if (!bpmAudio) return;
  clearTimeout(bpmEspera);
  bpmEspera = setTimeout(() => void medirBpm(), 700);
}

/* ------------------------------------------------------------------ */
/* perfil automático desde la música                                    */
/* ------------------------------------------------------------------ */

/**
 * Espera a que la música esté analizada (energía y BPM).
 *
 * El análisis del audio va en segundo plano: si el instructor pulsa «Auto»
 * nada más cargar el MP3, la envolvente todavía no está y el perfil saldría
 * vacío. Aquí se espera a que termine (o a que se detalle que no hay audio
 * analizable) en vez de decirle que no.
 *
 * @param {number} [timeoutMs=20000]
 * @returns {Promise<boolean>} si hay envolvente
 */
async function esperaEnergia(timeoutMs = 20000) {
  if (chart.energia) return true;
  if (!audio.duration) return false;
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    await new Promise((r) => setTimeout(r, 120));
    if (chart.energia) return true;
    if (!bpmTrack.busy) return false; // el análisis terminó sin envolvente
  }
  return false;
}

/**
 * El botón "Auto": genera la montaña con la energía real del MP3 cargado.
 *
 * Es la diferencia frente a las herramientas que solo offertec plantillas
 * fijas: la clase se diseña **encima del mix**, no sobre un lienzo en blanco.
 */
function initAuto() {
  const dlg = $x('#autoDialog');
  const btn = $x('#btnAuto');
  if (!dlg || !btn) return;
  const nota = $x('#autoNota');
  const desc = $x('#autoDesc');

  btn.addEventListener('click', async () => {
    // Si la música se está analizando todavía, se espera: el perfil sale
    // mejor que un aviso de que no hay audio.
    if (!chart.energia && audio.duration) {
      setStatus('Analizando la música…');
      await esperaEnergia();
    }
    const env = chart.energia;
    $x('#autoApply').disabled = !env;
    if (env) {
      const r = resumenEnergia(env);
      nota.textContent =
        `Audio analizado: energía media ${Math.round(r.media * 100)} % y el momento más fuerte cae en ${fmt(r.picoEn)}. ` +
        (r.huecos.length
          ? `Se han detectado ${r.huecos.length} ${r.huecos.length === 1 ? 'hueco' : 'huecos'} de silencio: se pondrán a nivel bajo, que es donde cabe un descanso.`
          : 'No hay huecos de silencio: la música suena del principio al final.');
      desc.textContent = 'El perfil usa pocos puntos (solo los cambios que importan) y los puedes ajustar a mano después.';
    } else {
      nota.textContent =
        'Necesitas un MP3 cargado: el perfil se genera analizando la energía real de la música. Sin audio, usa Plantillas.';
      desc.textContent = '';
    }
    dlg.showModal();
  });

  $x('#autoCancel').addEventListener('click', () => dlg.close());
  $x('#autoApply').addEventListener('click', () => {
    const env = chart.energia;
    if (!env) {
      aviso('Carga un MP3 para generar el perfil desde la música', 'aviso', 4000);
      return;
    }
    const min = clamp(Number($x('#autoMin').value) || 0, 0, 100);
    const max = clamp(Number($x('#autoMax').value) || 100, 0, 100);
    if (max <= min) {
      aviso('La intensidad máxima tiene que ser mayor que la mínima', 'aviso', 4000);
      return;
    }
    const paso = clamp(Number($x('#autoPaso').value) || 10, 2, 60);
    const suavizar = clamp(Number($x('#autoSuav').value) || 0, 0, 20);
    const gamma = clamp(Number($x('#autoGamma').value) || 1, 0.3, 3);
    const dur = Math.max(audio.duration || 0, chart.totalDuration || 0);
    if (!dur) {
      aviso('No hay duración: carga el MP3 antes de generar el perfil', 'aviso', 4000);
      return;
    }
    const bloques = state.shape === 'blocks';
    const pts = perfilDesdeEnergia(env, dur, { min, max, paso, suavizar, gamma, bloques });
    if (!pts.length) {
      aviso('No se ha podido analizar la música', 'error', 5000);
      return;
    }
    commitHistory();
    chart.setPoints(pts);
    chart.setSelected(-1);
    chart.fit();
    updateCounters();
    scheduleSave();
    dlg.close();
    const texto = describeAuto(env, pts, { min, max });
    setStatus('Perfil automático desde la música · ' + texto, 6000);
    aviso(`Perfil generado desde la música · ${pts.length} puntos`, 'ok', 4000);
  });
}

/* ------------------------------------------------------------------ */
/* historial de clases impartidas                                        */
/* ------------------------------------------------------------------ */

/** Las clases registradas, de más reciente a más antigua. */
let sesiones = [];

/**
 * Carga el historial del almacenamiento (con respaldo en IndexedDB).
 * @returns {Promise<object[]>}
 */
async function cargaSesiones() {
  const texto = await leeCombo(SESIONES_KEY);
  try {
    sesiones = normalizaSesiones(texto ? JSON.parse(texto) : []);
  } catch {
    sesiones = [];
  }
  return sesiones;
}

/** Guarda el historial. */
function guardaSesiones() {
  guardaCombo(SESIONES_KEY, JSON.stringify(sesiones));
}

/** El peso que el instructor ha puesto en el resumen (para las calorías). */
function pesoGuardado() {
  try {
    return clamp(Number(localStorage.getItem('spinning.designer.weight')) || 70, 30, 200);
  } catch {
    return 70;
  }
}

/**
 * Apunta la clase actual en el historial.
 *
 * El `id` lleva un cubo de 10 minutos: si se registra dos veces la misma
 * clase (por ejemplo, al terminar la música y otra vez a mano) la segunda
 * replaces the first en vez de duplicar la entrada.
 *
 * @param {boolean} [silencioso] no mostrar aviso (registro automático)
 * @returns {object|null} la sesión registrada
 */
function registrarSesionActual(silencioso = false) {
  const pts = chart.getPoints();
  if (!pts.length) {
    if (!silencioso) aviso('No hay ninguna clase que registrar', 'aviso', 3500);
    return null;
  }
  const dur = audio.duration || chart.totalDuration || 0;
  if (dur < 60) {
    if (!silencioso) aviso('La clase es demasiado corta para registrarse (mínimo 1 minuto)', 'aviso', 4000);
    return null;
  }
  const stats = classStats(pts, dur, { weightKg: pesoGuardado(), step: state.shape === 'blocks' });
  const nombre = state.name || 'Clase sin título';
  const cubo = Math.floor(Date.now() / 600000);
  const sesion = {
    id: `auto-${nombre}-${cubo}`,
    nombre,
    duracion: Math.round(stats.duration),
    avg: Math.round(stats.intensity.avg),
    max: Math.round(stats.max),
    tss: Math.round(stats.tss),
    kcal: Math.round(stats.kcal),
    fecha: new Date().toISOString(),
  };
  sesiones = agregaSesion(sesiones, sesion);
  guardaSesiones();
  if (!silencioso) {
    renderHistorial();
    aviso(
      `Clase registrada · ${Math.round(sesion.duracion / 60)} min · ${sesion.tss} TSS · ${sesion.kcal} kcal`,
      'ok',
      4200
    );
    setStatus('Clase apuntada en el historial');
  }
  return sesion;
}

/** Dibuja el panel de historial. */
function renderHistorial() {
  const frase = $x('#histFrase');
  const kpis = $x('#histKpis');
  const barras = $x('#histBarras');
  const lista = $x('#histLista');
  if (!kpis || !frase) return;

  frase.textContent = fraseCarga(sesiones);
  const t = totalesSesiones(sesiones);
  const r = rachaSesiones(sesiones);

  kpis.textContent = '';
  const items = [
    ['clases', String(t.sesiones)],
    ['minutos', String(t.minutos)],
    ['TSS', String(t.tss)],
    ['kcal', String(t.kcal)],
    ['racha', `${r.actual} d`],
    ['mejor racha', `${r.mejor} d`],
  ];
  for (const [label, valor] of items) {
    const d = document.createElement('div');
    d.className = 'sum-kpi';
    const b = document.createElement('b');
    b.textContent = valor;
    const s = document.createElement('span');
    s.textContent = label;
    d.append(b, s);
    kpis.append(d);
  }

  // Una barra por semana: minutos hechos en los últimos 8 lunes.
  const semanas = resumenSemanal(sesiones, 8);
  const maxMin = Math.max(1, ...semanas.map((s) => s.minutos));
  barras.textContent = '';
  for (const s of semanas) {
    const col = document.createElement('div');
    col.className = 'hist-col';
    const track = document.createElement('div');
    track.className = 'hist-track';
    track.title = `${s.etiqueta}: ${s.sesiones} clases · ${s.minutos} min · ${s.tss} TSS`;
    const fill = document.createElement('i');
    fill.style.height = `${Math.max(s.minutos ? 4 : 0, (s.minutos / maxMin) * 100)}%`;
    track.append(fill);
    const val = document.createElement('small');
    val.className = 'hist-val';
    val.textContent = s.minutos ? `${s.minutos}′` : '';
    const lab = document.createElement('span');
    lab.className = 'hist-lab';
    lab.textContent = s.etiqueta;
    col.append(track, val, lab);
    barras.append(col);
  }

  lista.textContent = '';
  if (!sesiones.length) {
    const p = document.createElement('p');
    p.className = 'hist-vacio';
    p.textContent =
      'Todavía no hay clases registradas. Cuando termine la música, Cadence apunta aquí lo que has hecho.';
    lista.append(p);
    return;
  }
  for (const s of sesiones.slice(0, 40)) {
    const row = document.createElement('div');
    row.className = 'hist-row';
    const main = document.createElement('div');
    main.className = 'hist-main';
    const b = document.createElement('b');
    b.textContent = s.nombre;
    const meta = document.createElement('small');
    const d = new Date(s.fecha);
    meta.textContent =
      `${d.toLocaleDateString('es-ES', { day: '2-digit', month: 'short' })} · ` +
      `${Math.round(s.duracion / 60)} min · media ${s.avg} % · ${s.tss} TSS · ${s.kcal} kcal`;
    main.append(b, meta);
    const del = document.createElement('button');
    del.className = 'hist-del';
    del.type = 'button';
    del.title = 'Borrar esta entrada';
    del.setAttribute('aria-label', `Borrar ${s.nombre} del historial`);
    del.textContent = '×';
    del.addEventListener('click', () => {
      sesiones = quitaSesion(sesiones, s.id);
      guardaSesiones();
      renderHistorial();
    });
    row.append(main, del);
    lista.append(row);
  }
}

/** Abre el panel de historial. */
async function abrirHistorial() {
  await cargaSesiones();
  renderHistorial();
  const dlg = $x('#histDialog');
  if (dlg && !dlg.open) dlg.showModal();
}

/** Cablea el botón y el diálogo del historial. */
function initHistorial() {
  const dlg = $x('#histDialog');
  const btn = $x('#btnHistorial');
  if (!dlg || !btn) return;
  btn.addEventListener('click', () => void abrirHistorial());
  $x('#histClose').addEventListener('click', () => dlg.close());
  $x('#histRegistrar').addEventListener('click', () => registrarSesionActual());
  $x('#histBorrar').addEventListener('click', () => {
    if (!sesiones.length) return;
    if (!confirm('¿Borrar todo el historial de clases?')) return;
    sesiones = [];
    guardaSesiones();
    renderHistorial();
    aviso('Historial vaciado', 'ok');
  });
}

/**
 * Abre o cierra el inspector. En el móvil es una hoja inferior: el botón de la
 * barra de transporte lo abre y la cruz (o el mismo botón) lo cierra. Abrir el
 * inspector cierra el panel de herramientas, porque los dos salen de abajo.
 */
function poneInspector(abierto) {
  const panel = $x('#inspectorPanel');
  if (!panel) return;
  panel.classList.toggle('is-collapsed', !abierto);
  $x('#btnInspector')?.setAttribute('aria-pressed', String(abierto));
  $x('#btnInspectorFoot')?.setAttribute('aria-pressed', String(abierto));
  if (abierto && enMovil) {
    document.body.classList.remove('tools-abierto');
    const sb = $x('#sheetBackdrop');
    if (sb) sb.hidden = true;
  }
  chart._resize();
}

function initExtras() {
  // La biblioteca se pinta cuando el usuario la abre, y en file:// el primer
  // acceso al almacenamiento tarda: se pide ahora, en segundo plano, para que
  // la lista esté lista cuando la abra.
  preparaAlmacen();
  // El PC publica su biblioteca en la wifi para que el móvil pueda traérsela
  // sin cables. En el navegador y en la APK no hay puente y no hace nada.
  if (enEscritorio) void publicarBibliotecaEnRed();
  document.body.insertAdjacentHTML('beforeend', `
<dialog id="libDialog" class="modal modal-biblioteca"><h2 class="modal-title">Clases en diseño</h2>
<p class="modal-note">Estas se guardan solas en este navegador mientras diseñas (puntos, notas y nombre del MP3; el audio hay que volver a cargarlo). Las clases con música están en <b>Mis clases</b>.</p>
<div id="libList"></div><div class="modal-actions"><button id="libNew" class="btn btn-primary" type="button">+ Nueva clase</button><button id="libClose" class="btn" type="button">Cerrar</button></div></dialog>
<div id="instr" hidden>
 <div class="ins-panel">
  <div class="ins-tile" id="insTileInt">
   <div class="ins-lab"><span>Zona</span></div>
   <div class="ins-val"><span id="insNow">—</span><small class="ins-ud">%</small></div>
  </div>
  <div class="ins-tile" id="insTileCad">
   <div class="ins-lab"><span>Cadencia</span></div>
   <div class="ins-val"><span id="insCad">-</span><small class="ins-ud">rpm</small></div>
  </div>
  <div class="ins-tile">
   <div class="ins-lab">Resistencia</div>
   <div class="ins-val" id="insZone">—</div>
  </div>
  <div class="ins-tile" id="insMetodo">
   <div class="ins-lab"><span id="insNota">Cambio</span><span id="insNext" class="ins-sig"></span></div>
   <div class="ins-val" id="insCount">—</div>
  </div>
  <div class="ins-tile">
   <div class="ins-lab">Descanso</div>
   <div class="ins-val" id="insQuedan">—</div>
  </div>
 </div>
 <div class="ins-graf">
  <canvas id="insCv"></canvas>
  <div class="ins-corner">
   <button id="insExit" class="ins-boton" type="button" title="Volver (Esc)" aria-label="Volver">
    <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>
   </button>
   <button id="insSiguiente" class="ins-boton" type="button" title="Saltar al siguiente punto (N)" aria-label="Saltar al siguiente punto">Siguiente</button>
   <button id="insGirar" class="ins-boton" type="button" hidden title="Girar la pantalla" aria-label="Girar la pantalla"></button>
  </div>
  <div class="ins-aviso" id="insAviso"></div>
 </div>
 <div class="ins-times">
  <span id="insTimeLeft">0:00</span>
  <span id="insTimeRight">0:00</span>
 </div>
</div>
<dialog id="sumDialog" class="modal">
<h2 class="modal-title">Resumen de la clase</h2>
<p class="modal-note"><span id="sumDur">—</span> · <span id="sumPts">0 puntos</span> · <span id="sumScale">Intensidad de esfuerzo 0–100 (la misma de la montaña)</span></p>
<p class="modal-note modal-warn" id="sumOut"></p>
<div class="sum-grid">
 <div class="sum-kpi sum-kpi-text"><b id="sumDiff">—</b><span>dificultad</span></div>
 <div class="sum-kpi"><b id="sumAvg">—</b><span>media</span></div>
 <div class="sum-kpi"><b id="sumMed">—</b><span>mediana</span></div>
 <div class="sum-kpi"><b id="sumVariation">—</b><span>variación</span></div>
 <div class="sum-kpi"><b id="sumMax">—</b><span>máximo</span></div>
 <div class="sum-kpi"><b id="sumTss">0</b><span>TSS estimado</span></div>
 <div class="sum-kpi"><b id="sumKcal">0</b><span>kcal estimadas</span></div>
</div>
<div class="sum-grid sum-grid-ftp" id="sumKpisFtp"></div>
<div id="sumZones" class="sum-zones"></div>
<div class="sum-pesos">
 <label class="field field-weight"><span class="field-label">Peso (kg)</span>
  <input id="sumWeight" class="note-input" type="number" min="30" max="200" step="1" value="70" />
 </label>
 <label class="field field-weight"><span class="field-label">FTP (W)</span>
  <input id="sumFtp" class="note-input" type="number" min="50" max="600" step="1" value="0" placeholder="opcional" />
 </label>
</div>
<p class="modal-note" id="sumFtpNota"></p>
<p class="modal-note">Estimaciones: TSS = horas × intensidad media (escala TrainingPeals) y kcal = MET × 3,5 × kg (MET de 3,5 a 12 según la intensidad). Son orientativas, no medidas.</p>
<div class="modal-actions"><button id="sumClose" class="btn" type="button">Cerrar</button></div>
</dialog>`);
  $x("#sumClose").onclick = () => $x("#sumDialog").close();
  $x("#btnSummary").onclick = openSummary;
  try {
    const savedW = localStorage.getItem('spinning.designer.weight');
    if (savedW) $x("#sumWeight").value = savedW;
  } catch { /* sin espacio */ }
  $x("#sumWeight").addEventListener('input', () => {
    try { localStorage.setItem('spinning.designer.weight', $x("#sumWeight").value); } catch { /* sin espacio */ }
    renderSummary();
  });
  // El FTP del instructor: se recuerda entre sesiones y viaja con la clase.
  try {
    const savedFtp = localStorage.getItem('spinning.designer.ftp');
    if (savedFtp) {
      state.ftp = clamp(Number(savedFtp) || 0, 0, 600);
      $x("#sumFtp").value = String(state.ftp);
    }
  } catch { /* sin espacio */ }
  $x("#sumFtp").addEventListener('input', () => {
    state.ftp = clamp(Number($x("#sumFtp").value) || 0, 0, 600);
    try { localStorage.setItem('spinning.designer.ftp', String(state.ftp)); } catch { /* sin espacio */ }
    renderSummary();
  });
  const chip = $x('#bpmNow');
  const bpmReadout = $x('#bpmManualReadout');
  setInterval(() => {
    const rawB = audio.el ? bpmAt(audio.currentTime) : 0;
    const b = rawB ? clamp(rawB + manualBpmOffset, 40, 220) : (manualBpmOffset ? clamp(120 + manualBpmOffset, 40, 220) : 0);
    const t = bpmTrack.busy && audio.el ? 'analizando…' : b ? `${b} BPM` : '';
    if (chip && chip.textContent !== t) chip.textContent = t;
    if (bpmReadout) {
      const m = b ? `${b} BPM` : '— BPM';
      if (bpmReadout.textContent !== m) bpmReadout.textContent = m;
    }
  }, 300);

  // Menús desplegables (Exportar, Más, Música y plantillas)
  const dropdowns = [
    [$x('#btnExportMenu'), $x('#exportMenu')],
    [$x('#btnMoreMenu'), $x('#moreMenu')],
    [$x('#btnMusicMenu'), $x('#musicMenu')],
  ].filter(([b, m]) => b && m);
  const menuBackdrop = $x('#menuBackdrop');
  const closeMenus = () => {
    for (const [b, m] of dropdowns) {
      m.hidden = true;
      b.setAttribute('aria-expanded', 'false');
    }
    if (menuBackdrop) menuBackdrop.hidden = true;
  };
  for (const [b, m] of dropdowns) {
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = m.hidden;
      closeMenus();
      m.hidden = !willOpen;
      b.setAttribute('aria-expanded', String(willOpen));
      if (menuBackdrop) menuBackdrop.hidden = !willOpen;
    });
    m.addEventListener('click', () => closeMenus());
  }
  menuBackdrop?.addEventListener('click', closeMenus);
  document.addEventListener('click', closeMenus);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeMenus();
    if (!el.intro.hidden) {
      const path = $x('.intro-mountain-path');
      if (path) path.style.animation = 'none';
    }
  });

  // Inspector colapsable + botón central Cargar MP3 + BPM manual
  const inspectorPanel = $x('#inspectorPanel');
  $x('#btnInspector')?.addEventListener('click', () => {
    poneInspector(inspectorPanel?.classList.contains('is-collapsed'));
  });
  $x('#btnInspectorFoot')?.addEventListener('click', () => {
    poneInspector(inspectorPanel?.classList.contains('is-collapsed'));
  });
  $x('#inspClose')?.addEventListener('click', () => poneInspector(false));
  if (enMovil) poneInspector(false);
  $x('#inspDeleteBtn')?.addEventListener('click', () => el.btnDelete.click());
  $x('#emptyLoadBtn')?.addEventListener('click', () => el.btnLoad.click());
  $x('#btnBpmDown')?.addEventListener('click', () => { manualBpmOffset = clamp(manualBpmOffset - 1, -60, 60); uiSound.toggle(); });
  $x('#btnBpmUp')?.addEventListener('click', () => { manualBpmOffset = clamp(manualBpmOffset + 1, -60, 60); uiSound.toggle(); });

  // Preferencias (sonido, volumen, metrónomo, movimiento, tema)
  const p = getPrefs();
  if (p.reducedMotion) document.documentElement.classList.add('reduce-motion');
  const savedTheme = localStorage.getItem('cadence.theme.v1') || 'dark';
  if (savedTheme === 'light') document.documentElement.setAttribute('data-theme', 'light');
  $x('#btnPrefs')?.addEventListener('click', () => {
    const cur = getPrefs();
    $x('#prefSound').checked = cur.soundEnabled;
    $x('#prefVol').value = String(Math.round(cur.soundVolume * 100));
    $x('#prefDragSound').checked = cur.dragSound;
    $x('#prefMetronome').checked = cur.metronome;
    $x('#prefMotion').checked = cur.reducedMotion;
    $x('#prefTheme').value = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
    $x('#prefsDialog').showModal();
  });
  $x('#prefSound')?.addEventListener('change', (e) => setPrefs({ soundEnabled: e.target.checked }));
  $x('#prefVol')?.addEventListener('input', (e) => setPrefs({ soundVolume: Number(e.target.value) / 100 }));
  $x('#prefDragSound')?.addEventListener('change', (e) => setPrefs({ dragSound: e.target.checked }));
  $x('#prefMetronome')?.addEventListener('change', (e) => setPrefs({ metronome: e.target.checked }));
  $x('#prefMotion')?.addEventListener('change', (e) => setPrefs({ reducedMotion: e.target.checked }));
  $x('#prefTheme')?.addEventListener('change', (e) => {
    const t = e.target.value;
    if (t === 'light') document.documentElement.setAttribute('data-theme', 'light');
    else document.documentElement.removeAttribute('data-theme');
    try { localStorage.setItem('cadence.theme.v1', t); } catch { /* sin espacio */ }
  });
  $x('#prefsClose')?.addEventListener('click', () => $x('#prefsDialog').close());
  // La biblioteca ("Mis clases") se cablea en clases-ui.js: aquí solo se le
  // dice que lo haga, cuando ya existen los diálogos que crea initExtras.
  conectaBiblioteca();
  $x("#btnHome").onclick = irAPortada;
  $x("#introSeguir").onclick = () => closeIntro();
  void manejarAtras(pasoAtras);
  $x("#btnInstr").onclick = () => pantalla.open();
  $x("#insExit").onclick = (e) => { e.stopPropagation(); pantalla.close(); };
  $x("#insGirar").onclick = (e) => { e.stopPropagation(); pantalla.girar(); };
  $x("#insSiguiente").onclick = (e) => { e.stopPropagation(); pantalla.siguientePunto(); };
  // Un solo gesto en toda la pantalla: si la información está escondida, aparece;
  // si ya se ve, pausa o reanuda. Los botones de la esquina hacen lo suyo, y con
  // stopPropagation para que el gesto no los mezcle.
  $x("#instr").addEventListener('click', pantalla.alAbrir);
  initTemplates();
  initAuto();
  initHistorial();
  window.addEventListener('keydown', pantalla.alPulsarTecla, true);
  document.addEventListener('fullscreenchange', () => { if (pantalla.estaAbierta() && !document.fullscreenElement) pantalla.close(); });
  // Recupera la clase en la que se estaba trabajando (la biblioteca sabe
  // cuál es: clases-ui.js).
  restauraClaseActual();
}

function boot() {
  // Antes de nada, el guardián de errores: si algo falla más adelante, el
  // usuario lo ve y no se queda con la app en un estado raro y sin explicación.
  vigilaErrores((msg) => aviso(msg, 'error', 7000));

  // La portada se enseña desde el primer momento (ya viene en el HTML).
  el.intro.hidden = false;

  // El proyecto se recupera de forma síncrona (el localStorage), que es lo que
  // había siempre. Si ahí no está —porque el navegador lo tiene bloqueado o
  // el usuario lo ha limpiado— se pregunta al respaldo (IndexedDB) más tarde,
  // sin bloquear el arranque.
  const saved = loadProject();
  if (saved) {
    state.name = saved.name;
    state.desc = saved.desc || '';
    el.className.value = saved.name;
    setSnapChoice(saved.snapMode !== 'free' ? saved.snapMode : saved.snap, saved.tsig);
    setShape(saved.shape, { announce: false });
    state.ftp = saved.ftp || 0;
    chart.setPoints(saved.points);
    if (saved.duration > 0) {
      chart.setDuration(saved.duration);
      el.durationBadge.textContent = fmt(saved.duration);
    } else {
      // Proyecto guardado sin duración explícita: asegurar que la vista cubra los 45 min por defecto
      chart.fit();
    }
  } else {
    setSnapChoice(state.snap, beatState.tsig);
    setShape('line', { announce: false });
    chart.setDuration(0);
  }
  renderIntroContinueCard();
  el.durationBadge.textContent = fmt(chart.totalDuration);
  el.fileBadge.textContent = saved?.fileName || 'sin audio';
  setMode('edit');
  updateCounters();
  history.last = snapshot(); // base para el deshacer
  historial.restaurarHistorial();
  audio.startClock(clockTick);

  // Respaldo: si el localStorage no tenía nada, se mira en IndexedDB. Solo se
  // aplica si el usuario no ha empezado a trabajar mientras tanto: su clase
  // manda sobre lo que hubiera guardado.
  void loadProjectSeguro().then((respaldo) => {
    if (!respaldo) return;
    if (chart.getPoints().length || state.classId) return;
    state.name = respaldo.name;
    state.desc = respaldo.desc || '';
    el.className.value = respaldo.name;
    setSnapChoice(respaldo.snapMode !== 'free' ? respaldo.snapMode : respaldo.snap, respaldo.tsig);
    setShape(respaldo.shape, { announce: false });
    state.ftp = respaldo.ftp || 0;
    chart.setPoints(respaldo.points);
    if (respaldo.duration > 0) {
      chart.setDuration(respaldo.duration);
      el.durationBadge.textContent = fmt(respaldo.duration);
    }
    renderIntroContinueCard();
    el.fileBadge.textContent = respaldo.fileName || 'sin audio';
    updateCounters();
    // La clase del respaldo no es la que había al arrancar: un historial de la
    // otra clase no tendría sentido aquí. Se limpia y se prueba el suyo.
    state.undo.length = 0;
    state.redo.length = 0;
    history.last = snapshot();
    historial.restaurarHistorial();
  });

  window.addEventListener('beforeunload', () => {
    historial.flushHistorial();
    saveProject({
      name: state.name,
      duration: chart.duration, // la real, no los 45 min por defecto (ver scheduleSave)
      snap: state.snap,
      snapMode: beatState.mode,
      tsig: beatState.tsig,
      shape: state.shape,
      fileName: audio.fileName,
      desc: state.desc,
      ftp: state.ftp,
      points: chart.getPoints(),
    });
    if (state.classId || chart.getPoints().length) libSaveCurrent();
  });
}

boot();
initExtras();

// exportado para depuración y pruebas automatizadas en el navegador
window.__spinning = {
  state,
  audio,
  chart,
  loadDemo,
  loadFile,
  onImportJSON,
  buildProject,
  buildCadence,
  parseProject,
  loadProjectSeguro,
  openInstr: pantalla.open,
  closeInstr: pantalla.close,
  insSiguientePunto: pantalla.siguientePunto,
  listarBiblioteca,
  /* El tiempo que ve la pantalla de reproducción. Con audio cargado es el del
     elemento; sin él, un reloj propio. Lo necesitan las pruebas para comprobar
     los saltos sin depender de que haya un MP3 cargado. */
  tiempoPantalla: pantalla.tiempo,
  exportPNG,
  projectData,
  commitHistory: () => historial.commitHistory(),
  saveProject,
  loadProject,
  intensityAt,
  clamp,
  noteAt,
  newGraph,
  closeIntro,
  updateCounters,
  renderSummary,
  renderPNGCanvas,
  intro: () => ({ open: !el.intro.hidden }),
  bpmAt: (t) => bpmAt(t),
  medirBpm: () => medirBpm(),
  templates,
  generateTemplate,
  getSnapInterval,
  classStats,
  analyzeBpm,
  bpmTrack,
  videoExport: {
    pickRecorderType,
    drawExportFrame,
    begin: beginVideoExport,
    cancel: cancelVideo,
    state: estadoVideo,
  },
};
