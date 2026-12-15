// src/clases-ui.js — "Mis clases": guardar varias clases y abrirlas.
//
// La biblioteca del navegador, con sus miniaturas, su ordenación, el diálogo
// de clases a medio diseñar y el viaje completo de una clase entre máquinas.
//
// Antes vivía dentro de main.js, que tenía ya casi tres mil líneas. Aquí
// recibe en `ctx` lo que necesita del resto de la app, en vez de fiarse de
// las variables sueltas que hay sueltas por aquel archivo.

import { fmt, clamp, normalizePoints } from './utils.js';
import { $, $x } from './dom.js';
import { renderProfile } from './render.js';
import { buildProject, buildCadence, parseProject, fileBase } from './export.js';
import { esZip, abrirZip, extraerEntrada } from './zip.js';
import {
  guardarEnBiblioteca,
  listarBiblioteca,
  leerBiblioteca,
  leerIndice,
  anotarEnIndice,
  borrarDeBiblioteca,
  quitarDelIndice,
  borrarDeCarpeta,
  puedeGuardarBiblioteca,
  puedeEscanearCarpetas,
  escanearCarpeta,
  leerDeCarpeta,
  listarCarpetaRecordada,
  carpetaRecordada,
} from './biblioteca.js';
import { enMovil } from './mobile.js';
import {
  buscarPc,
  conectarDireccion,
  listaDelPc,
  descargarDelPc,
  puedeTraerDelPc,
  publicarBibliotecaEnRed,
} from './transferencia.js';

/**
 * Crea la biblioteca de clases.
 * @param {Object} ctx lo que necesita del resto de la app (lo pone main.js):
 *   el, state, chart, audio, pantalla, beatState, setStatus, updateCounters,
 *   projectData, onImportJSON, onAbrirCadence, cerrarDialogos,
 *   commitHistory, scheduleSave, setShape, setSnapChoice.
 * @returns {Object} guardarClaseActual, abrirBiblioteca, cerrarBiblioteca,
 *   bibliotecaAbierta, recogerClases, conectaBiblioteca
 */
export function creaClases(ctx) {
  const {
    el, state, chart, audio, pantalla, beatState, setStatus, updateCounters,
    projectData, onImportJSON, onAbrirCadence, cerrarDialogos, initExtras,
    commitHistory, scheduleSave, setShape, setSnapChoice,
  } = ctx;

  /* arranque                                                             */
  /* ------------------------------------------------------------------ */

  /* ==== extras: mis clases · modo instructor · render rápido ============= */
  const CUR_KEY = 'spinning.designer.classes.v1';
  const lib = {
    all() { try { const a = JSON.parse(localStorage.getItem(CUR_KEY)); return Array.isArray(a) ? a : []; } catch { return []; } },
    set(a) { try { localStorage.setItem(CUR_KEY, JSON.stringify(a)); return true; } catch { setStatus('No hay espacio para guardar más clases', 5000); return false; } },
  };
  state.classId = null;
  function libSaveCurrent() {
    if (!state.classId) state.classId = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const a = lib.all();
    const c = {
      id: state.classId, name: state.name || 'Clase sin título', duration: chart.duration || audio.duration || 0,
      snap: state.snap, snapMode: beatState.mode, tsig: beatState.tsig, shape: state.shape,
      fileName: audio.fileName || '', desc: state.desc, points: normalizePoints(chart.getPoints()), updated: Date.now(),
    };
    const i = a.findIndex((x) => x.id === c.id);
    if (i >= 0) a[i] = c; else a.unshift(c);
    lib.set(a);
    try { localStorage.setItem(CUR_KEY + '.cur', state.classId); } catch { /* sin espacio */ }
  }
  function libApply(c) {
    state.classId = c.id;
    state.name = c.name;
    state.desc = c.desc || '';
    el.className.value = c.name;
    setSnapChoice(c.snapMode && c.snapMode !== 'free' ? c.snapMode : c.snap || 10, c.tsig);
    setShape(c.shape, { announce: false });
    if (c.duration > 0 && !audio.duration) { chart.setDuration(c.duration); el.durationBadge.textContent = fmt(c.duration); }
    chart.setPoints(normalizePoints(c.points));
    chart.setSelected(-1);
    if (!audio.duration) el.fileBadge.textContent = c.fileName || 'sin audio';
    commitHistory(); updateCounters();
    try { localStorage.setItem(CUR_KEY + '.cur', c.id); } catch { /* sin espacio */ }
    scheduleSave();
    if (c.fileName && audio.fileName && c.fileName !== audio.fileName) setStatus(`Esta clase usa «${c.fileName}»: cárgalo para reproducir su música`, 6000);
    else if (c.fileName && !audio.duration) setStatus(`Clase abierta. Carga «${c.fileName}» para reproducir`, 6000);
    else setStatus(`Clase abierta: ${c.name}`);
  }
  function libRender() {
    const box = $x('#libList');
    box.textContent = '';
    const a = lib.all().sort((x, y) => y.updated - x.updated);
    if (!a.length) { const p = document.createElement('p'); p.className = 'modal-note'; p.textContent = 'Aún no hay clases guardadas. Se guardan solas al añadir puntos.'; box.append(p); return; }
    for (const c of a) {
      const row = document.createElement('div'); row.className = 'lib-row';
      const main = document.createElement('div'); main.className = 'lib-main';
      const b = document.createElement('b'); b.textContent = c.name;
      if (c.id === state.classId) { const t = document.createElement('span'); t.className = 'lib-cur'; t.textContent = '  · abierta'; b.append(t); }
      const sm = document.createElement('small');
      sm.textContent = `${fmt(c.duration || 0)} · ${(c.points || []).length} puntos · ${new Date(c.updated).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}${c.fileName ? ' · ' + c.fileName : ''}`;
      main.append(b, sm);
      const mk = (txt, fn) => { const x = document.createElement('button'); x.className = 'btn'; x.type = 'button'; x.textContent = txt; x.onclick = fn; return x; };
      row.append(main,
        mk('Abrir', () => { libApply(c); $x("#libDialog").close(); }),
        mk('Duplicar', () => { const all = lib.all(); all.unshift({ ...c, id: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: c.name + ' (copia)', updated: Date.now() }); lib.set(all); libRender(); }),
        mk('Borrar', () => { if (!confirm(`¿Borrar la clase «${c.name}»?`)) return; lib.set(lib.all().filter((x) => x.id !== c.id)); if (state.classId === c.id) state.classId = null; libRender(); }));
      box.append(row);
    }
  }
  function libNew() {
    if (chart.getPoints().length || state.classId) libSaveCurrent();
    state.classId = null;
    state.name = 'Clase nueva';
    el.className.value = state.name;
    chart.setPoints([]); chart.setSelected(-1);
    commitHistory(); updateCounters();
    libSaveCurrent();
    scheduleSave();
    libRender();
    setStatus('Clase nueva creada');
  }
  function libOpenDialog() {
    if (chart.getPoints().length || state.classId) libSaveCurrent();
    libRender();
    if (!$x("#libDialog")) initExtras();
    $x("#libDialog").showModal();
  }

  /* ------------------------------------------------------------------ */
  /* "Mis clases": pantalla con las clases .cadence, con su música        */
  /* ------------------------------------------------------------------ */

  // Es una pantalla completa, no un diálogo: es la portada de la biblioteca y tiene
  // que verse bien en el móvil, en vertical, con las montañas en grande. Cada
  // tarjeta es una clase; al tocarla se abre a pantalla completa ya sonando.

  // Orden de la lista. El usuario lo cambia con el botón de arriba.
  const BIB_ORDENES = [
    { id: 'recientes', txt: 'Recientes' },
    { id: 'alfabetico', txt: 'A-Z' },
    { id: 'largos', txt: 'Más largas' },
  ];
  let bibOrden = 'recientes';
  /** Lo que se ha abierto al escanear una carpeta, para no perderlo al repintar. */
  let carpetaEscaneada = null;
  /** Tarjeta que tiene el botón de borrar a la vista (solo en el móvil). */
  let filaDeslizada = null;

  /**
   * Abre la pantalla de "Mis clases". Se espera a que esté painted para que el
   * cambio al pintar no se vea como un salto.
   * @param {Object} [opciones]
   * @param {boolean} [opciones.esPortada] si viene de la portada, al salir se
   *   vuelve a ella en vez de a la gráfica.
   */
  function abrirBiblioteca(opciones = {}) {
    // La pantalla de la biblioteca. No es la de reproducción a pantalla
    // completa, que también se llama "pantalla": por eso esta se llama
    // pantallaBib.
    const pantallaBib = $x('#bibScreen');
    if (!pantallaBib) return;
    pantallaBib.hidden = false;
    // Al abrirla tiene que salir de la portada: si no, la lista se dibuja detrás.
    el.intro.hidden = true;
    document.body.classList.add('en-biblioteca');
    pantallaBib.dataset.portada = opciones.esPortada ? '1' : '';
    void pintarBiblioteca();
  }

  /** Cierra la pantalla de clases y vuelve a donde estabas. */
  function cerrarBiblioteca() {
    const pantallaBib = $x('#bibScreen');
    if (!pantallaBib || pantallaBib.hidden) return;
    pantallaBib.hidden = true;
    document.body.classList.remove('en-biblioteca');
    if (pantallaBib.dataset.portada) {
      el.intro.hidden = false;
      $x('#introSeguir').hidden = !chart.getPoints().length;
      pantallaBib.dataset.portada = '';
    }
  }

  /** ¿Se está viendo ahora mismo la pantalla de clases? */
  function bibliotecaAbierta() {
    const pantallaBib = $x('#bibScreen');
    return !!pantallaBib && !pantallaBib.hidden;
  }

  /**
   * Junta las clases de la biblioteca propia de la app con las de la carpeta que
   * eligió el usuario en el ordenador, y las deja listas para pintar.
   * @returns {Promise<Array>}
   */
  async function recogerClases() {
    const indice = new Map((await leerIndice()).map((e) => [e.id, e]));

    // La carpeta elegida la última vez: si el navegador recuerda el permiso, sale
    // sola sin volver a preguntar.
    if (!carpetaEscaneada && (await puedeEscanearCarpetas())) {
      const nombres = await listarCarpetaRecordada();
      if (nombres.length) carpetaEscaneada = { nombres, recordada: true };
    }

    const clases = [];
    for (const archivo of await listarBiblioteca()) {
      const entrada = indice.get(idBiblioteca(archivo));
      clases.push({
        archivo,
        nombre: entrada?.nombre || archivo.replace(/\.cadence$/i, ''),
        cancion: entrada?.cancion || '',
        duracion: entrada?.duracion || 0,
        puntos: entrada?.puntos || 0,
        fecha: entrada?.fecha || 0,
        tamano: entrada?.tamano || 0,
        conAudio: entrada ? !!entrada.conAudio : true,
        de: 'biblioteca',
        leer: () => leerBiblioteca(archivo),
      });
    }

    // La carpeta se pide cada vez que se abre: leer un archivo de una carpeta elegida
    // hace rato puede fallar si el permiso ya no está concedido.
    const dir = carpetaEscaneada?.dir || (carpetaEscaneada?.recordada ? await carpetaRecordada() : null);
    if (dir) {
      for (const archivo of carpetaEscaneada.nombres) {
        clases.push({
          archivo,
          nombre: archivo.replace(/\.cadence$/i, ''),
          cancion: '',
          duracion: 0,
          puntos: 0,
          fecha: 0,
          tamano: 0,
          conAudio: true,
          de: 'carpeta',
          dir,
          leer: () => leerDeCarpeta(dir, archivo),
        });
      }
    }
    return clases;
  }

  /** Aplica el filtro de texto y el orden elegido. */
  function ordenarClases(clases) {
    const q = ($x('#bibFiltro')?.value || '').trim().toLowerCase();
    const lista = q
      ? clases.filter((c) => (c.nombre + ' ' + c.cancion).toLowerCase().includes(q))
      : clases.slice();
    const porNombre = (a, b) => a.nombre.localeCompare(b.nombre, 'es');
    if (bibOrden === 'alfabetico') lista.sort(porNombre);
    else if (bibOrden === 'largos') lista.sort((a, b) => (b.duracion || b.tamano) - (a.duracion || a.tamano));
    else lista.sort((a, b) => (b.fecha - a.fecha) || porNombre(a, b));
    return lista;
  }

  /**
   * Dibuja la lista de clases: las de la biblioteca propia de la app, que existen en
   * todas las plataformas, y si el ordenador lo permite las de la carpeta elegida.
   */
  async function pintarBiblioteca() {
    const lista = $x('#bibLista');
    if (!lista) return;
    // Leer el almacenamiento puede tardar (en file://, el primer acceso al
    // OPFS tarda varios segundos): se dice que se está cargando en vez de
    // dejar la lista en blanco sin explicación.
    $x('#bibCuenta').textContent = 'CARGANDO…';
    const clases = ordenarClases(await recogerClases());
    lista.textContent = '';
    filaDeslizada = null;

    $x('#bibCuenta').textContent =
      (clases.length === 1 ? '1 CLASE' : clases.length + ' CLASES');
    $x('#bibVacio').hidden = clases.length > 0;
    $x('#bibEscanear').hidden = !(await puedeEscanearCarpetas());
    $x('#bibOrdenTxt').textContent = BIB_ORDENES.find((o) => o.id === bibOrden)?.txt || 'Recientes';

    for (const clase of clases) lista.append(tarjetaBiblioteca(clase));
  }

  /** Cierra el botón de borrar que pudiera estar a la vista. */
  function cerrarFila(fila) {
    fila?.classList.remove('deslizada');
    if (filaDeslizada === fila) filaDeslizada = null;
  }

  /** Deja a la vista el basurero de una tarjeta, cerrando el de la anterior. */
  function revelarFila(fila) {
    if (filaDeslizada && filaDeslizada !== fila) cerrarFila(filaDeslizada);
    fila.classList.add('deslizada');
    filaDeslizada = fila;
  }

  /**
   * Deslizar a la derecha descubre el botón de borrar en el móvil. Se usa Pointer
   * Events (el mismo dedo funciona en Android y en iOS) y solo cuando el gesto es
   * claramente horizontal, para no quitar el scroll vertical.
   * @param {HTMLElement} fila
   * @param {HTMLElement} tarjeta
   */
  function instalarDeslizamiento(fila, tarjeta) {
    if (!enMovil) return;
    const ANCHO = 76;
    const UMBRAL = 44;
    let origen = null;
    let eje = '';

    tarjeta.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse') return;
      origen = { x: e.clientX, y: e.clientY, abierta: fila.classList.contains('deslizada') };
      eje = '';
    });

    tarjeta.addEventListener('pointermove', (e) => {
      if (!origen) return;
      const dx = e.clientX - origen.x;
      const dy = e.clientY - origen.y;
      if (!eje) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        if (Math.abs(dx) <= Math.abs(dy)) { origen = null; return; }
        eje = 'x';
      }
      const base = origen.abierta ? ANCHO : 0;
      const x = Math.min(ANCHO, Math.max(0, base + dx));
      tarjeta.style.transition = 'none';
      tarjeta.style.transform = `translateX(${x}px)`;
    });

    const terminar = (e, cancelado = false) => {
      if (!origen) return;
      const dx = (e.clientX ?? origen.x) - origen.x;
      const abierta = origen.abierta;
      origen = null;
      tarjeta.style.transition = '';
      tarjeta.style.transform = '';
      if (cancelado || !eje) return;
      // El navegador dispara click justo después de pointerup: aunque el gesto no
      // llegue a descubrir el basurero, no queremos abrir la clase por error.
      fila.dataset.suprimeClick = '1';
      if (abierta) {
        if (dx < -UMBRAL) cerrarFila(fila);
        else revelarFila(fila);
      } else if (dx > UMBRAL) {
        revelarFila(fila);
      } else {
        cerrarFila(fila);
      }
    };
    tarjeta.addEventListener('pointerup', (e) => terminar(e));
    tarjeta.addEventListener('pointercancel', (e) => terminar(e, true));
  }

  /** Borra una clase de Mis clases. El primer toque pide confirmación en el
   *  propio botón; el segundo (en 3 s) borra. Así no dependemos de confirm()
   *  nativo, que en la WebView del móvil puede aparecer fuera de orden. */
  async function borrarClase(clase, fila, boton) {
    const nombre = String(clase?.archivo || '');
    if (!nombre || boton.disabled || fila?.dataset.borrando) return;

    // Primer toque: pedir confirmación sin borrar todavía.
    if (boton.dataset.confirmando !== '1') {
      // Solo una confirmación a la vez.
      fila.closest('.bib-lista')?.querySelectorAll('.bib-borrar[data-confirmando="1"]').forEach((otro) => {
        if (otro === boton) return;
        delete otro.dataset.confirmando;
        otro.classList.remove('confirmando');
        otro.innerHTML = otro.dataset.icono || otro.innerHTML;
        otro.title = 'Borrar clase';
        otro.setAttribute('aria-label', otro.dataset.aria || 'Borrar clase');
      });
      boton.dataset.confirmando = '1';
      boton.dataset.icono = boton.innerHTML;
      boton.dataset.aria = boton.getAttribute('aria-label') || 'Borrar clase';
      boton.classList.add('confirmando');
      boton.textContent = '¿Borrar?';
      boton.title = 'Toca otra vez para borrar';
      clearTimeout(boton._timerConfirmar);
      boton._timerConfirmar = setTimeout(() => {
        if (boton.dataset.confirmando !== '1') return;
        delete boton.dataset.confirmando;
        boton.classList.remove('confirmando');
        boton.innerHTML = boton.dataset.icono || boton.innerHTML;
        boton.title = 'Borrar clase';
        boton.setAttribute('aria-label', boton.dataset.aria || 'Borrar clase');
      }, 3000);
      return;
    }

    // Segundo toque: borrar de verdad.
    clearTimeout(boton._timerConfirmar);
    delete boton.dataset.confirmando;
    fila.dataset.borrando = '1';
    boton.disabled = true;
    boton.classList.remove('confirmando');
    boton.innerHTML = boton.dataset.icono || boton.innerHTML;
    try {
      const deCarpeta = clase.de === 'carpeta';
      const borrado = deCarpeta
        ? await borrarDeCarpeta(clase.dir, nombre)
        : await borrarDeBiblioteca(nombre);
      if (!borrado) {
        setStatus(`No se pudo borrar «${clase.nombre}».`, 6000);
        return;
      }
      if (deCarpeta) {
        if (carpetaEscaneada) {
          carpetaEscaneada.nombres = carpetaEscaneada.nombres.filter((n) => n !== nombre);
        }
      } else {
        await quitarDelIndice(idBiblioteca(nombre));
        // El PC publica un espejo de la biblioteca: quitamos también el archivo
        // que ya no existe antes de que el móvil vuelva a mirar la lista.
        void publicarBibliotecaEnRed();
      }
      cerrarFila(fila);
      setStatus(`Clase borrada: ${clase.nombre}`, 4000);
      await pintarBiblioteca();
    } catch (err) {
      setStatus('No se pudo borrar la clase: ' + (err?.message || err), 6000);
    } finally {
      delete fila.dataset.borrando;
      boton.disabled = false;
    }
  }

  /**
   * Una tarjeta de clase: la montaña en grande, el nombre, la canción y la fecha con
   * la duración. Al tocarla se abre a pantalla completa con su audio. Al lado va
   * un basurero: visible en el ordenador, oculto hasta deslizar en el móvil.
   * @param {Object} clase
   * @returns {HTMLElement}
   */
  function tarjetaBiblioteca(clase) {
    const fila = document.createElement('div');
    fila.className = 'bib-fila';
    fila.dataset.archivo = clase.archivo;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'bib-card';
    btn.title = `Abrir ${clase.nombre} a pantalla completa`;

    const cv = document.createElement('canvas');
    cv.className = 'bib-mini';
    cv.width = 720;
    cv.height = 240;
    btn.append(cv);

    const cuerpo = document.createElement('span');
    cuerpo.className = 'bib-cpo';
    const nombre = document.createElement('b');
    nombre.className = 'bib-nom';
    nombre.textContent = clase.nombre;
    cuerpo.append(nombre);

    // La canción y la fecha no se saben hasta abrir el .cadence: lo que haya en el
    // índice se pone de una vez y lo demás, cuando se lea.
    const cancion = document.createElement('small');
    cancion.className = 'bib-can';
    cancion.textContent = clase.cancion || '';
    const pie = document.createElement('span');
    pie.className = 'bib-pie2';
    const fecha = document.createElement('small');
    fecha.className = 'bib-fec';
    if (clase.fecha) {
      fecha.textContent = new Date(clase.fecha).toLocaleDateString('es-ES', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      });
    }
    const dur = document.createElement('small');
    dur.className = 'bib-dur';
    dur.textContent = clase.duracion ? 'Duración ' + fmt(clase.duracion) : '';
    pie.append(fecha, dur);
    cuerpo.append(cancion, pie);
    btn.append(cuerpo);

    btn.onclick = async () => {
      if (fila.dataset.suprimeClick) {
        delete fila.dataset.suprimeClick;
        cerrarFila(fila);
        return;
      }
      if (filaDeslizada && filaDeslizada !== fila) {
        cerrarFila(filaDeslizada);
        return;
      }
      if (fila.classList.contains('deslizada')) {
        cerrarFila(fila);
        return;
      }
      btn.disabled = true;
      try {
        const file = await clase.leer();
        if (!file) {
          setStatus('No se pudo leer ' + clase.archivo, 5000);
          return;
        }
        // Se apunta de dónde se viene, para que la flecha de la pantalla completa
        // devuelva a esta lista (y esta, a la portada si se llegó desde ella).
        pantalla.marcarVolver({ portada: !!$x('#bibScreen').dataset.portada });
        cerrarBiblioteca();
        await abrirClaseDeArchivo(file);
        // Una clase sin audio no abre la pantalla completa: el apunte ya no vale.
        if (!pantalla.estaAbierta()) pantalla.marcarVolver(null);
      } finally {
        btn.disabled = false;
      }
    };

    const borrar = document.createElement('button');
    borrar.type = 'button';
    borrar.className = 'bib-borrar';
    borrar.title = 'Borrar clase';
    borrar.setAttribute('aria-label', `Borrar ${clase.nombre}`);
    borrar.dataset.archivo = clase.archivo;
    borrar.innerHTML =
      '<svg class="icon icon-sm" viewBox="0 0 24 24" aria-hidden="true">' +
      '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6m4-6v6" /></svg>';
    borrar.onclick = () => void borrarClase(clase, fila, borrar);

    // La miniatura sale de abrir el ZIP y leer solo el proyecto: el MP3 no se toca.
    // De paso se completan canción, fecha y duración, que tampoco hacen falta para
    // pintar la montaña.
    void clase
      .leer()
      .then((file) => (file ? leerSoloProyecto(file) : null))
      .then((r) => {
        if (!r) return;
        pintarMiniatura(cv, r.proyecto);
        if (!cancion.textContent) cancion.textContent = r.proyecto.fileName || '';
        if (!dur.textContent && r.proyecto.duration) dur.textContent = 'Duración ' + fmt(r.proyecto.duration);
      })
      .catch((err) => {
        // Sin miniatura se ve el nombre y ya está, pero si es un fallo de código
        // (un ReferenceError, una función que no existe) hay que enterarse: se
        // escribe en la consola, que es donde lo miran las pruebas.
        console.error('Mis clases: no se pudo leer la clase ' + clase.archivo, err);
      });

    instalarDeslizamiento(fila, btn);
    fila.append(btn, borrar);
    return fila;
  }

  /* ------------------------------------------------------------------ */
  /* "Mis clases": archivos .cadence guardados, con miniatura y sonido    */
  /* ------------------------------------------------------------------ */

  // Hay dos listas y conviene no liarse. Una es la de siempre (lib): las clases
  // tal como se están diseñando, en el navegador, sin audio. La otra es la de
  // archivos: clases .cadence de verdad, con la montaña y el MP3 dentro, que se
  // pueden abrir y poner a sonar sin exportar nada. Esta es la que se abre desde
  // la portada y la que el usuario llama "mis clases".

  /** Un id corto y estable a partir del nombre del archivo. */
  function idBiblioteca(nombre) {
    return 'f' + nombre.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
  }

  /**
   * Copia una clase en la biblioteca de la app y la apunta en el índice.
   * @param {string} nombre nombre del .cadence
   * @param {Blob} blob contenido del .cadence
   * @param {Object} p datos del proyecto, para el índice
   * @param {boolean} conAudio
   * @returns {Promise<boolean>} si ha quedado guardada
   */
  async function archivoABiblioteca(nombre, blob, p, conAudio) {
    if (!(await puedeGuardarBiblioteca())) return false;
    const escrito = await guardarEnBiblioteca(nombre, blob);
    if (!escrito) return false;
    try {
      await anotarEnIndice({
        // OJO: antes de escribir el índice hay que comprobar que este bloque no es un
        // try/catch que se coma un ReferenceError en silencio. Ya pasó: el índice nunca
        // se escribía y la lista mostraba el nombre del archivo ("clase-corta") en vez
        // del nombre de la clase ("Clase corta"), sin ningún aviso.

      id: idBiblioteca(nombre),
      nombre: (p?.name || nombre).slice(0, 120),
      cancion: (p?.fileName || '').replace(/\.[^.]+$/, ''),
      duracion: Number(p?.duration) || 0,
      puntos: (p?.points || []).length,
      fecha: Date.now(),
      tamano: blob.size,
      conAudio: !!conAudio,
    });
    } catch {
      /* sin índice: la clase se abre igual, solo tardará más en pintar su nombre */
    }
    // Lo guardado en la biblioteca también queda disponible para el móvil, si
    // esto es el programa de escritorio. En la APK no hay puente y no hace nada.
    void publicarBibliotecaEnRed();
    return true;
  }

  /* ------------------------------------------------------------------ */
  /* traer clases del PC por la wifi                                     */
  /* ------------------------------------------------------------------ */

  /** El PC encontrado, sus clases y un pestillo para no lanzar dos descargas. */
  let pcRemoto = null;
  let pcClasesRemotas = [];
  let pcOcupado = false;
  /** Último intento de autodescubrimiento (para no repetirlo al reconectar manual). */
  let pcAutoError = '';

  /** Abre la hoja de "Clases del PC" y empieza a buscar. */
  function abrirPc() {
    const dlg = $x('#pcDialog');
    if (!dlg) return;
    dlg.showModal();
    void refrescarPc();
  }

  /** Busca el PC (automático) y pinta lo que tenga. */
  async function refrescarPc() {
    if (pcOcupado) return;
    pcOcupado = true;
    mostrarPcManual(false);
    pintaEstadoPc('Buscando el PC en la wifi…', false);
    vaciarPc();

    const encontrado = await buscarPc();
    pcOcupado = false;
    if (!encontrado.ok) {
      pcAutoError = encontrado.error;
      pintaEstadoPc(
        encontrado.error +
          ' Puedes escribir la dirección del PC (la ves en el PC en Archivo → Compartir con el móvil…).',
        false
      );
      mostrarPcManual(true);
      return;
    }
    pcAutoError = '';
    await cargarPc(encontrado.pc);
  }

  /** Conecta a la dirección escrita a mano. */
  async function conectarPcManual() {
    if (pcOcupado) return;
    const campo = $x('#pcDireccion');
    const dir = campo?.value || '';
    pcOcupado = true;
    pintaEstadoPc('Conectando con ' + dir + '…', false);
    vaciarPc();
    const r = await conectarDireccion(dir);
    pcOcupado = false;
    if (!r.ok) {
      pintaEstadoPc(r.error, false);
      mostrarPcManual(true);
      return;
    }
    try { localStorage.setItem('cadence.pcDir', dir.trim()); } catch { /* sin storage */ }
    await cargarPc(r.pc);
  }

  /** Carga la lista de un PC ya localizado. */
  async function cargarPc(pc) {
    pcRemoto = pc;
    pintaEstadoPc(`Conectado a ${pcRemoto.equipo}. Mirando sus clases…`, false);
    const remota = await listaDelPc(pcRemoto);
    if (!remota.ok) {
      pintaEstadoPc(remota.error, false);
      mostrarPcManual(true);
      return;
    }
    pcClasesRemotas = remota.clases || [];
    mostrarPcManual(false);
    await pintarPc(remota.equipo);
  }

  function vaciarPc() {
    pcRemoto = null;
    pcClasesRemotas = [];
    const lista = $x('#pcLista');
    const todas = $x('#pcTraerTodas');
    if (lista) lista.textContent = '';
    if (todas) todas.hidden = true;
  }

  function pintaEstadoPc(texto, ok) {
    const estado = $x('#pcEstado');
    if (!estado) return;
    estado.textContent = texto;
    estado.classList.toggle('pc-ok', !!ok);
  }

  function mostrarPcManual(mostrar) {
    const caja = $x('#pcManual');
    if (caja) caja.hidden = !mostrar;
    if (mostrar) {
      const campo = $x('#pcDireccion');
      if (campo && !campo.value) {
        try { campo.value = localStorage.getItem('cadence.pcDir') || ''; } catch { /* nada */ }
      }
    }
  }

  /** Dibuja las clases del PC y qué falta por traer. */
  async function pintarPc(equipo = '') {
    const lista = $x('#pcLista');
    const estado = $x('#pcEstado');
    const todas = $x('#pcTraerTodas');
    if (!lista || !estado) return;

    lista.textContent = '';
    const locales = await listarBiblioteca();
    const indice = new Map((await leerIndice()).map((e) => [e.id, e]));
    const enMovilSet = new Set(locales.map((n) => n.toLowerCase()));
    let pendientes = 0;

    for (const clase of pcClasesRemotas) {
      const archivo = String(clase?.archivo || '');
      if (!archivo.toLowerCase().endsWith('.cadence')) continue;
      const entrada = indice.get(idBiblioteca(archivo));
      const yaEsta = enMovilSet.has(archivo.toLowerCase()) && (!clase.tamano || !entrada || entrada.tamano === clase.tamano);
      const actualizar = enMovilSet.has(archivo.toLowerCase()) && !yaEsta;
      if (!yaEsta) pendientes++;

      const fila = document.createElement('div');
      fila.className = 'pc-row';
      const cuerpo = document.createElement('div');
      cuerpo.className = 'pc-main';
      const nombre = document.createElement('b');
      nombre.textContent = String(clase.nombre || archivo.replace(/\.cadence$/i, ''));
      const datos = document.createElement('small');
      datos.textContent = [
        clase.duracion ? fmt(clase.duracion) : '',
        clase.puntos ? clase.puntos + ' puntos' : '',
        clase.tamano ? (clase.tamano / (1 << 20)).toFixed(1) + ' MB' : '',
      ].filter(Boolean).join(' · ');
      cuerpo.append(nombre, datos);

      const boton = document.createElement('button');
      boton.type = 'button';
      boton.className = 'btn' + (yaEsta ? '' : ' btn-primary');
      boton.textContent = yaEsta ? 'Ya está' : actualizar ? 'Actualizar' : 'Traer';
      boton.disabled = yaEsta;
      boton.onclick = () => void traerUna(clase, boton);
      fila.append(cuerpo, boton);
      lista.append(fila);
    }

    if (!pcClasesRemotas.length) {
      estado.textContent =
        'El PC no tiene clases guardadas todavía. Guarda una desde Exportar → Guardar clase.';
    } else if (pendientes) {
      estado.textContent = `${equipo || 'El PC'} tiene ${pcClasesRemotas.length} clase(s). Te faltan ${pendientes}.`;
      estado.classList.add('pc-ok');
      todas.hidden = false;
      todas.textContent = pendientes === 1 ? 'Traer 1 clase' : `Traer las ${pendientes}`;
    } else {
      estado.textContent = 'Ya tienes en el móvil todas las clases del PC.';
      estado.classList.add('pc-ok');
    }
  }

  /** Copia una clase del PC a la biblioteca del móvil. */
  async function guardarDelPc(clase) {
    if (!pcRemoto) return { ok: false, error: 'Primero hay que encontrar el PC.' };
    const archivo = String(clase.archivo);
    const descarga = await descargarDelPc(pcRemoto, archivo);
    if (!descarga.ok) return descarga;
    const guardada = await guardarEnBiblioteca(archivo, descarga.blob);
    if (!guardada) {
      return { ok: false, error: 'El móvil no pudo guardar «' + archivo + '».' };
    }
    try {
      await anotarEnIndice({
        id: idBiblioteca(archivo),
        nombre: String(clase.nombre || archivo.replace(/\.cadence$/i, '')).slice(0, 120),
        cancion: String(clase.cancion || '').slice(0, 200),
        duracion: Number(clase.duracion) || 0,
        puntos: Number(clase.puntos) || 0,
        fecha: Number(clase.fecha) || Date.now(),
        tamano: descarga.blob.size,
        conAudio: !!clase.conAudio,
      });
    } catch { /* sin índice; la clase se abre igual */ }
    return { ok: true };
  }

  /** Trae una clase concreta, con el botón deshabilitado mientras baja. */
  async function traerUna(clase, boton) {
    if (pcOcupado) return;
    pcOcupado = true;
    const antes = boton.textContent;
    boton.disabled = true;
    boton.textContent = 'Trayendo…';
    const r = await guardarDelPc(clase);
    pcOcupado = false;
    if (!r.ok) {
      boton.disabled = false;
      boton.textContent = antes;
      $x('#pcEstado').textContent = r.error;
      setStatus(r.error, 6000);
      return;
    }
    setStatus(`«${clase.nombre}» ya está en el móvil`, 4000);
    await pintarBiblioteca();
    await pintarPc(pcRemoto?.equipo || '');
  }

  /** Trae todas las que falten, una detrás de otra, sin bloquear la interfaz. */
  async function traerTodas() {
    if (pcOcupado || !pcRemoto) return;
    pcOcupado = true;
    const estado = $x('#pcEstado');
    const boton = $x('#pcTraerTodas');
    boton.disabled = true;

    const locales = new Set((await listarBiblioteca()).map((n) => n.toLowerCase()));
    const indice = new Map((await leerIndice()).map((e) => [e.id, e]));
    const pendientes = pcClasesRemotas.filter((c) => {
      const archivo = String(c?.archivo || '');
      if (!archivo.toLowerCase().endsWith('.cadence')) return false;
      if (!locales.has(archivo.toLowerCase())) return true;
      const e = indice.get(idBiblioteca(archivo));
      return !e || (c.tamano && e.tamano !== c.tamano);
    });

    let hechas = 0;
    let fallos = 0;
    for (const clase of pendientes) {
      estado.textContent = `Trayendo ${hechas + 1} de ${pendientes.length}: ${clase.nombre}`;
      const r = await guardarDelPc(clase);
      if (r.ok) hechas++;
      else fallos++;
    }

    pcOcupado = false;
    boton.disabled = false;
    await pintarBiblioteca();
    await pintarPc(pcRemoto?.equipo || '');
    if (fallos) {
      setStatus(`${hechas} clase(s) traídas, ${fallos} con error. Revisa la wifi.`, 7000);
    } else {
      setStatus(`${hechas} clase(s) del PC ya están en el móvil`, 5000);
      $x('#pcDialog')?.close();
    }
  }

  /**
   * Lee solo el `proyecto.json` de un .cadence, que es lo justo para la miniatura y
   * el nombre. No se extrae el MP3: son decenas de megabytes y aquí no hacen falta.
   * @param {Blob} blob
   * @returns {Promise<Object|null>}
   */
  async function leerSoloProyecto(blob) {
    try {
      const zip = await abrirZip(blob);
      if (!zip.entradas.some((e) => e.nombre === 'proyecto.json')) return null;
      const texto = await (await extraerEntrada(zip, 'proyecto.json')).text();
    return { proyecto: parseProject(texto), llevaAudio: zip.entradas.some((e) => e.nombre === 'audio.mp3') };
  } catch {
    return null;
  }
}

/**
 * Dibuja la miniatura de una clase en un canvas pequeño. Es la montaña tal cual,
 * sin cabeceras ni ejes: para reconocerla de un vistazo en la lista.
 * @param {HTMLCanvasElement} canvas
 * @param {Object} proyecto
 */
function pintarMiniatura(canvas, proyecto) {
  const ancho = canvas.width;
  const alto = canvas.height;
  const ctx = canvas.getContext('2d');
  const dur = Math.max(1, proyecto?.duration || 0);
  renderProfile(ctx, {
    width: ancho,
    height: alto,
    plot: { left: 10, right: ancho - 10, top: 10, bottom: alto - 10 },
    duration: dur,
    view: { start: 0, end: dur },
    points: normalizePoints(proyecto?.points || []),
    pointRadius: 2,
    zoneLabels: false,
    timeStep: null,
    markers: null,
    background: true,
    header: false,
    footer: '',
  });
}

/**
 * Abre un .cadence desde la biblioteca o desde una carpeta y lo pone a sonar a
 * pantalla completa. Es el mismo camino que abrir un archivo de fuera.
 * @param {File} file
 */
async function abrirClaseDeArchivo(file) {
  if (!file) return;
  cerrarDialogos();
  try {
    await onAbrirCadence(file);
  } catch (err) {
    setStatus('No se pudo abrir la clase: ' + (err?.message || err), 6000);
  }
}

/** Cierra el diálogo que estorbe. "Mis clases" es pantalla, no modal. */

  /**
   * Conecta los botones de la biblioteca. Se llama cuando ya existen los
   * diálogos (los crea initExtras, en main.js).
   */
  function conectaBiblioteca() {
    $x("#btnClasses").onclick = abrirBiblioteca;
    $x("#introBib").onclick = () => abrirBiblioteca({ esPortada: true });
    $x("#bibBack").onclick = cerrarBiblioteca;
    // "Del PC" solo tiene sentido en la APK: el descubrimiento lo hace un
    // plugin nativo y en el ordenador el botón estorba.
    const btnPc = $x('#bibPc');
    if (btnPc) {
      btnPc.hidden = !puedeTraerDelPc();
      btnPc.onclick = abrirPc;
    }
    $x('#pcCerrar')?.addEventListener('click', () => $x('#pcDialog')?.close());
    $x('#pcBuscar')?.addEventListener('click', () => void refrescarPc());
    $x('#pcTraerTodas')?.addEventListener('click', () => void traerTodas());
    $x('#pcConectar')?.addEventListener('click', () => void conectarPcManual());
    $x('#pcDireccion')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); void conectarPcManual(); }
    });
    $x("#bibNueva").onclick = () => {
      cerrarBiblioteca();
      libNew();
    };
    // El diálogo de "clases en diseño" (lo crea initExtras, en main.js) tiene
    // sus propios botones: cerrar y empezar una clase nueva. Sin esto no
    // hacían nada.
    $x("#libClose").onclick = () => $x("#libDialog").close();
    $x("#libNew").onclick = () => {
      libNew();
      libRender();
    };
    // La otra lista, la de clases a medio diseñar. Es distinto de esta pantalla (allí
    // solo hay puntos y notas, sin música), pero no debe desaparecer.
    $x("#bibDiseno").onclick = () => {
      if (chart.getPoints().length || state.classId) libSaveCurrent();
      libRender();
      $x("#libDialog").showModal();
    };
    $x("#bibFiltro")?.addEventListener('input', () => void pintarBiblioteca());
    $x("#bibViewGrid")?.addEventListener('click', () => {
      $x("#bibLista")?.classList.remove('is-list');
      $x("#bibViewGrid")?.classList.add('is-active');
      $x("#bibViewList")?.classList.remove('is-active');
    });
    $x("#bibViewList")?.addEventListener('click', () => {
      $x("#bibLista")?.classList.add('is-list');
      $x("#bibViewList")?.classList.add('is-active');
      $x("#bibViewGrid")?.classList.remove('is-active');
    });
    $x("#bibVacioNueva")?.addEventListener('click', () => $x("#bibNueva")?.click());
    $x("#bibOrden").onclick = () => {
      // El orden va dando vueltas: recientes, A-Z y más largas.
      const i = BIB_ORDENES.findIndex((o) => o.id === bibOrden);
      bibOrden = BIB_ORDENES[(i + 1) % BIB_ORDENES.length].id;
      void pintarBiblioteca();
    };
    $x("#bibEscanear").onclick = async () => {
      const r = await escanearCarpeta();
      if (r.cancelado) return;
      if (!r.ok) {
        setStatus('Aquí no se pueden leer carpetas del disco', 5000);
        return;
      }
      if (!r.nombres.length) {
        setStatus('En esa carpeta no hay ningún archivo .cadence', 4000);
        return;
      }
      carpetaEscaneada = { nombres: r.nombres, dir: r.dir, recordada: true };
      setStatus(`${r.nombres.length} clase(s) encontradas en la carpeta`, 4000);
      await pintarBiblioteca();
    };
  }

  /**
   * Recupera la clase en la que se estaba trabajando: la última de la
   * biblioteca, si sigue estando. Se llama al arrancar.
   */
  function restauraClaseActual() {
    const cur = localStorage.getItem(CUR_KEY + '.cur'), a = lib.all();
    if (cur && a.some((c) => c.id === cur)) state.classId = cur;
    if (!state.classId && chart.getPoints().length) libSaveCurrent();
  }

  return {
    guardarClaseActual: libSaveCurrent,
    archivoABiblioteca,
    abrirBiblioteca,
    cerrarBiblioteca,
    bibliotecaAbierta,
    recogerClases,
    conectaBiblioteca,
    restauraClaseActual,
  };
}
