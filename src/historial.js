// src/historial.js — el historial de cambios y el autoguardado.
//
// Estado anterior de cada cambio (deshacer/rehacer) y el guardado automático
// del proyecto en el almacenamiento del navegador.
//
// Antes vivía dentro de main.js, que tenía ya casi tres mil líneas. Aquí
// recibe en `ctx` lo que necesita del resto de la app, en vez de fiarse de
// las variables sueltas que hay sueltas por aquel archivo.

import { normalizePoints } from './utils.js';
import { saveProject } from './export.js';
import { aviso } from './avisos.js';
import { guardaCombo, leeLocal, leeTexto } from './almacen.js';

const HISTORIAL_KEY = 'cadence-historial-v1';

/**
 * Recupera el historial guardado. Se usa solo al arrancar y se descarta si no
 * corresponde exactamente al proyecto que se ha cargado: un deshacer de otra
 * clase mezclado con los puntos actuales sería peor que no tener deshacer.
 * @returns {Promise<{last:string, undo:string[], redo:string[]}|null>}
 */
export async function loadHistorial() {
  const local = leeLocal(HISTORIAL_KEY);
  const crudo = local || await leeTexto(HISTORIAL_KEY);
  if (!crudo) return null;
  try {
    const d = JSON.parse(crudo);
    if (typeof d?.last !== 'string') return null;
    return {
      last: d.last,
      undo: Array.isArray(d.undo) ? d.undo.filter((s) => typeof s === 'string').slice(-120) : [],
      redo: Array.isArray(d.redo) ? d.redo.filter((s) => typeof s === 'string').slice(-120) : [],
    };
  } catch {
    return null;
  }
}

/**
 * Crea el historial de cambios y el autoguardado.
 * @param {Object} ctx lo que necesita del resto de la app (lo pone main.js):
 *   state, history, chart, el, beatState, audio,
 *   updateCounters, setStatus, libSaveCurrent.
 * @returns {Object} commitHistory, undo, redo, scheduleSave
 */
export function creaHistorial(ctx) {
  const {
    state, history, chart, el, beatState, audio,
    updateCounters, setStatus, libSaveCurrent,
  } = ctx;

  /* historial                                                            */
  /* ------------------------------------------------------------------ */

  function snapshot() {
    // normalizePoints también rellena `note` y `c` con sus valores por defecto.
    // Sin esto, el snapshot de antes de recargar no cuadraba con el de después
    // (el proyecto se recupera normalizado) y se descartaba el historial.
    return JSON.stringify({ n: state.name, p: normalizePoints(chart.getPoints()) });
  }
  /** Guarda en el historial el último estado conocido (antes del cambio actual). */
  function commitHistory() {
    state.undo.push(history.last);
    if (state.undo.length > 120) state.undo.shift();
    state.redo.length = 0;
    history.last = snapshot();
    updateCounters();
    guardaHistorial();
  }
  function restore(json) {
    const d = JSON.parse(json);
    state.name = d.n;
    el.className.value = d.n;
    chart.setPoints(normalizePoints(d.p));
    updateCounters();
    scheduleSave();
  }
  function undo() {
    if (!state.undo.length) return;
    state.redo.push(history.last);
    const prev = state.undo.pop();
    history.last = prev;
    restore(prev);
    setStatus('Deshecho');
    guardaHistorial();
  }
  function redo() {
    if (!state.redo.length) return;
    state.undo.push(history.last);
    const next = state.redo.pop();
    history.last = next;
    restore(next);
    setStatus('Rehecho');
    guardaHistorial();
  }

  /* El historial también se guarda: cerrar la pestaña no debe tirar el
     deshacer/rehacer. Se agrupan los cambios con un temporizador, porque un
     arrastre llama a commitHistory decenas de veces. */
  let historialTimer = 0;
  function escribeHistorial() {
    void guardaCombo(HISTORIAL_KEY, JSON.stringify({
      last: history.last,
      undo: state.undo,
      redo: state.redo,
    }));
  }
  function guardaHistorial() {
    clearTimeout(historialTimer);
    historialTimer = setTimeout(escribeHistorial, 400);
  }
  /** Carga el historial si pertenece al proyecto que hay ahora mismo en pantalla. */
  function restaurarHistorial() {
    void loadHistorial().then((d) => {
      if (!d || d.last !== snapshot()) return;
      history.last = d.last;
      state.undo = d.undo;
      state.redo = d.redo;
      updateCounters();
    });
  }
  /** Se llama al cerrar: `guardaCombo` escribe el localStorage antes de devolver. */
  function flushHistorial() {
    clearTimeout(historialTimer);
    escribeHistorial();
  }

  /* ------------------------------------------------------------------ */
  /* autoguardado                                                         */
  /* ------------------------------------------------------------------ */

  let saveTimer = 0;
  // Si el almacenamiento está bloqueado o lleno, el proyecto no se puede
  // guardar. Se avisa **una vez**: es un problema serio (se puede perder el
  // trabajo), pero no hay que martillear al usuario con el mismo aviso.
  let avisadoSinGuardar = false;
  function setSaveBadge(saved) {
    const badge = document.getElementById('saveBadge');
    const txt = document.getElementById('saveBadgeTxt');
    if (!badge || !txt) return;
    badge.classList.toggle('is-dirty', !saved);
    txt.textContent = saved ? 'Guardado' : 'Sin guardar';
    if (saved) {
      badge.classList.remove('is-pulse');
      void badge.offsetWidth;
      badge.classList.add('is-pulse');
    }
  }

  function scheduleSave() {
    setSaveBadge(false);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      void saveProject({
        name: state.name,
        duration: chart.duration,
        snap: state.snap,
        snapMode: beatState.mode,
        tsig: beatState.tsig,
        shape: state.shape,
        fileName: audio.fileName,
        desc: state.desc,
        ftp: state.ftp,
        points: chart.getPoints(),
      }).then((ok) => {
        if (ok) {
          setSaveBadge(true);
        } else if (!avisadoSinGuardar) {
          avisadoSinGuardar = true;
          aviso(
            'No se puede guardar el proyecto en este navegador (almacenamiento bloqueado o lleno). ' +
              'Guarda la clase con «Guardar clase» para no perderla.',
            'error',
            9000
          );
        }
      });
      if (state.classId || chart.getPoints().length) libSaveCurrent();
    }, 500);
  }

  /* ------------------------------------------------------------------ */
  return { commitHistory, undo, redo, scheduleSave, snapshot, restaurarHistorial, flushHistorial };
}
