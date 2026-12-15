// src/tauri-bridge.js — Puente entre la interfaz web y Tauri v2.
//
// Expone `window.cadence` con la misma forma que `electron/preload.cjs`
// cuando la aplicación corre dentro de Tauri (`window.__TAURI__`).
// Si corre en navegador normal o en Electron, no hace nada.

(function initTauriBridge() {
  if (typeof window === 'undefined') return;
  if (window.cadence) return; // Ya existe (Electron)
  const tauri = window.__TAURI__;
  if (!tauri || !tauri.core || !tauri.event) return;

  const { invoke } = tauri.core;
  const { listen } = tauri.event;

  function on(channel, callback) {
    let unlistenFn = null;
    let cancelled = false;
    listen(channel, (event) => callback(event.payload)).then((fn) => {
      if (cancelled) fn();
      else unlistenFn = fn;
    });
    return () => {
      cancelled = true;
      if (unlistenFn) unlistenFn();
    };
  }

  /** Bytes a base64: el IPC de Tauri viaja en JSON y un array de números es
      mucho más grande que el mismo contenido en base64. */
  function aBase64(bytes) {
    let bin = '';
    const trozo = 0x8000; // de 32 KB en 32 KB: si se hace de golpe, revienta
    for (let i = 0; i < bytes.length; i += trozo) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + trozo));
    }
    return btoa(bin);
  }

  /**
   * Abre un archivo de salida y devuelve el mismo objeto que un spool: escribe
   * por trozos en el archivo del usuario y, al cerrar, devuelve su tamaño.
   * @param {string} destino ruta completa ya elegida
   */
  async function abrirEscritura(destino) {
    const id = await invoke('video_abrir', { destino });
    if (!id) return null;
    let pos = 0;
    return {
      saved: true,
      ruta: destino,
      name: destino.split(/[\\/]/).pop(),
      async write(bytes) {
        const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(await bytes.arrayBuffer());
        const ok = await invoke('video_escribir', { id, datos: aBase64(b) });
        if (ok) pos += b.byteLength;
      },
      async patch(at, bytes) {
        const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(await bytes.arrayBuffer());
        await invoke('video_parchear', { id, at, datos: aBase64(b) });
      },
      async file() {
        const r = await invoke('video_cerrar', { id });
        return { size: r ? r.size : pos };
      },
      async cleanup() {},
      async abort() {
        await invoke('video_abortar', { id });
      },
    };
  }

  window.cadence = {
    // En la APK de Android el puente también existe, pero no hay diálogos del
    // sistema ni menú: los archivos se abren con <input type="file">. Solo se
    // declara "escritorio" donde de verdad lo es.
    enEscritorio: !/Android|iPhone|iPad|iPod/i.test(
      typeof navigator !== 'undefined' ? navigator.userAgent : ''
    ),
    abrirArchivo: () => invoke('abrir_archivo'),
    leerArchivo: async (ruta) => {
      const arr = await invoke('leer_archivo', { ruta });
      return arr ? new Uint8Array(arr) : null;
    },
    /**
     * Pregunta dónde guardar y devuelve la ruta completa.
     * En el móvil no hay diálogo: la respuesta es la ruta de la carpeta de la
     * app, para que la interfaz pueda decir exactamente dónde ha quedado.
     * @param {string} nombre
     * @param {string} [extension]
     * @returns {Promise<string|null>}
     */
    elegirDestino: (nombre, extension) => invoke('elegir_destino', { nombre, extension }),
    guardarProyecto: (nombre, contenido) => invoke('guardar_proyecto', { nombre, contenido }),
    guardarVideo: (nombre) => invoke('guardar_video', { nombre }),
    escribirVideo: abrirEscritura,
    escribirEnRuta: abrirEscritura,
    // Compartir la biblioteca con el móvil por la wifi local.
    compartirIndice: (entradas) => invoke('compartir_indice', { entradas }),
    compartirArchivo: async (nombre, bytes) => {
      const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
      return invoke('compartir_archivo', { nombre, datos: aBase64(b) });
    },
    estadoCompartir: () => invoke('compartir_estado'),
    onAbrir: (fn) => on('cadence:abrir', fn),
    onGuardar: (fn) => on('cadence:guardar', fn),
    onGuardarClase: (fn) => on('cadence:guardar-clase', fn),
    onGuardado: (fn) => on('cadence:guardado', fn),
  };
})();
