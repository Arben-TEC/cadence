// src/avisos.js — los avisos que aparecen encima de la app.
//
// Antes, lo que la app tenía que decir era una línea de texto en el pie de la
// página (`#statusMsg`). Esa línea se pisa: el autoguardado, la detección del
// BPM y la carga del audio escriben en ella a la vez, y el mensaje importante
// desaparece en dos segundos.
//
// Aquí hay dos cosas:
//
//  1. Un aviso flotante (un "toast") que se apila arriba a la derecha, con
//     colores por tipo, y que no se pisa con nada.
//  2. Un guardián de errores: `window.onerror` y `unhandledrejection` estaban
//     en el aire. Una excepción en un manejador de eventos dejaba la app en
//     un estado raro y sin explanation alguna. Con el guardián, el usuario ve
//     qué ha pasado y el developers tiene el detalle en la consola.

/** @type {HTMLElement|null} */
let contenedor = null;

/**
 * Crea (o devuelve) el contenedor de avisos.
 * @returns {HTMLElement|null}
 */
function contenedorAvisos() {
  if (contenedor && contenedor.isConnected) return contenedor;
  if (typeof document === 'undefined') return null;
  contenedor = document.createElement('div');
  contenedor.className = 'avisos';
  contenedor.setAttribute('role', 'status');
  contenedor.setAttribute('aria-live', 'polite');
  document.body.appendChild(contenedor);
  return contenedor;
}

/**
 * Muestra un aviso flotante.
 * @param {string} mensaje
 * @param {'info'|'ok'|'aviso'|'error'} [tipo='info']
 * @param {number} [ms=3200] milisegundos que dura (0 = hasta que se cierre)
 * @returns {HTMLElement|null} el nodo del aviso
 */
export function aviso(mensaje, tipo = 'info', ms = 3200) {
  const cont = contenedorAvisos();
  if (!cont) return null;
  const texto = String(mensaje ?? '');
  if (!texto) return null;

  const nodo = document.createElement('div');
  nodo.className = `aviso aviso-${tipo}`;
  const icono = document.createElement('span');
  icono.className = 'avico-icono';
  icono.setAttribute('aria-hidden', 'true');
  icono.textContent = tipo === 'error' ? '!' : tipo === 'ok' ? '✓' : tipo === 'aviso' ? '▲' : 'i';
  const cuerpo = document.createElement('span');
  cuerpo.className = 'aviso-texto';
  cuerpo.textContent = texto;
  const cerrar = document.createElement('button');
  cerrar.className = 'aviso-cerrar';
  cerrar.type = 'button';
  cerrar.setAttribute('aria-label', 'Cerrar el aviso');
  cerrar.textContent = '×';
  cerrar.addEventListener('click', () => nodo.remove());
  nodo.append(icono, cuerpo, cerrar);
  cont.appendChild(nodo);

  // Que la entrada se note: la tarjeta entra desde arriba y se va sola.
  requestAnimationFrame(() => nodo.classList.add('is-visible'));

  if (ms > 0) {
    setTimeout(() => {
      nodo.classList.add('is-saliente');
      setTimeout(() => nodo.remove(), 260);
    }, ms);
  }
  // Como máximo cinco avisos visibles: se quita el más viejo.
  const antes = cont.querySelectorAll('.aviso');
  if (antes.length > 4) antes[0].remove();
  return nodo;
}

/**
 * Instala el guardián de errores.
 *
 * Con `ignorar` se puede filtrar lo que no es nuestro (por ejemplo, el
 * `AbortError` que lanza el navegador al cancelar una descarga).
 *
 * @param {(msg:string, err:unknown)=>void} [alAvisar] callback para el aviso
 * @returns {() => void} para desinstalarlo
 */
export function vigilaErrores(alAvisar) {
  if (typeof window === 'undefined') return () => {};

  const avisa = (msg, err) => {
    try {
      if (alAvisar) alAvisar(msg, err);
      else aviso(msg, 'error', 6000);
    } catch {
      /* si el aviso también falla, no hay nada más que hacer */
    }
  };

  const onError = (ev) => {
    const err = ev.error;
    const msg = err?.message ? String(err.message) : String(ev.message || 'Error desconocido');
    // El navegador emite este aviso cuando hay varios callbacks de
    // ResizeObserver pendientes: es ruido del render, no un error de la app.
    if (/ResizeObserver loop/i.test(msg)) return;
    console.error('[cadence]', err || msg);
    avisa('Algo ha fallado: ' + msg, err);
  };
  const onRejection = (ev) => {
    const razon = ev.reason;
    const msg = razon?.message ? String(razon.message) : String(razon || 'Promesa rechazada');
    if (/abort/i.test(msg)) return; // cancelaciones normales
    if (/ResizeObserver loop/i.test(msg)) return;
    console.error('[cadence]', razon);
    avisa('Algo ha fallado: ' + msg, razon);
  };

  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);
  return () => {
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRejection);
  };
}
