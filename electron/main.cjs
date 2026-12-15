// electron/main.js — proceso principal de Cadence.
//
// La app es un único index.html sin dependencias, así que aquí no hay lógica de
// negocio: se le da a la página lo que un `file://` en el navegador no da
// (ventana de escritorio, menús, diálogos de archivo de verdad, integraciones del
// sistema) y se mantiene el resto igual que en la web.
//
// Decisiones que importan:
//
// · La página se sirve con un protocolo propio `app://` en lugar de `file://`.
//   Con `file://` el origen es opaco y el autoguardado (localStorage) no es
//   fiable; con un esquema registrado hay un origen real y el proyecto sobrevive
//   entre sesiones en la carpeta de datos del usuario.
//
// · Las descargas (PNG, JSON, MP4) pasan por un diálogo de "guardar como". Sin
//   esto Electron las deja caer en silencio en la carpeta de descargas, que es lo
//   más sorprende de una app de escritorio.
//
// · Sin nodeIntegration y con un preload mínimo: la página sigue siendo la misma
//   web que se abre en el navegador, sin superficie de Node.

const {
  app, BrowserWindow, Menu, dialog, shell, protocol, nativeTheme, session, ipcMain,
} = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const transferencia = require('./transfer.cjs');

// Un fallo al arrancar se ve como un diálogo de error sin detalle. Se anota en
// un archivo de la carpeta de datos del usuario, que es lo único que se puede
// pedir que mande quien no tiene Node a mano.
function anotarFallo(err) {
  try {
    const destino = path.join(app.getPath('userData'), 'errores.log');
    fs.appendFileSync(destino, new Date().toISOString() + '\n' + String((err && err.stack) || err) + '\n\n');
    return destino;
  } catch {
    return null;
  }
}

process.on('uncaughtException', (err) => {
  const destino = anotarFallo(err);
  if (destino) {
    dialog.showErrorBox(
      'Cadence no pudo arrancar',
      'Se ha guardado el detalle en:\n' + destino + '\n\n' + String(err && err.message ? err.message : err)
    );
  }
  app.exit(1);
});

/*
 * Modo portable: si junto al ejecutable hay una carpeta `datos`, el perfil
 * (localStorage, biblioteca y errores) vive ahí y viaja con la carpeta. La
 * actualización copia los archivos de la app pero deja `datos` intacta. Sin esa
 * carpeta se usa la ruta de siempre (%APPDATA%\Cadence), que es lo correcto para
 * el instalador.
 */
const DATOS_PORTABLES = path.join(path.dirname(process.execPath), 'datos');
if (fs.existsSync(DATOS_PORTABLES)) {
  try { app.setPath('userData', DATOS_PORTABLES); } catch { /* no crítico */ }
}

const ORIGIN = 'app://cadence';
// Raíz del paquete: este fichero vive en electron/, pero el HTML y el icono están
// en la raíz (dentro del asar cuando está instalado). Servir desde `__dirname`
// daría un 404 en cuanto la app va empaquetada.
const APP_ROOT = path.join(__dirname, '..');
const APP_DIR = __dirname;

/** Extensiones que la app sabe abrir (proyecto, clase o audio). */
const PROJECT_EXT = '.json';
const AUDIO_EXT = '.mp3';
const CLASE_EXT = '.cadence';
const OPENABLE = new Set([PROJECT_EXT, AUDIO_EXT, CLASE_EXT]);

// Se declara antes de app.ready para que el esquema exista como origen real.
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
  },
]);

/** @type {BrowserWindow | null} */
let win = null;
/** Fichero que se pasó por línea de comandos o por asociación, pendiente de abrir. */
let pendingFile = null;

/* ------------------------------------------------------------------ */
/* protocolo app://                                                     */
/* ------------------------------------------------------------------ */

/** Tipo MIME por extensión. Solo los ficheros que la app puede llegar a pedir. */
function typeOf(file) {
  switch (path.extname(file).toLowerCase()) {
    case '.html': return 'text/html; charset=utf-8';
    case '.css': return 'text/css; charset=utf-8';
    case '.js': return 'text/javascript; charset=utf-8';
    case '.json': return 'application/json; charset=utf-8';
    case '.svg': return 'image/svg+xml';
    case '.png': return 'image/png';
    case '.ico': return 'image/x-icon';
    default: return 'application/octet-stream';
  }
}

/**
 * Ficheros que el usuario ha autorizado a leer.
 *
 * La página no recibe rutas del disco por su cuenta: elige un fichero en el
 * diálogo (o lo abre con doble clic) y el proceso principal anota la ruta. El
 * canal de lectura es un IPC que solo entrega lo que está en esta lista, así que
 * un renderer no puede leer el disco por su cuenta.
 * @type {Set<string>}
 */
const allowedFiles = new Set();

/** Rutas de vídeo elegidas por el usuario en el diálogo «guardar vídeo». */
const allowedVideos = new Set();

/*
 * La verificación del paquete lanza el exe con esta opción para autorizar un
 * archivo de prueba: el diálogo nativo no se puede pulsar desde un test. Solo
 * lo acepta la línea de comandos (el que lanza el proceso), nunca la página.
 */
const dirDePrueba = process.argv.find((a) => a.startsWith('--cadence-test-dir='));
const dirPrueba = dirDePrueba ? path.resolve(dirDePrueba.slice('--cadence-test-dir='.length)) : null;

/** true si el usuario eligió la ruta o si la verificación la autorizó por línea de comandos. */
function videoAutorizado(ruta) {
  return allowedVideos.has(ruta) || !!(dirPrueba && ruta.startsWith(dirPrueba + path.sep));
}

/** Autoriza la lectura de un fichero (y sus subcarpetas, por si acaso). */
function allowFile(file) {
  allowedFiles.add(path.resolve(file));
  return file;
}

/**
 * Caché en memoria de los ficheros servidos por `app://`.
 *
 * La app es un único `index.html` de medio megabyte que no cambia mientras
 * corre. Leerlo del disco en cada petición (y el `loadURL` la pide al
 * arrancar) es trabajo tonto: se lee una vez y se queda en memoria.
 * @type {Map<string, {body: Buffer, type: string}>}
 */
const cacheArchivos = new Map();

/**
 * Política de seguridad de la página.
 *
 * La app no carga nada de internet: ni scripts, ni fuentes, ni imágenes. Por
 * eso se puede cerrar la puerta del todo: si algún día un fichero importado
 * trajera algo ejecutable, el navegador no lo ejecuta. El script y el estilo
 * van en línea (el bundle es un único fichero), así que necesitan 'unsafe-inline'.
 */
const CSP = [
  "default-src 'self' app: blob: data:",
  "script-src 'self' 'unsafe-inline' app: blob:",
  "style-src 'self' 'unsafe-inline' app:",
  "img-src 'self' data: blob: app:",
  "media-src 'self' data: blob: app: mediastream:",
  "connect-src 'self' app: blob: data:",
  "font-src 'self' data:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

/**
 * Sustituye 'unsafe-inline' del script-src por el hash del script en línea del
 * bundle. El estilo sigue necesitando unsafe-inline, pero el JavaScript no: así un
 * contenido importado que acabara como script no podría ejecutarse.
 */
function cspPara(body, tipo) {
  if (tipo !== 'text/html; charset=utf-8') return CSP;
  const hashes = [];
  const re = /<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(body.toString('utf8')))) {
    // El parser HTML normaliza CRLF a LF antes de calcular el hash: si el
    // bundle se genera con finales de línea de Windows, hay que hacer lo mismo
    // aquí o el navegador bloquea el script aunque el hash sea "correcto".
    const texto = m[1].replace(/\r\n/g, '\n');
    hashes.push(`'sha256-${crypto.createHash('sha256').update(texto).digest('base64')}'`);
  }
  return CSP.replace("'unsafe-inline'", hashes.length ? hashes.join(' ') : "'none'");
}

function registerAppProtocol() {
  protocol.handle('app', async (request) => {
    const { pathname } = new URL(request.url);
    const rel = decodeURIComponent(pathname === '/' || pathname === '' ? '/index.html' : pathname);
    // Sin ..: la página no pide nada fuera de su carpeta y no se le da la opción.
    const target = path.join(APP_ROOT, path.normalize(rel).replace(/^[/\\]+/, ''));
    const dentro = target.startsWith(APP_ROOT + path.sep) || target === APP_ROOT;
    if (!dentro || !fs.existsSync(target) || !fs.statSync(target).isFile()) {
      return new Response('No encontrado', {
        status: 404,
        headers: { 'content-type': 'text/plain; charset=utf-8' },
      });
    }
    const tipo = typeOf(target);
    let entrada = cacheArchivos.get(target);
    if (!entrada) {
      const body = await fs.promises.readFile(target);
      entrada = { body, type: tipo };
      cacheArchivos.set(target, entrada);
    }
    return new Response(entrada.body, {
      headers: {
        'content-type': entrada.type,
        'cache-control': 'no-cache',
        'content-security-policy': cspPara(entrada.body, entrada.type),
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'no-referrer',
      },
    });
  });
}

/**
 * Lee un fichero que el usuario ya ha autorizado, como bytes.
 *
 * No se hace por URL a propósito: una ruta de Windows dentro de una URL se
 * parsea mal (la unidad y las barras) y, además, un esquema propio es otro
 * origen, así que el `fetch` desde la página lo bloquea por CORS. Por IPC no hay
 * URL que construir ni cabeceras que negociar, y el renderer sigue sin poder
 * leer nada que el usuario no haya elegido.
 *
 * @param {string} ruta
 * @returns {Promise<Uint8Array|null>} null si no está autorizada o no se puede leer
 */
async function readAllowedFile(ruta) {
  const resuelta = path.resolve(String(ruta || ''));
  if (!allowedFiles.has(resuelta)) return null;
  try {
    const buf = await fs.promises.readFile(resuelta);
    // Buffer es una vista sobre un pool: se devuelve la vista exacta, no el pool.
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* descargas                                                            */
/* ------------------------------------------------------------------ */

// El index.html exporta con <a download> y blob: URLs. En Electron eso llega
// aquí, y desde aquí se decide dónde guarda el usuario.
//
// OJO con el orden de las dos cosas, que es donde se fue por la braza:
//   · NO hay que llamar a event.preventDefault(). Eso cancela la descarga, y luego
//     item.setSavePath() se aplica a un item ya muerto: el diálogo aparecía, se
//     elegía el sitio y no se escribía nada. El usuario veía el diálogo, cerraba y
//     luego no encontraba el fichero por ninguna parte.
//   · El diálogo lo pone el propio Electron con item.setSaveDialogOptions(). Si el
//     usuario lo cancela, Electron no escribe nada, que es lo que quiere.
function wireDownloads(ses) {
  ses.on('will-download', (event, item) => {
    const ext = path.extname(item.getFilename()) || '';
    const stem = path.basename(item.getFilename(), ext).replace(/[\\/:*?"<>|]/g, '-') || 'cadence';
    const opciones = {
      title: 'Guardar ' + (ext.replace('.', '') || 'archivo'),
      defaultPath: path.join(app.getPath('downloads'), stem + ext),
    };
    if (ext) opciones.filters = [{ name: ext.slice(1).toUpperCase(), extensions: [ext.slice(1)] }];
    try {
      item.setSaveDialogOptions(opciones);
    } catch {
      /* Si el item ya no admite opciones, se guarda donde diga el sistema. */
    }

    // Al terminar se avisa de dónde ha quedado, que si no el usuario se queda con
    // la duda de si se ha guardado o no.
    item.once('done', (cambio) => {
      if (cambio.state !== 'completed') return;
      const ruta = item.getSavePath?.();
      if (ruta) win?.webContents.send('cadence:guardado', ruta);
    });
  });
}

/* ------------------------------------------------------------------ */
/* diálogos de archivo                                                  */
/* ------------------------------------------------------------------ */

/**
 * Abre el diálogo de "abrir" para proyecto o audio. Lo usa el preload, no la
 * página directamente: la página pide, el proceso principal muestra el diálogo.
 * @returns {Promise<{path: string, kind: 'project'|'audio'}|null>}
 */
async function askOpenFile() {
  const ventana = BrowserWindow.getFocusedWindow() || win;
  const { canceled, filePaths } = await dialog.showOpenDialog(ventana, {
    title: 'Abrir en Cadence',
    properties: ['openFile'],
    filters: [
      { name: 'Clases, proyectos y audio', extensions: ['cadence', 'json', 'mp3'] },
      { name: 'Clases de Cadence', extensions: ['cadence'] },
      { name: 'Proyectos de Cadence', extensions: ['json'] },
      { name: 'Audio MP3', extensions: ['mp3'] },
    ],
  });
  if (canceled || !filePaths.length) return null;
  const file = allowFile(filePaths[0]);
  const ext = path.extname(file).toLowerCase();
  const kind = ext === AUDIO_EXT ? 'audio' : ext === CLASE_EXT ? 'clase' : 'project';
  return { path: file, kind };
}

/**
 * Diálogo de "guardar como" del proyecto. Escribe aquí, no en el renderer: el
 * diálogo y el disco son del proceso principal.
 * @param {string} [defaultName] nombre sugerido sin extensión
 * @param {string} [contenido] texto JSON a escribir
 * @returns {Promise<string|null>} ruta escrita o null si se cancela
 */
async function askSaveProject(defaultName = 'clase-cadence', contenido = '') {
  const ventana = BrowserWindow.getFocusedWindow() || win;
  const nombre = path.basename(String(defaultName || 'clase-cadence')) || 'clase-cadence';
  const { canceled, filePath } = await dialog.showSaveDialog(ventana, {
    title: 'Guardar proyecto',
    defaultPath: path.join(app.getPath('documents'), nombre + PROJECT_EXT),
    filters: [{ name: 'Proyecto de Cadence', extensions: ['json'] }],
  });
  if (canceled || !filePath) return null;
  try {
    await fs.promises.writeFile(filePath, String(contenido ?? ''), 'utf8');
    return filePath;
  } catch (err) {
    dialog.showErrorBox('No se pudo guardar', String(err?.message || err));
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* ventana                                                              */
/* ------------------------------------------------------------------ */

async function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 720,
    minHeight: 560,
    show: false,
    backgroundColor: '#0a0e14',
    title: 'Cadence',
    icon: path.join(APP_DIR, 'icon.png'),
    webPreferences: {
      // La página es la misma que corre en el navegador: sin Node dentro.
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      spellcheck: false,
      // La grabación de vídeo usa MediaRecorder + canvas.captureStream(); sin esto
      // Electron estrangula el render cuando la ventana pierde el foco.
      backgroundThrottling: false,
      preload: path.join(APP_DIR, 'preload.cjs'),
    },
  });

  win.once('ready-to-show', () => win.show());
  win.on('closed', () => { win = null; });

  // Si el proceso de la página se queda colgado o se cae, la app no puede
  // quedarse en blanco sin explicar nada. Se avisa y se ofrece recargar: la
  // clase del usuario está en el autoguardado, así que recargar no pierde nada.
  win.webContents.on('unresponsive', () => {
    if (dialog.isVisible?.()) return;
    dialog.showMessageBox(win, {
      type: 'warning',
      title: 'Cadence no responde',
      message: 'Cadence está ocupado y no responde todavía.',
      detail:
        'Si no se recupera solo, recárgalo con Ctrl+R: tu clase está guardada automáticamente.',
      buttons: ['Esperar', 'Recargar'],
      defaultId: 0,
      cancelId: 0,
    }).then((r) => {
      if (r.response === 1) win.reload();
    }).catch(() => {});
  });
  win.webContents.on('render-process-gone', (_e, detalles) => {
    console.error('[cadence] el proceso de la página ha terminado:', detalles);
    dialog.showMessageBox(win, {
      type: 'error',
      title: 'Cadence se ha cerrado por un error',
      message: 'La ventana se ha cerrado inesperadamente.',
      detail:
        'Tu clase está guardada automáticamente. Vuelve a abrirla para seguir donde lo dejaste.\n\n' +
        `Motivo: ${detalles?.reason || 'desconocido'}`,
      buttons: ['Cerrar', 'Volver a abrir'],
      defaultId: 1,
      cancelId: 0,
    }).then((r) => {
      if (r.response === 1) win.reload();
    }).catch(() => {});
  });

  // La ventana no navega a ningún sitio: todo lo que se abre (enlaces) va al
  // navegador del sistema. Sin esto, un enlace malicioso podría llevarnos a
  // una página con el mismo origen `app://` y leer los datos del usuario.
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(ORIGIN)) event.preventDefault();
  });

  // Los enlaces externos (https:, mailto:) van al navegador del sistema, nunca
  // dentro de la ventana de la app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^(https?|mailto):/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  await win.loadURL(ORIGIN + '/index.html');

  if (pendingFile) {
    win.webContents.send('cadence:abrir', pendingFile);
    pendingFile = null;
  }
}

function openOrFocus(file) {
  // Un fichero que llega por asociación o línea de comandos lo autoriza el
  // usuario al hacer doble clic, así que puede leerlo la página.
  if (file) pendingFile = allowFile(file);
  if (win) {
    win.focus();
    if (pendingFile) {
      win.webContents.send('cadence:abrir', pendingFile);
      pendingFile = null;
    }
    return;
  }
  void createWindow();
}

/** Primer argumento de la línea de comandos que sea un fichero abrible. */
function openableFrom(argv) {
  return argv.find((a) => !a.startsWith('-') && OPENABLE.has(path.extname(a).toLowerCase())) || null;
}

/* ------------------------------------------------------------------ */
/* menú                                                                 */
/* ------------------------------------------------------------------ */

function buildMenu() {
  const esMac = process.platform === 'darwin';
  const menu = [
    ...(esMac ? [{ role: 'appMenu' }] : []),
    {
      label: 'Archivo',
      submenu: [
        {
          label: 'Abrir proyecto o MP3…',
          accelerator: 'CmdOrCtrl+O',
          click: () => askOpenFile().then((r) => r && win?.webContents.send('cadence:abrir', r)),
        },
        {
          label: 'Guardar proyecto',
          accelerator: 'CmdOrCtrl+S',
          click: () => win?.webContents.send('cadence:guardar'),
        },
        {
          label: 'Guardar clase completa (.cadence)',
          accelerator: 'CmdOrCtrl+Shift+S',
          click: () => win?.webContents.send('cadence:guardar-clase'),
        },
        {
          label: 'Compartir con el móvil…',
          click: () => {
            const e = transferencia.estadoActual();
            dialog.showMessageBox(win, {
              type: 'info',
              title: 'Pasar las clases al móvil',
              message: e.activo
                ? `Cadence está compartiendo en ${e.ip}`
                : 'No se pudo abrir la red local',
              detail: e.activo
                ? 'En el móvil:\n' +
                  '1. Abre Cadence y entra en «Mis clases».\n' +
                  '2. Pulsa «Del PC».\n' +
                  '3. Elige las clases que quieras traer.\n\n' +
                  'Los dos aparatos tienen que estar en la misma wifi. Si Windows ' +
                  'pregunta por el cortafuegos, permite Cadence en redes privadas.\n\n' +
                  `Equipo: ${e.equipo}\nPuerto: ${e.puerto}`
                : 'Puede que otra copia de Cadence esté usando el puerto, o que el ' +
                  'cortafuegos de Windows lo impida. La app sigue funcionando con normalidad.',
              buttons: ['Cerrar'],
            });
          },
        },
        { type: 'separator' },
        {
          label: 'Abrir carpeta de datos',
          click: () => shell.openPath(app.getPath('userData')),
        },
        { type: 'separator' },
        esMac ? { role: 'close', label: 'Cerrar' } : { role: 'quit', label: 'Salir' },
      ],
    },
    {
      label: 'Edición',
      submenu: [
        { role: 'undo', label: 'Deshacer' },
        { role: 'redo', label: 'Rehacer' },
        { type: 'separator' },
        { role: 'cut', label: 'Cortar' },
        { role: 'copy', label: 'Copiar' },
        { role: 'paste', label: 'Pegar' },
        { role: 'selectAll', label: 'Seleccionar todo' },
      ],
    },
    {
      label: 'Ver',
      submenu: [
        { role: 'reload', label: 'Recargar' },
        { role: 'toggleDevTools', label: 'Herramientas de desarrollo' },
        { type: 'separator' },
        { role: 'resetZoom', label: 'Zoom original' },
        { role: 'zoomIn', label: 'Acercar' },
        { role: 'zoomOut', label: 'Alejar' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: 'Pantalla completa' },
      ],
    },
    {
      label: 'Ayuda',
      submenu: [
        {
          label: 'Acerca de Cadence',
          click: () => {
            dialog.showMessageBox(win, {
              type: 'info',
              title: 'Acerca de Cadence',
              message: `Cadence ${app.getVersion()}`,
              detail:
                'Diseñador de la montaña de intensidad para indoor.\n' +
                'Arben-Tec · Electron ' + process.versions.electron +
                ' (Chromium ' + process.versions.chrome + ')\n\n' +
                'El proyecto se guarda solo en:\n' + app.getPath('userData'),
              buttons: ['Cerrar'],
            });
          },
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(menu));
}

/**
 * Diálogo de "guardar como" para el vídeo.
 * @returns {Promise<string|null>} ruta elegida o null si se cancela
 */
async function askSaveVideo(defaultName = 'clase-cadence-video.mp4') {
  const ventana = BrowserWindow.getFocusedWindow() || win;
  const { canceled, filePath } = await dialog.showSaveDialog(ventana, {
    title: 'Guardar vídeo',
    defaultPath: path.join(app.getPath('videos'), defaultName),
    filters: [{ name: 'Vídeo MP4', extensions: ['mp4'] }],
  });
  if (canceled || !filePath) return null;
  allowedVideos.add(path.resolve(filePath));
  return filePath;
}

/* ------------------------------------------------------------------ */
/* escritura del vídeo a disco                                         */
/* ------------------------------------------------------------------ */

// El export de vídeo va escribiendo mientras graba (ftyp/mdat primero, el índice
// al final). OPFS sirve para eso en la web, pero en el escritorio lo natural es
// escribir en el archivo que eligió el usuario, en el proceso principal: así el
// archivo existe desde el primer segundo y no hay ni copia temporal ni descarga
// posterior de una clase larga en memoria.
//
// Los handle se guardan en un Map con un id corto: cada importación al proceso
// principal tiene que devolver algo serializable, y un FileHandle no lo es.

/** @type {Map<number, {fh: fs.promises.FileHandle, pos: number, name: string, path: string}>} */
const videos = new Map();
let nextVideoId = 1;

/** Abre (creando) el archivo de vídeo y devuelve su id, o lanza si no puede. */
async function openVideo(destino) {
  const resuelta = path.resolve(String(destino || ''));
  // Solo se abre la ruta que el usuario eligió en el diálogo. Sin esto, un
  // renderer comprometido podría truncar o borrar cualquier archivo del disco.
  if (!videoAutorizado(resuelta)) throw new Error('Ruta de vídeo no autorizada');
  const id = nextVideoId++;
  try {
    const fh = await fs.promises.open(destino, 'w');
    videos.set(id, { fh, pos: 0, name: path.basename(destino), path: destino });
    return id;
  } catch (err) {
    throw new Error('No se pudo abrir ' + destino + ': ' + err.message);
  }
}

/** Bytes escritos hasta ahora en un vídeo abierto. */
function videoPos(id) {
  return videos.get(id)?.pos ?? 0;
}

/** Cierra el descriptor y lo saca del Map. */
async function closeVideo(id) {
  const v = videos.get(id);
  if (!v) return null;
  videos.delete(id);
  try { await v.fh.close(); } catch { /* ya cerrado */ }
  return v;
}

/* ------------------------------------------------------------------ */
/* IPC del preload                                                      */
/* ------------------------------------------------------------------ */

function wireIpc() {
  /** Engancha un manejador a un canal, solo para la ventana de la app. */
  const handle = (channel, fn) => {
    ipcMain.handle(channel, (event, ...args) => {
      // Una ventana puede navegar a donde sea si el código se lo pide; los
      // diálogos y la escritura en disco no se ofrecen a quien no sea la nuestra.
      if (!win || event.sender !== win.webContents) return null;
      return fn(...args);
    });
  };
  handle('cadence:abrir-dialogo', askOpenFile);
  handle('cadence:leer-archivo', readAllowedFile);
  handle('cadence:guardar-dialogo', askSaveProject);
  handle('cadence:guardar-video', askSaveVideo);
  // Compartir con el móvil: la página publica la lista y los bytes de cada
  // .cadence; aquí se copian a una carpeta temporal y se sirven por la red.
  handle('cadence:compartir-indice', (entradas) => transferencia.publicarIndice(entradas));
  handle('cadence:compartir-archivo', (nombre, bytes) => transferencia.publicarArchivo(nombre, bytes));
  handle('cadence:compartir-estado', () => transferencia.estadoActual());

  // Escritura del vídeo. Los bytes llegan en Uint8Array; con structured clone
  // cruzan bien, pero se copia a un Buffer porque es lo que espera fs.
  handle('cadence:video-abrir', (destino) => openVideo(destino));
  handle('cadence:video-escribir', async (id, bytes) => {
    const v = videos.get(id);
    if (!v) return false;
    const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const { bytesWritten } = await v.fh.write(buf, 0, buf.length, v.pos);
    v.pos += bytesWritten;
    return true;
  });
  handle('cadence:video-parchear', async (id, at, bytes) => {
    const v = videos.get(id);
    if (!v) return false;
    const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    await v.fh.write(buf, 0, buf.length, at);
    return true;
  });
  handle('cadence:video-pos', (id) => videoPos(id));
  handle('cadence:video-cerrar', async (id) => {
    const v = await closeVideo(id);
    return v ? { size: v.pos, name: v.name } : null;
  });
  // abort() y cleanup() comparten la mecánica: cerrar el descriptor y decidir si
  // el archivo se queda. En el escritorio el archivo es del usuario, así que
  // abort() lo borra (nunca llegó a verse completo) y cleanup() solo cierra.
  handle('cadence:video-abortar', async (id) => {
    const v = videos.get(id);
    if (!v) return false;
    videos.delete(id);
    try { await v.fh.close(); } catch { /* ya cerrado */ }
    try { await fs.promises.unlink(v.path); } catch { /* no se pudo borrar */ }
    return true;
  });
}

/* ------------------------------------------------------------------ */
/* ciclo de vida                                                        */
/* ------------------------------------------------------------------ */

// Una sola instancia: un segundo arranque enfoca la ventana existente en vez de
// abrir otra copia con su propio autoguardado en memoria.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => openOrFocus(openableFrom(argv)));

  // Doble clic en un .json o .mp3 del explorador.
  app.on('open-file', (event, file) => {
    event.preventDefault();
    openOrFocus(file);
  });

  app.whenReady().then(async () => {
    nativeTheme.themeSource = 'dark';
    registerAppProtocol();
    wireDownloads(session.defaultSession);
    wireIpc();
    buildMenu();
    pendingFile = openableFrom(process.argv.slice(1));
    if (pendingFile) pendingFile = allowFile(pendingFile);
    // Antes de la ventana: la página publica su biblioteca nada más arrancar y
    // la carpeta de compartición tiene que existir ya.
    await transferencia.arrancar(app.getPath('temp')).catch((err) => {
      console.warn('Cadence: compartición con el móvil desactivada:', err.message);
    });
    await createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length) win?.focus();
      else void createWindow();
    });
  }).catch((err) => {
    anotarFallo(err);
    throw err;
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}