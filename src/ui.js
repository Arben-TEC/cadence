// src/ui.js — el cableado de la interfaz.
//
// Los botones, los campos, los atajos de teclado y el arrastrar y soltar. No
// tiene lógica de negocio: llama a lo que le pasa el resto de la app.
//
// Antes vivía dentro de main.js, que tenía ya casi tres mil líneas. Aquí
// recibe en `ctx` lo que necesita del resto de la app, en vez de fiarse de
// las variables sueltas que hay sueltas por aquel archivo.

import { fmt, clamp, nextChange, toBlockLevel, smoothPoints, noteAt, cadenciaPorDefecto, CADENCIA_MIN, CADENCIA_MAX } from './utils.js';
import { getSnapInterval } from './beatsnap.js';
import {
  buildProject, fileBase, normalizeSnapMode, normalizeShape, normalizeTsig, SNAP_MODES,
} from './export.js';
import { bpmAt } from './bpm.js';
import { enMovil } from './mobile.js';
import { $ } from './dom.js';
import { uiSound } from './sound.js';

/**
 * Conecta la interfaz.
 * @param {Object} ctx lo que necesita del resto de la app (lo pone main.js):
 *   el, state, chart, audio, pantalla, desktop, beatState, seguimiento,
 *   setStatus, updateCounters, updateReadout, updateNoteNow, projectData,
 *   onExportPNG, onExportJSON, onExportCadence, onImportJSON,
 *   abrirDesdeEscritorio, loadFile, setNewMp3, esElegirParaDialogo, newGraph,
 *   irAPortada, cerrarDialogos, loadDemo, togglePlay, onSmooth, setPlayButton,
 *   commitHistory, undo, redo, scheduleSave, snapshot,
 *   cancelVideo, abrirBiblioteca.
 * @returns {Object} setShape, setMode, setTools, setSnapChoice
 */
export function creaUi(ctx) {
  const {
    el, state, chart, audio, pantalla, desktop, beatState, seguimiento,
    setStatus, updateCounters, updateReadout, updateNoteNow, projectData,
    onExportPNG, onExportJSON, onExportCadence, onImportJSON,
    loadFile, setNewMp3, esElegirParaDialogo, newGraph,
    irAPortada, cerrarDialogos, loadDemo, togglePlay, setPlayButton,
    commitHistory, undo, redo, scheduleSave, snapshot, setHistoryLast,
    cancelVideo, abrirBiblioteca, chartHooks,
  } = ctx;

  // El programa de escritorio se avisa por el puente (window.cadence); en el
  // navegador no existe y todo va por el <input type="file">.
  const enEscritorio = !!(desktop && desktop.enEscritorio);

  /* eventos de UI                                                        */
  /* ------------------------------------------------------------------ */

  /**
   * Abre el selector de MP3. Es el mismo camino que el botón "Cargar MP3",
   * extraído para que "Nueva gráfica" pueda lanzar el diálogo sin duplicar el
   * `if (enEscritorio)`.
   */
  function pedirMP3() {
    // Sin argumento: abrirDesdeEscritorio abre el diálogo del sistema, y luego
    // decide por la extensión si el fichero es MP3 o un proyecto.
    if (enEscritorio) void abrirDesdeEscritorio();
    else el.fileInput.click();
  }

  el.btnLoad.addEventListener('click', pedirMP3);
  el.fileInput.addEventListener('change', (e) => {
    const f = e.target.files?.[0];
    e.target.value = ''; // permite elegir el mismo fichero otra vez
    if (esElegirParaDialogo()) {
      // El MP3 se eligió desde el diálogo "Nueva clase": solo se guarda aquí,
      // la clase se crea al pulsar "Crear clase".
      setNewMp3(f);
      return;
    }
    loadFile(f);
  });
  el.btnDemo.addEventListener('click', loadDemo);

  el.btnPlay.addEventListener('click', togglePlay);
  el.btnBack.addEventListener('click', () => {
    const t = audio.currentTime - 10;
    audio.seek(t);
    updateReadout(t);
  });
  el.btnFwd.addEventListener('click', () => {
    const t = audio.currentTime + 10;
    audio.seek(t);
    updateReadout(t);
  });

  el.btnUndo.addEventListener('click', undo);
  el.btnRedo.addEventListener('click', redo);
  el.btnDelete.addEventListener('click', () => {
    chart.deleteSelected();
    updateCounters();
  });
  el.btnSmooth.addEventListener('click', onSmooth);

  /** Suaviza la montaña: cada punto se acerca a la media de sus vecinos. */
  function onSmooth() {
    const pts = chart.getPoints();
    if (pts.length < 3) {
      setStatus('Necesitas al menos 3 puntos para suavizar', 3000);
      return;
    }
    const next = smoothPoints(pts, 0.6);
    const delta = next.reduce((s, p, k) => s + Math.abs(p.i - pts[k].i), 0) / next.length;
    chart.setPoints(next);
    commitHistory();
    scheduleSave();
    updateCounters();
    setStatus(`Montaña suavizada (±${delta.toFixed(1)} puntos de media). Repite para suavizar más`, 4000);
  }

  el.btnClear.addEventListener('click', () => {
    if (!chart.getPoints().length) return;
    if (!confirm('¿Vaciar todos los puntos de intensidad?')) return;
    commitHistory();
    chart.setPoints([]);
    chart.setSelected(-1);
    updateCounters();
    scheduleSave();
    setStatus('Perfil vaciado');
  });

  /* nota del punto seleccionado: se aplica en vivo y entra al historial al
     soltar el campo (change), así cada edición ocupa un solo paso de deshacer */
  el.pointNote.addEventListener('input', () => {
    if (chart.selected < 0) return;
    chart.setNote(chart.selected, el.pointNote.value);
    scheduleSave();
    updateNoteNow(audio.currentTime);
  });
  el.pointNote.addEventListener('change', () => {
    if (chart.selected < 0) return;
    chart.setNote(chart.selected, el.pointNote.value);
    commitHistory();
    updateCounters();
  });

  /* ---------- cadencia objetivo del punto (rpm) ----------
   *
   * La intensidad (0-100) es un abstracto; el instructor piensa en
   * revoluciones por minuto. Cada punto puede llevar su cadencia: si no lleva
   * ninguna, se usa la que corresponde a su intensidad (con BPM, la mitad del
   * tempo; sin él, 70 en calor y 104 en máximo). El campo se deja vacío y el texto de ayuda dice
   * cuál sería.
   */
  function actualizaCampoCadencia() {
    const idx = chart.selected;
    const p = idx >= 0 ? chart.getPoints()[idx] : null;
    if (!p) {
      el.pointCad.value = '';
      el.pointCad.placeholder = 'auto';
      el.pointCad.disabled = true;
      return;
    }
    el.pointCad.disabled = false;
    el.pointCad.value = p.c ? String(p.c) : '';
    el.pointCad.placeholder = String(cadenciaPorDefecto(p.i, bpmAt(audio.currentTime)));
  }

  el.pointCad.addEventListener('input', () => {
    if (chart.selected < 0) return;
    chart.setCadencia(chart.selected, Number(el.pointCad.value) || 0);
    scheduleSave();
  });
  el.pointCad.addEventListener('change', () => {
    if (chart.selected < 0) return;
    chart.setCadencia(chart.selected, Number(el.pointCad.value) || 0);
    commitHistory();
    updateCounters();
    actualizaCampoCadencia();
  });
  // Al seleccionar otro punto, el campo cambia (o se vacía). Y al cambiar los
  // puntos, porque la cadencia automática sale de su intensidad.
  chartHooks.seleccion = actualizaCampoCadencia;
  chartHooks.cambio = actualizaCampoCadencia;
  actualizaCampoCadencia();

  /* ------------------------------------------------------------------ */
  /* rejilla de tiempo: un solo selector (segundos o rejilla musical)      */
  /* ------------------------------------------------------------------ */

  /**
   * Un selector, no dos: "Libre / 5 s / 10 s / Beat / ½ Beat / 2 Beats / Compás".
   * Antes había un <select> de segundos y otro de snap musical, y ambos tenían
   * su propia opción "libre", así que no se sabía si eran uno o dos ajustes.
   *
   * Internamente sigue siendo lo mismo: `state.snap` en segundos cuando el valor
   * es numérico, y `beatState.mode` para la rejilla musical.
   */
  
  const SNAP_UNITS = { compas: 'compás', beat: 'beat', half_beat: '½ beat', '2_beat': '2 beats' };

  /** El valor del selector que corresponde al estado actual. */
  function snapChoice() {
    return beatState.mode !== 'free' ? beatState.mode : String(state.snap);
  }

  /** Texto del estado del ajuste, para el pie y los avisos. */
  function snapStatus() {
    if (beatState.mode !== 'free') {
      const bpm = bpmAt(audio.currentTime);
      const unit = SNAP_UNITS[beatState.mode] || 'compás';
      return bpm
        ? `Ajuste a ${unit} (${beatState.tsig} · ${bpm} BPM)`
        : `Ajuste a ${unit} (${beatState.tsig}); necesita un MP3 cargado para detectar el BPM`;
    }
    return state.snap ? `Ajuste de tiempo: ${state.snap} s` : 'Ajuste libre';
  }

  /**
   * Manda el estado al gráfico y a los selectores. El compás solo se muestra
   * cuando la rejilla activa es el compás: en las otras no cambia nada.
   * `bpmAt` permite que el BPM varíe por tramo de la canción.
   */
  function applySnapUi() {
    el.snapSelect.value = snapChoice();
    el.tsigSel.value = beatState.tsig;
    el.tsigField.hidden = beatState.mode !== 'compas';
    chart.setSnap(state.snap);
    chart.setBeat({ mode: beatState.mode, tsig: beatState.tsig, bpmAt });
    setStatus(snapStatus());
  }

  /** Aplica un valor del selector: numérico = segundos, texto = rejilla musical. */
  function setSnapChoice(value, tsig) {
    const v = String(value);
    if (SNAP_MODES.includes(v) && v !== 'free') {
      beatState.mode = normalizeSnapMode(v);
    } else {
      state.snap = Number(v) || 0;
      beatState.mode = 'free';
    }
    if (tsig != null) beatState.tsig = normalizeTsig(tsig);
    applySnapUi();
  }

  el.snapSelect.addEventListener('change', (e) => {
    setSnapChoice(e.target.value);
    scheduleSave();
  });
  el.tsigSel.addEventListener('change', () => {
    setSnapChoice(snapChoice(), el.tsigSel.value);
    scheduleSave();
  });

  function setMode(mode) {
    state.mode = mode;
    chart.setMode(mode);
    el.modeEdit.classList.toggle('is-active', mode === 'edit');
    el.modeSeek.classList.toggle('is-active', mode === 'seek');
  }
  el.modeEdit.addEventListener('click', () => { setMode('edit'); uiSound.toggle(); });
  el.modeSeek.addEventListener('click', () => { setMode('seek'); uiSound.toggle(); });

  /* ------------------------------------------------------------------ */
  /* panel de herramientas (solo en la APK del móvil)                    */
  /* ------------------------------------------------------------------ */

  // En el móvil la barra de herramientas no cabe en una línea: se muestra lo
  // esencial y el resto sube en un panel. Es una decisión de la APK, no del ancho
  // de la ventana: en el navegador y en el programa de escritorio la barra es
  // siempre la de siempre, con todos los controles a la vista. Por eso el cableado
  // va dentro de `if (enMovil)` y no depende del CSS.

  /** Abre o cierra el panel de herramientas. */
  function setTools(abierto) {
    document.body.classList.toggle('tools-abierto', abierto);
    el.btnTools?.setAttribute('aria-expanded', abierto ? 'true' : 'false');
    if (el.sheetBackdrop) el.sheetBackdrop.hidden = !abierto;
  }

  if (enMovil && el.btnTools) {
    el.btnTools.addEventListener('click', () => setTools(!document.body.classList.contains('tools-abierto')));
    el.sheetBackdrop?.addEventListener('click', () => setTools(false));
    el.btnToolsClose?.addEventListener('click', () => setTools(false));
    // Pulsar una acción dentro del panel lo cierra: es lo que se espera de un
    // panel de este tipo, y evita tener que cerrarlo a mano entre acción y acción.
    el.toolbar.addEventListener('click', (e) => {
      if (!document.body.classList.contains('tools-abierto')) return;
      if (e.target.closest('.btn') && !e.target.closest('#btnTools')) setTools(false);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && document.body.classList.contains('tools-abierto')) setTools(false);
    });
  }

  /* ------------------------------------------------------------------ */
  /* tipo de perfil: montaña (rampa) o bloques (escalón)                */
  /* ------------------------------------------------------------------ */

  /**
   * Los mismos puntos se pueden leer de dos formas, sin duplicar el proyecto:
   *  · `line`   — la montaña de siempre: entre dos puntos la intensidad va
   *    interpolada, así que las subidas y bajadas son rampas.
   *  · `blocks` — cada punto es un bloque de resistencia constante hasta el
   *    siguiente, y el nivel cae en los bordes de zona (0/20/40/60/80/100).
   *    Es lo que piensa un instructor: "40 s a Ritmo, 20 s a Intenso".
   *
   * Cambiar de uno a otro no altera los datos, solo cómo se leen y cómo se
   * ajustan: en bloques el arrastre y las flechas saltan de nivel en nivel.
   */
  function setShape(shape, { announce = true } = {}) {
    state.shape = normalizeShape(shape);
    chart.setShape(state.shape);
    el.shapeLine.classList.toggle('is-active', state.shape === 'line');
    el.shapeBlocks.classList.toggle('is-active', state.shape === 'blocks');
    if (announce) {
      uiSound.toggle();
      setStatus(
        state.shape === 'blocks'
          ? 'Perfil por bloques: cada punto es un nivel constante. Se arrastra por zonas'
          : 'Perfil de montaña: la intensidad es continua entre puntos'
      );
    }
    updateCounters();
  }
  el.shapeLine.addEventListener('click', () => setShape('line'));
  el.shapeBlocks.addEventListener('click', () => setShape('blocks'));

  el.btnZoomIn.addEventListener('click', () => chart.zoom(1 / 1.5));
  el.btnZoomOut.addEventListener('click', () => chart.zoom(1.5));
  el.btnFit.addEventListener('click', () => {
    chart.fit();
    setStatus('Vista completa');
  });


  el.btnPng.addEventListener('click', onExportPNG);
  el.btnJson.addEventListener('click', onExportJSON);
  el.btnCadence.addEventListener('click', () => void onExportCadence());
  el.btnImport.addEventListener('click', () => {
    if (enEscritorio) void abrirDesdeEscritorio();
    else el.jsonInput.click();
  });
  el.jsonInput.addEventListener('change', (e) => {
    onImportJSON(e.target.files?.[0]);
    e.target.value = '';
  });

  el.className.addEventListener('input', (e) => {
    state.name = e.target.value;
    scheduleSave();
  });

  /* ------------------------------------------------------------------ */
  /* integración con el escritorio (Electron)                             */
  /* ------------------------------------------------------------------ */

  // El puente del escritorio (window.cadence) lo declara main.js: fuera de
  // Electron (doble clic en index.html) no existe y todo sigue igual:
  // <input type="file"> y <a download>. Dentro, los diálogos son los del
  // sistema y el proyecto se puede abrir o guardar desde el menú.

  /**
   * Lee del disco un fichero ya autorizado por el usuario como si fuera el File
   * que daría el <input>. Va por el puente del escritorio y no por una URL: una
   * ruta de Windows no se puede meter en una URL y el proceso principal es quien
   * decide si el fichero se puede leer.
   * @param {string} ruta
   * @returns {Promise<File>}
   */
  async function fileFromPath(ruta) {
    const bytes = await desktop.leerArchivo(ruta);
    if (!bytes || !bytes.length) throw new Error('No se pudo leer ' + ruta);
    return new File([bytes], ruta.split(/[\\/]/).pop(), { type: '' });
  }

  /**
   * Abre un proyecto o un MP3. Sin ruta, pregunta con el diálogo del sistema.
   * @param {string|{path: string}} [que] fichero ya elegido (menú o doble clic)
   */
  async function abrirDesdeEscritorio(que) {
    if (!enEscritorio) return;
    try {
      const res = typeof que === 'string' ? { path: que } : await desktop.abrirArchivo();
      if (!res || !res.path) return;
      if (esElegirParaDialogo()) {
        // Venía del diálogo "Nueva clase": el fichero solo se anota ahí, la
        // clase se crea cuando el usuario pulse "Crear clase".
        setNewMp3(await fileFromPath(res.path));
        return;
      }
      const esAudio = res.kind === 'audio' || /\.mp3$/i.test(res.path);
      const file = await fileFromPath(res.path);
      if (esAudio) await loadFile(file);
      else await onImportJSON(file);
    } catch (err) {
      setStatus('No se pudo abrir el archivo: ' + (err?.message || err), 7000);
    }
  }

  if (enEscritorio) {
    // El menú de la app y el doble clic en el icono llegan por aquí.
    desktop.onAbrir((que) => void abrirDesdeEscritorio(que));
    // Ctrl+S / "Guardar proyecto": el proceso principal pregunta dónde y escribe.
    desktop.onGuardar(async () => {
      try {
        const contenido = JSON.stringify(buildProject(projectData()), null, 2);
        const ruta = await desktop.guardarProyecto(fileBase(state.name) || 'clase-cadence', contenido);
        if (ruta) setStatus('Proyecto guardado en ' + ruta);
      } catch (err) {
        setStatus('No se pudo guardar: ' + (err?.message || err), 7000);
      }
    });
    // Ctrl+Shift+S / "Guardar clase completa": el .cadence con la montaña, las
    // notas y el MP3 dentro, que es lo que se lleva el instructor a la sala.
    desktop.onGuardarClase?.(() => void onExportCadence());
    // Las descargas (PNG, JSON, clase .cadence) las guarda el proceso principal, que
    // pone el diálogo del sistema. Al terminar avisa de dónde han quedado: sin esto
    // el usuario no tiene forma de saber si se ha escrito el archivo.
    desktop.onGuardado?.((ruta) => setStatus('Guardado en ' + ruta, 5000));
  }

  /* arrastrar y soltar */
  let dragDepth = 0;
  ['dragenter', 'dragover'].forEach((ev) =>
    el.stage.addEventListener(ev, (e) => {
      e.preventDefault();
      if (ev === 'dragenter') dragDepth++;
      el.dropOverlay.classList.add('is-drag');
      el.dropOverlay.classList.remove('is-hidden');
    })
  );
  el.stage.addEventListener('dragleave', (e) => {
    e.preventDefault();
    if (--dragDepth <= 0) {
      dragDepth = 0;
      el.dropOverlay.classList.remove('is-drag');
      el.dropOverlay.classList.add('is-hidden');
    }
  });
  el.stage.addEventListener('drop', (e) => {
    e.preventDefault();
    dragDepth = 0;
    el.dropOverlay.classList.remove('is-drag');
    el.dropOverlay.classList.add('is-hidden');
    const f = e.dataTransfer?.files?.[0];
    if (f) loadFile(f);
  });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => e.preventDefault());
  window.addEventListener('paste', (e) => {
    const f = [...(e.clipboardData?.files || [])][0];
    if (f) loadFile(f);
  });

  /* edición por teclado: con un punto seleccionado, las flechas lo mueven
     (una ráfaga de pulsaciones cuenta como un solo paso de deshacer) */
  let kbEditAt = 0;
  function editSelectedKey(e) {
    if (state.mode !== 'edit' || chart.selected < 0) return false;
    const s = e.shiftKey ? 5 : 1;
    const dI = e.key === 'ArrowUp' ? s : e.key === 'ArrowDown' ? -s : 0;
    // el tiempo lo mide el chart: con rejilla musical el paso es su intervalo
    const dT = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!dI && !dT) return false;
    e.preventDefault();
    const idx = chart.selected;

    // Con Alt, las flechas cambian la cadencia (rpm) en vez de la intensidad.
    if (e.altKey) {
      const punto = chart.getPoints()[idx];
      const actual = punto.c || cadenciaPorDefecto(punto.i, bpmAt(audio.currentTime));
      const nueva = Math.min(CADENCIA_MAX, Math.max(CADENCIA_MIN, actual + dI));
      chart.setCadencia(idx, nueva);
      if (performance.now() - kbEditAt > 700) commitHistory();
      else setHistoryLast(snapshot());
      kbEditAt = performance.now();
      actualizaCampoCadencia();
      setStatus(`Cadencia: ${nueva} rpm`, 1500);
      return true;
    }

    if (!chart.nudgeSelected(dT, dI, s)) {
      setStatus('Ese punto ya está en el límite', 1800);
      return true;
    }
    if (performance.now() - kbEditAt > 700) commitHistory();
    else setHistoryLast(snapshot());
    kbEditAt = performance.now();
    const p = chart.getPoints()[idx];
    setStatus(`Punto ${idx + 1}/${chart.getPoints().length}: ${Math.round(p.i)} % · ${fmt(p.t)}`, 1800);
    return true;
  }

  /* atajos de teclado */
  window.addEventListener('keydown', (e) => {
    if (el.videoProgress.open || el.videoDialog.open) {
      if (e.key === 'Escape' && el.videoProgress.open) {
        e.preventDefault();
        cancelVideo();
      }
      return;
    }
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') {
      if (e.key === 'Escape') document.activeElement.blur();
      return;
    }
    const k = e.key.toLowerCase();
    if (e.code === 'Space') {
      e.preventDefault();
      togglePlay();
    } else if (e.key.startsWith('Arrow') && editSelectedKey(e)) {
      /* las flechas mueven el punto seleccionado (si lo hay) */
    } else if (e.key === 'ArrowLeft') {
      audio.seek(audio.currentTime - (e.shiftKey ? 30 : 5));
    } else if (e.key === 'ArrowRight') {
      audio.seek(audio.currentTime + (e.shiftKey ? 30 : 5));
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      chart.deleteSelected();
      updateCounters();
    } else if (e.key === 'Escape') {
      chart.setSelected(-1);
      updateCounters();
    } else if (k === 'b') {
      setMode(state.mode === 'edit' ? 'seek' : 'edit');
    } else if (k === 'm') {
      onSmooth();
    } else if (k === '[' || k === ']') {
      const n = chart.getPoints().length;
      if (!n) return;
      const cur = chart.selected;
      const nx = k === '[' ? (cur <= 0 ? n - 1 : cur - 1) : cur < 0 || cur >= n - 1 ? 0 : cur + 1;
      chart.setSelected(nx);
      updateCounters();
      const p = chart.getPoints()[nx];
      setStatus(`Punto ${nx + 1}/${n}: ${Math.round(p.i)} % · ${fmt(p.t)}${p.note ? ` · ${p.note}` : ''}`, 2200);
    } else if (k === 'i') {
      if (pantalla.estaAbierta()) pantalla.close();
      else pantalla.open();
    } else if (k === '0') {
      chart.fit();
    } else if (k === '+' || k === '=') {
      chart.zoom(1 / 1.5);
    } else if (k === '-') {
      chart.zoom(1.5);
    } else if (k === 'f') {
      seguimiento.auto = !seguimiento.auto;
      setStatus('Seguimiento del cursor: ' + (seguimiento.auto ? 'activado' : 'desactivado'));
    } else if ((e.ctrlKey || e.metaKey) && k === 'z') {
      e.preventDefault();
      e.shiftKey ? redo() : undo();
    } else if ((e.ctrlKey || e.metaKey) && k === 'y') {
      e.preventDefault();
      redo();
    } else if ((e.ctrlKey || e.metaKey) && k === 's') {
      e.preventDefault();
      onExportPNG();
    }
  });

  /* ------------------------------------------------------------------ */
  return { setShape, setMode, setTools, setSnapChoice, abrirDesdeEscritorio };
}
