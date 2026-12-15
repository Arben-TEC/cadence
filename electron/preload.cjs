// electron/preload.js — el único puente entre la página y el sistema.
//
// contextBridge expone un objeto pequeño y explícito, no `ipcRenderer` entero: la
// página es código que corre en un renderer, y darle acceso directo a IPC sería
// darle acceso al proceso principal. Aquí solo hay lo que de verdad necesita:
//
//   · enEscritorio        → si va dentro de Electron o abierto en el navegador
//   · abrirArchivo()      → diálogo "abrir" → {path, kind}
//   · leerArchivo(ruta)   → bytes de un fichero ya autorizado por el usuario
//   · guardarProyecto(n,c)→ diálogo "guardar como", escribe el contenido → ruta
//   · guardarVideo(nombre)→ diálogo "guardar como" para el MP4 → ruta
//   · escribirVideo(ruta) → destino de escritura del vídeo, con la misma forma
//                           que el spool de OPFS del navegador (write/patch/file/
//                           cleanup/abort), de modo que mp4.js no sabe dónde está
//   · compartirIndice / compartirArchivo → publica la biblioteca para que el
//                           móvil la vea por la wifi y se la traiga sin cables
//   · onAbrir / onGuardar / onGuardado → lo que pide el menú, y dónde ha quedado
//                           una descarga (PNG, JSON, clase .cadence)
//
// Cuando la app se abre con doble clic en index.html (sin instalar), este objeto
// no existe: la página lo comprueba y sigue con <input type="file"> y la descarga
// por <a download>, que es como funcionaba antes.

const { contextBridge, ipcRenderer } = require('electron');

/** Envuelve un canal del proceso principal como suscripción con su `quitar`. */
function on(channel, callback) {
  const listener = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

/**
 * Destino de escritura de vídeo sobre el archivo del usuario.
 *
 * Tiene la misma forma que el spool de OPFS del navegador (write / patch / file /
 * cleanup / abort), de modo que mp4.js no necesita saber dónde está corriendo.
 *
 * Nota: `contextBridge` clona el objeto al devolverlo, así que aquí no puede
 * haber un `get pos()` vivo como en el spool del navegador: quedaría congelado en
 * su primer valor. No pasa nada, porque el muxer lleva su propia cuenta de
 * posiciones y el tamaño real llega en `file()`.
 *
 * @param {string} destino ruta elegida por el usuario
 * @returns {Promise<object|null>} null si el archivo no se pudo abrir
 */
async function escribirVideo(destino) {
  const id = await ipcRenderer.invoke('cadence:video-abrir', destino);
  if (!id) return null;
  let pos = 0;
  return {
    saved: true,
    name: destino.split(/[\\/]/).pop(),
    async write(bytes) {
      const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(await bytes.arrayBuffer());
      const ok = await ipcRenderer.invoke('cadence:video-escribir', id, b);
      if (ok) pos += b.byteLength;
    },
    async patch(at, bytes) {
      const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(await bytes.arrayBuffer());
      await ipcRenderer.invoke('cadence:video-parchear', id, at, b);
    },
    async file() {
      const r = await ipcRenderer.invoke('cadence:video-cerrar', id);
      return { size: r ? r.size : pos };
    },
    // El archivo ya está en su sitio y es del usuario: no hay nada que borrar.
    async cleanup() {},
    // Una exportación cancelada deja un MP4 sin cerrar; se borra para no dejar
    // un archivo que no se puede reproducir.
    async abort() { await ipcRenderer.invoke('cadence:video-abortar', id); },
  };
}

contextBridge.exposeInMainWorld('cadence', {
  enEscritorio: true,
  abrirArchivo: () => ipcRenderer.invoke('cadence:abrir-dialogo'),
  /**
   * Bytes de un fichero que el usuario ya eligió (por el diálogo, o por doble
   * clic en el icono). El proceso principal solo sirve lo que ha autorizado.
   * @param {string} ruta
   * @returns {Promise<Uint8Array|null>}
   */
  leerArchivo: (ruta) => ipcRenderer.invoke('cadence:leer-archivo', ruta),
  /** Pide dónde guardar el proyecto y lo escribe; devuelve la ruta o null. */
  guardarProyecto: (nombre, contenido) => ipcRenderer.invoke('cadence:guardar-dialogo', nombre, contenido),
  guardarVideo: (nombre) => ipcRenderer.invoke('cadence:guardar-video', nombre),
  escribirVideo,
  /**
   * Compartir la biblioteca con el móvil en la red local. La página manda la
   * lista (con nombre, duración, etc.) y los bytes de los .cadence que el
   * proceso principal todavía no tenga. El servidor solo escucha en la wifi:
   * no sale a internet.
   */
  compartirIndice: (entradas) => ipcRenderer.invoke('cadence:compartir-indice', entradas),
  compartirArchivo: (nombre, bytes) => ipcRenderer.invoke('cadence:compartir-archivo', nombre, bytes),
  estadoCompartir: () => ipcRenderer.invoke('cadence:compartir-estado'),
  onAbrir: (fn) => on('cadence:abrir', fn),
  onGuardar: (fn) => on('cadence:guardar', fn),
  onGuardarClase: (fn) => on('cadence:guardar-clase', fn),
  onGuardado: (fn) => on('cadence:guardado', fn),
});