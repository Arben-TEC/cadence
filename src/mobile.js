// src/mobile.js — lo que cambia cuando la app corre dentro de una carcasa
// nativa (Capacitor: Android e iOS).
//
// En un navegador y en Electron, guardar un archivo es descargar: un
// <a download>. En una WebView de móvil eso no existe, así que hay que escribir
// el archivo en el disco del dispositivo y ofrecer compartirlo (a la galería, a
// Archivos, a un correo…). Este módulo es el único que sabe la diferencia.
//
// También centraliza los plugins: si someday se compila en otro sitio, aquí se
// toca una vez.

/** El puente de Capacitor, o null si la app va en un navegador, en Electron o en Tauri. */
export const nativo = globalThis.Capacitor ?? null;

/** ¿La app corre dentro de la carcasa de Capacitor (la APK antigua)? */
export const enCapacitor = !!nativo?.isNativePlatform?.();

/** ¿Hay un Tauri detrás? (el escritorio y la APK nueva). */
export const enTauri = !!globalThis.__TAURI__?.core?.invoke;

/** El WebView de Android/iOS se reconoce por el user-agent, sin esperar a nada. */
function uaDeMovil() {
  return typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}

/** ¿Estamos en un móvil o tableta, con cualquiera de las dos carcasas? */
export const enMovil = enCapacitor || (enTauri && uaDeMovil());

/**
 * El puente que añade MainActivity.kt en la APK de Tauri: modo inmersivo y
 * orientación. No existe en el escritorio, así que se comprueba en cada llamada
 * (el objeto se inyecta al crear la WebView, no al importar este módulo).
 * @returns {Object|null}
 */
function puenteAndroid() {
  const puente = globalThis.cadenceNativo;
  return enTauri && typeof puente?.pantallaCompleta === 'function' ? puente : null;
}

/**
 * Carpetas de Filesystem. Se escriben a pelo en vez de usar `Filesystem.Directory`
 * porque esas constantes solo se exportan desde el módulo del plugin: el objeto
 * que cuelga de `Capacitor.Plugins.Filesystem` no las tiene, y usarlas devolvía
 * `undefined` y una ruta sin carpeta.
 *
 * Se usa DATA, la carpeta privada de la app: en Android 11+ la carpeta pública
 * Documents está bloqueada por el almacenamiento protegido y no se puede leer
 * después, así que el archivo se escribiría y no se podría volver a abrir.
 */
const DIR_DOCUMENTS = 'DATA';

/** Carga perezosa de un plugin: si no está, se avisa en vez de romperse. */
async function plugin(nombre) {
  try {
    // Los plugins registrados por Capacitor viven en globalThis.Capacitor.Plugins.
    return nativo?.Plugins?.[nombre] ?? null;
  } catch {
    return null;
  }
}

/**
 * Escribe un archivo en el almacenamiento del móvil.
 * @param {Blob} blob
 * @param {string} nombre ruta con barra, dentro de Documents
 * @returns {Promise<string|null>} uri del archivo, o null si no se pudo
 */
async function escribirEnDispositivo(blob, nombre) {
  const fs = await plugin('Filesystem');
  if (!fs) return null;
  // Filesystem no acepta un Blob, y en móvil no hay <a download>: se pasa base64.
  // Se guarda en DATA, la carpeta privada de la app: en Android 11+ la carpeta
  // pública Documents está bloqueada por el almacenamiento protegido y no se puede
  // leer después, así que el archivo se escribiría y no se podría volver a abrir.
  const res = await fs.writeFile({
    path: nombre,
    data: await blobToBase64(blob),
    directory: 'DATA',
    recursive: true,
  });
  return res?.uri || null;
}

/** Un Blob a base64, sin pasar por FileReader si se puede evitar. */
async function blobToBase64(blob) {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  const trozo = 0x8000; // de 32 KB en 32 KB: si se hace de una vez, revienta
  for (let i = 0; i < buf.length; i += trozo) {
    bin += String.fromCharCode.apply(null, buf.subarray(i, i + trozo));
  }
  return btoa(bin);
}

/**
 * Abre la hoja de compartir del sistema para que el usuario elija dónde acaba
 * el archivo (galería, Archivos, correo…). En Android, si cancela, el archivo
 * se queda en la carpeta de la app: es el comportamiento normal del sistema.
 * @param {string} nombre
 * @param {string} uri ruta devuelta por escribirEnDispositivo
 */
async function compartir(nombre, uri) {
  const share = await plugin('Share');
  if (!share) return false;
  try {
    await share.share({
      title: nombre,
      files: [uri],
      dialogTitle: `Guardar o enviar ${nombre}`,
    });
    return true;
  } catch {
    return false; // el usuario cerró la hoja
  }
}

/** Cuánto se manda al puente en cada escritura. */
const TROZO_ESCRITURA = 2 * 1024 * 1024; // 2 MB

/**
 * Guarda un archivo con el nombre dado, por el camino que toque en cada sitio.
 *
 * Tauri (escritorio y APK): se pregunta dónde guardar —o se usa la carpeta
 * pública de la app en el móvil—, se escribe por trozos y se devuelve la ruta
 * exacta. En escritorio es el diálogo del sistema; en Android es
 * `Android/data/<paquete>/files/Download/Cadence`, que se ve por USB.
 *
 * Capacitor: se escribe en el almacenamiento y se ofrece compartir.
 * Navegador: <a download> (el navegador decide la carpeta).
 *
 * @param {Blob} blob
 * @param {string} filename
 * @returns {Promise<{modo:'guardado'|'compartido'|'descarga'|'cancelado'|'fallo', ruta?:string, error?:string}>}
 */
export async function guardaArchivo(blob, filename) {
  // 1. Tauri: hay un backend que sabe la ruta final y sabe escribirla.
  const puente = globalThis.cadence;
  if (puente?.elegirDestino && puente?.escribirEnRuta) {
    try {
      const extension = (filename.match(/\.([A-Za-z0-9]+)$/) || [])[1] || '';
      const ruta = await puente.elegirDestino(filename, extension);
      if (!ruta) return { modo: 'cancelado' };
      const spool = await puente.escribirEnRuta(ruta);
      if (!spool) return { modo: 'fallo', error: 'No se pudo abrir el archivo de destino' };
      try {
        for (let at = 0; at < blob.size; at += TROZO_ESCRITURA) {
          await spool.write(blob.slice(at, at + TROZO_ESCRITURA));
        }
        await spool.file();
      } catch (err) {
        try { await spool.abort?.(); } catch { /* ya cerrado */ }
        throw err;
      }
      return { modo: 'guardado', ruta };
    } catch (err) {
      return { modo: 'fallo', error: String(err?.message || err) };
    }
  }

  // 2. Capacitor: el plugin escribe y luego se ofrece la hoja de compartir.
  if (enCapacitor) {
    let uri = null;
    try {
      uri = await escribirEnDispositivo(blob, filename);
    } catch {
      uri = null;
    }
    if (!uri) return { modo: 'fallo' };
    // Se ofrece compartir; si el usuario lo cierra, el archivo sigue escrito en
    // la carpeta de la app, así que no se pierde.
    return (await compartir(filename, uri))
      ? { modo: 'compartido', ruta: uri }
      : { modo: 'guardado', ruta: uri };
  }

  // 3. Navegador (y Electron, que lo convierte en su propio diálogo).
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return { modo: 'descarga', ruta: filename };
}

/**
 * Ruta que se le puede enseñar al usuario después de guardar, o '' si solo se
 * conoce el nombre del archivo (el navegador decide la carpeta y no la cuenta).
 * @param {{modo:string, ruta?:string}|null|undefined} guardado
 * @returns {string}
 */
export function rutaVisible(guardado) {
  if (!guardado) return '';
  if (guardado.modo !== 'guardado' && guardado.modo !== 'compartido') return '';
  return guardado.ruta || '';
}

/* ------------------------------------------------------------------ */
/* escritura por trozos (vídeo)                                        */
/* ------------------------------------------------------------------ */

// Grabar una clase de 45 min son cientos de megabytes. Montarlo entero en
// memoria mata la app en un teléfono, así que en móvil el MP4 se va escribiendo
// en el archivo del usuario a medida que se codifica, y en memoria solo queda el
// trozo que no se ha escrito todavía.
//
// El plugin solo puede añadir al final (appendFile), no buscar una posición. Se
// compensa así: los 16 primeros bytes del MP4 (ftyp y la cabecera de mdat, que
// el montador parchea al cerrar) se guardan en memoria hasta el final, y se
// escriben los primeros. Todo lo demás va directo al archivo, en orden.

/** Cuánto se acumula antes de llamar al puente. */
const TROZO = 2 * 1024 * 1024; // 2 MB
/** Bytes de cabecera que el montador parchea (ftyp 8 + mdat 8). */
const CABECERA = 16;

/**
 * Un destino de escritura con la misma forma que el spool de OPFS, pero
 * apoyado en el archivo del usuario y solo añadiendo al final.
 *
 * `patch()` solo puede tocar la cabecera; el montador de MP4 no parchea nada más
 * (los offsets del índice van al final, en el moov). Si algún día hiciera falta
 * otra posición, se lanza el error en vez de escribir corrupto.
 *
 * @param {string} nombre nombre final del archivo
 * @returns {Promise<object|null>} null si el plugin no está o no se puede abrir
 */
export async function abrirSpoolVideo(nombre) {
  const fs = await plugin('Filesystem');
  if (!fs) return null;
  const ruta = nombre;
  const opciones = { path: ruta, directory: DIR_DOCUMENTS, recursive: true };

  try {
    // Se empieza de cero: si quedó un archivo de una exportación anterior, no se
    // le añade encima (el MP4 quedaría corrupto).
    await fs.deleteFile(opciones).catch(() => { /* no existía */ });
    await fs.writeFile({ ...opciones, data: '' });
  } catch {
    return null;
  }

  // La cabecera se reservoir en un búfer fijo y se va llenando hasta CABECERA
  // bytes. No sirve con "el primer write": el montador escribe ftyp y el
  // marcador de mdat por separado, y entonces la cabecera se quedaba a medias y
  // el patch se salía de rango.
  const cabecera = new Uint8Array(CABECERA);
  let enCabecera = 0;
  let cola = []; // trozos aún sin escribir
  let enCola = 0;
  let pos = 0;
  let escribiendo = Promise.resolve();
  let cerrado = false;

  /** Vuelca lo acumulado al archivo. */
  async function volcar(forzar = false) {
    if (!enCola || (!forzar && enCola < TROZO)) return;
    const trozo = cola.length === 1 ? cola[0] : concat(cola);
    cola = [];
    enCola = 0;
    // La conversion a base64 necesita await, y las flechas de then() no lo son:
    // por eso el async va aquí y no dentro del then.
    const datos = await blobToBase64(new Blob([trozo]));
    escribiendo = escribiendo.then(() => fs.appendFile({ ...opciones, data: datos }));
    await escribiendo;
  }

  return {
    // El archivo ES el MP4 terminado: no hay que descargarlo al final.
    saved: true,
    name: nombre,
    get pos() { return pos; },
    async write(bytes) {
      if (cerrado) return;
      const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(await bytes.arrayBuffer());
      pos += b.byteLength;
      if (enCabecera < CABECERA) {
        const cabe = b.subarray(0, CABECERA - enCabecera);
        cabecera.set(cabe, enCabecera);
        enCabecera += cabe.byteLength;
        const resto = b.subarray(cabe.byteLength);
        if (resto.byteLength) { cola.push(resto); enCola += resto.byteLength; }
      } else {
        cola.push(b);
        enCola += b.byteLength;
      }
      await volcar();
    },
    async patch(at, bytes) {
      // Solo la cabecera: es lo único que el montador parchea, y está en
      // memoria hasta el final precisamente por esto.
      if (at + bytes.byteLength > CABECERA) {
        throw new Error(`No se puede escribir en la posición ${at} de un archivo que solo crece`);
      }
      const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(await bytes.arrayBuffer());
      cabecera.set(b, at);
    },
    async file() {
      cerrado = true;
      // La cabecera va primero, y es justo lo que se había reservado.
      if (enCabecera) {
        cola.unshift(cabecera.subarray(0, enCabecera));
        enCola += enCabecera;
      }
      await volcar(true);
      return { size: pos, uri: await fs.getUri(opciones).then((r) => r.uri).catch(() => null) };
    },
    async cleanup() {},
    // Una exportación cancelada deja un MP4 sin cerrar: se borra, porque un
    // archivo que no se puede reproducir es peor que ningún archivo.
    async abort() {
      cerrado = true;
      cola = [];
      enCola = 0;
      await escribiendo.catch(() => { /* da igual */ });
      await fs.deleteFile(opciones).catch(() => { /* ya no estaba */ });
    },
  };
}

/** Une varios Uint8Array en uno. */
function concat(pedazos) {
  const total = pedazos.reduce((n, p) => n + p.byteLength, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of pedazos) { out.set(p, at); at += p.byteLength; }
  return out;
}

/* ------------------------------------------------------------------ */
/* el botón atrás del móvil                                            */
/* ------------------------------------------------------------------ */

/**
 * Botón "atrás" de Android: retrocede un paso dentro de la app (pantalla completa
 * → Mis clases o editor → portada) y solo cierra la app cuando ya no queda nada
 * a lo que volver.
 *
 * En cuanto hay un oyente, el plugin deja de cerrar la app por su cuenta, así que
 * cuando `pasoAtras` dice que no ha hecho nada (estamos en la portada) se cierra
 * a mano con exitApp().
 *
 * @param {() => boolean} pasoAtras devuelve true si ha gestionado el gesto
 */
export async function manejarAtras(pasoAtras) {
  // Tauri: el plugin "app" del núcleo avisa de la tecla atrás de Android.
  const appTauri = globalThis.__TAURI__?.app;
  if (appTauri?.onBackButtonPress) {
    try {
      await appTauri.onBackButtonPress(() => {
        if (!pasoAtras()) appTauri.exit?.(0);
      });
      return;
    } catch {
      /* sin el plugin: queda el comportamiento por defecto */
    }
  }
  const app = await plugin('App');
  if (!app?.addListener) return;
  await app.addListener('backButton', () => {
    if (!pasoAtras()) app.exitApp?.();
  });
}

/* ------------------------------------------------------------------ */
/* girar la pantalla                                                   */
/* ------------------------------------------------------------------ */

/**
 * ¿Se puede girar la pantalla desde la app?
 *
 * En la APK de Capacitor, con su plugin nativo; en la de Tauri, con el puente de
 * MainActivity.kt. En un navegador depende del navegador:
 * `screen.orientation.lock()` solo existe en algunos y en Chrome de Android no
 * funciona ni dentro de pantalla completa. Por eso el botón de girar se esconde
 * cuando no puede hacer nada, en vez de dejar un botón muerto.
 *
 * @returns {boolean}
 */
export function sePuedeGirar() {
  return enCapacitor || !!puenteAndroid();
}

/**
 * Fija la orientación de la pantalla.
 * @param {'vertical'|'horizontal'|'auto'} modo
 * @returns {Promise<boolean>} si se ha podido pedir
 */
export async function girarPantalla(modo) {
  if (!enCapacitor) {
    const android = puenteAndroid();
    if (!android) return false;
    try {
      android.girar(modo);
      return true;
    } catch {
      return false;
    }
  }
  try {
    if (nativo?.getPlatform?.() === 'ios') {
      const o = screen.orientation;
      if (!o) return false;
      if (modo === 'auto') o.unlock?.();
      else await o.lock(modo === 'vertical' ? 'portrait-primary' : 'landscape-primary');
      return true;
    }
    const nat = await plugin('PantallaCompleta');
    if (!nat?.girar) return false;
    await nat.girar({ modo });
    return true;
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* pantalla completa de verdad                                          */
/* ------------------------------------------------------------------ */

/**
 * Pide (o devuelve) la pantalla completa del sistema.
 *
 * En el navegador y en Electron esto ya lo hace `requestFullscreen`. En una
 * WebView de Android, pedir pantalla completa no quita las barras del sistema,
 * así que la pantalla "llena" se queda con el reloj y la barra de navegación
 * encima. Para eso está el código nativo: el plugin `PantallaCompleta` si la
 * carcasa es Capacitor, y el puente `cadenceNativo` si es Tauri. Los dos ponen
 * la actividad en modo inmersivo (las barras se esconden y vuelven solas si el
 * usuario desliza el dedo desde el borde).
 *
 * En iOS el equivalente es el plugin StatusBar, que sí está instalado.
 *
 * Nunca lanza: si no se puede, la app sigue funcionando con la pantalla que haya.
 *
 * @param {boolean} activar
 * @returns {Promise<boolean>} si se ha pedido con éxito
 */
export async function pantallaCompleta(activar) {
  if (!enCapacitor) {
    const android = puenteAndroid();
    if (!android) return false;
    try {
      android.pantallaCompleta(!!activar);
      return true;
    } catch {
      return false;
    }
  }
  try {
    if (nativo?.getPlatform?.() === 'ios') {
      const sb = await plugin('StatusBar');
      if (!sb) return false;
      if (activar) await sb.hide?.();
      else await sb.show?.();
      return true;
    }
    const nat = await plugin('PantallaCompleta');
    if (!nat) return false;
    if (activar) await nat.activar?.();
    else await nat.desactivar?.();
    return true;
  } catch {
    return false;
  }
}