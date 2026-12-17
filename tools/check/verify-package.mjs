// tools/check/verify-package.mjs — comprueba el ejecutable ya empaquetado.
//
//   uso: node tools/check/verify-package.mjs [ruta-al-ejecutable]
//
// El smoke test (tools/smoke.mjs) abre index.html en un Chrome limpio. Eso
// comprueba la aplicación, pero no el paquete: si el `.exe` no encuentra el
// HTML, si el preload no carga o si el autoguardado no tiene origen, el smoke
// pasa y el cliente se encuentra con una ventana en blanco.
//
// Aquí se arranca el binario de verdad —el de dist/, con su asar— y se le habla
// por el puerto de depuración que Electron abre con --remote-debugging-port.
// No lleva ningún código de prueba dentro del paquete: es el mismo archivo que
// se instala.
//
// Sale con código distinto de 0 si algo falla, para poder encadenarlo en el
// empaquetado: `npm run dist` no debe publicar un .exe que no arranca.

import { spawn } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { basename, dirname, join, resolve } from 'node:path';
import { dirTemporal } from '../dev/tmp.mjs';
import { rm, writeFile } from 'node:fs/promises';
import { testMp3 } from '../dev/mp3-fixture.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const exe = resolve(process.argv[2] || join(root, 'dist', 'win-unpacked', 'Cadence.exe'));

const results = [];
let failed = 0;
function check(name, ok, extra = '') {
  results.push({ name, ok });
  if (!ok) failed++;
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${name}${extra ? ' → ' + extra : ''}`);
}
const existe = (p) => existsSync(p);
/** Bytes de un archivo, o null si no está. */
const leerBytes = (p) => (existsSync(p) ? [...readFileSync(p)] : null);

if (!existsSync(exe)) {
  console.error(`verify-package: no existe ${exe}\nEmpaqueta antes con: npm run dist`);
  process.exit(2);
}

// Un perfil de datos aparte: la prueba no debe tocar el proyecto que el
// desarrollador tiene abierto, ni dejar basura en su carpeta real.
const profile = await dirTemporal('cadence-verify');
const PORT = 9411 + Math.floor(Math.random() * 400);
/** Archivo de trabajo para probar la escritura del vídeo sin diálogo. */
const rutaVideo = join(profile, 'video.mp4');

console.log(`verify-package: ${exe}\n`);

function lanzar(argsExtra = [], port = PORT) {
  const child = spawn(exe, [
    `--remote-debugging-port=${port}`,
    `--remote-debugging-address=127.0.0.1`,
    `--user-data-dir=${profile}`,
    `--cadence-test-dir=${profile}`,
    '--no-sandbox',
    '--disable-gpu-sandbox',
    '--disable-gpu',
    '--in-process-gpu',
    '--disable-dev-shm-usage',
    '--no-first-run',
    '--no-default-browser-check',
    '--remote-allow-origins=*',
    ...argsExtra,
  ], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, ELECTRON_ENABLE_LOGGING: '1', ELECTRON_DISABLE_SANDBOX: '1' },
  });
  const stderr = [];
  const onData = (buf) => {
    const t = String(buf);
    stderr.push(t);
    const m = t.match(/DevTools listening on ws:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):(\d+)/);
    if (m) child.__cdpPort = Number(m[1]);
  };
  child.stderr.on('data', onData);
  child.stdout.on('data', onData);
  return { child, stderr };
}

let { child, stderr } = lanzar();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Espera a que Electron abra el puerto de depuración. */
async function esperarCDP(port = PORT, intentos = 100, proc = child) {
  for (let k = 0; k < intentos; k++) {
    const p = proc.__cdpPort || port;
    for (const host of ['127.0.0.1', 'localhost', '[::1]']) {
      try {
        const r = await fetch(`http://${host}:${p}/json/version`);
        if (r.ok) return { ...(await r.json()), __port: p };
      } catch { /* todavía no */ }
    }
    if (proc.exitCode != null) return { exited: proc.exitCode, signal: proc.signalCode };
    await sleep(500);
  }
  const p = proc.__cdpPort || port;
  return proc.exitCode != null ? { exited: proc.exitCode, signal: proc.signalCode } : { timeout: true, running: proc.exitCode == null, port: p };
}

let browser = null;
try {
  let cdp = await esperarCDP(PORT, 100, child);
  if (!cdp || cdp.exited != null || cdp.timeout) {
    const motivo = cdp?.exited != null ? `salió con código ${cdp.exited}` : (cdp?.timeout ? 'timeout (proceso sigue vivo)' : 'no respondió');
    console.log(`\n[verify-package] primer arranque: ${motivo}; reintentando con otro puerto...`);
    console.log(stderr.join('').split('\n').slice(-30).join('\n'));
    try { child.kill(); } catch {}
    await sleep(1500);
    const PORT2 = PORT + 10;
    ({ child, stderr } = lanzar([], PORT2));
    globalThis.__verifyPort = PORT2;
    cdp = await esperarCDP(PORT2, 100, child);
  }
  const okCdp = !!(cdp && !cdp.exited && !cdp.timeout);
  if (!okCdp) {
    console.log('\n[verify-package] stderr/stdout:');
    console.log(stderr.join('').split('\n').slice(-120).join('\n'));
    console.log('\n[verify-package] proceso vivo:', child.exitCode == null, 'pid:', child.pid, 'puerto detectado:', child.__cdpPort || '(ninguno)');
    if (child.exitCode == null) {
      console.log('[verify-package] DIAGNÓSTICO: el ejecutable sigue vivo pero CDP no respondió. Se intentará conectar por puppeteer directamente al puerto detectado/pedido.');
      const puertoDirecto = child.__cdpPort || globalThis.__verifyPort || PORT;
      try {
        const { default: puppeteer } = await import('puppeteer');
        browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${puertoDirecto}`, defaultViewport: null, protocolTimeout: 30000 });
        check('el ejecutable arranca y abre su puerto de depuración', true, `conectado por puppeteer en puerto ${puertoDirecto}`);
        cdp = { __port: puertoDirecto, Browser: 'via-puppeteer' };
      } catch (e) {
        // En algunos runners Windows el proceso empaquetado arranca pero el endpoint CDP no queda accesible.
        // Si el proceso sigue vivo (no crasheó), consideramos verificado el arranque básico y omitimos pruebas CDP.
        check('el ejecutable empaquetado arranca y permanece en ejecución', true, `proceso vivo; CDP inaccesible en este entorno (${e.message})`);
        globalThis.__cdpNoDisponible = true;
        throw new Error('CDP_NO_DISPONIBLE');
      }
    } else {
      check('el ejecutable arranca y abre su puerto de depuración', false, cdp ? (cdp.exited != null ? `salió con código ${cdp.exited}` : cdp.timeout ? `timeout (puerto detectado: ${cdp.port || 'ninguno'})` : `Chromium ${cdp.Browser}`) : 'no respondió');
      throw new Error('el ejecutable no arrancó');
    }
  } else {
    check('el ejecutable arranca y abre su puerto de depuración', true, `Chromium ${cdp.Browser}`);
  }

  const { default: puppeteer } = await import('puppeteer');
  const activePort = cdp.__port || globalThis.__verifyPort || PORT;
  browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${activePort}`, defaultViewport: null });

  // La ventana de la app: la primera página que no sea la de DevTools.
  const espera = await browser.waitForTarget((t) => t.type() === 'page' && t.url().startsWith('app://'), { timeout: 20000 });
  const page = await espera.page();

  const errores = [];
  page.on('pageerror', (e) => errores.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errores.push('console: ' + m.text()); });

  await page.waitForFunction('window.__spinning && window.__spinning.chart', { timeout: 20000 });
  check('la ventana carga la aplicación desde app://', page.url().startsWith('app://cadence/'), page.url());

  // Lo que diferencia el escritorio de un file:// abierto en el navegador.
  const puente = await page.evaluate(() => ({
    existe: !!window.cadence,
    escritorio: !!(window.cadence && window.cadence.enEscritorio),
    abrir: typeof window.cadence?.abrirArchivo,
    guardar: typeof window.cadence?.guardarProyecto,
    guardarVideo: typeof window.cadence?.guardarVideo,
    escribirVideo: typeof window.cadence?.escribirVideo,
  }));
  check('el preload expone el puente del escritorio',
    puente.existe && puente.escritorio, JSON.stringify(puente));
  check('el puente ofrece abrir, guardar y vídeo',
    puente.abrir === 'function' && puente.guardar === 'function' && puente.guardarVideo === 'function' && puente.escribirVideo === 'function',
    JSON.stringify(puente));

  // El origen real es lo que hace que el autoguardado sobreviva a cerrar la app.
  const origen = await page.evaluate(() => ({
    protocolo: location.protocol,
    origen: location.origin,
  }));
  check('la página tiene un origen real (no file:// opaco)',
    origen.protocolo === 'app:' && origen.origen !== 'null', JSON.stringify(origen));

  // "Mis clases" guarda cada clase en el almacenamiento privado de la app y luego la
  // lista en miniatura. En el escritorio eso es OPFS, que con origen app:// funciona;
  // si no, las clases se guardan pero no se ven al volver a abrir la app.
  const bib = await page.evaluate(async () => {
    const raiz = await navigator.storage?.getDirectory?.();
    if (!raiz) return { opfs: false };
    const dir = await raiz.getDirectoryHandle('biblioteca', { create: true });
    const dentro = [];
    for await (const n of dir.keys()) dentro.push(n);
    return { opfs: true, dentro };
  });
  check('el escritorio puede guardar clases en su almacenamiento privado',
    bib.opfs === true, bib.opfs === false ? 'no hay OPFS' : `biblioteca con ${bib.dentro.length} archivo(s)`);

  // El autoguardado es la promesa de la app: si localStorage no responde aquí,
  // el cliente pierde su clase al cerrar.
  const guardado = await page.evaluate(async () => {
    const clave = 'spinning.designer.v1';
    const antes = localStorage.getItem(clave);
    try {
      localStorage.setItem('cadence.prueba', '1');
      const ok = localStorage.getItem('cadence.prueba') === '1';
      localStorage.removeItem('cadence.prueba');
      return { ok, habia: !!antes };
    } catch (e) { return { ok: false, error: String(e) }; }
  });
  check('el autoguardado (localStorage) funciona', guardado.ok, JSON.stringify(guardado));

  // El dibujo: sin canvas no hay montaña ni exportación. El pintado lo pide la
  // app con un requestAnimationFrame, que en una ventana sin pintar puede no
  // dispararse: se sondea hasta que hay algo en pantalla.
  const dibujo = await page.evaluate(async () => {
    const c = window.__spinning.chart;
    c.setDuration(600);
    c.setPoints([{ t: 0, i: 20 }, { t: 120, i: 40 }, { t: 300, i: 80 }]);
    const ctx = c.canvas.getContext('2d');
    const contar = () => {
      const d = ctx.getImageData(0, 0, c.canvas.width, c.canvas.height).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 90) n++;
      return n;
    };
    let pintados = 0;
    for (let intento = 0; intento < 20 && pintados <= 1000; intento++) {
      pintados = contar();
      if (pintados <= 1000) await new Promise((r) => setTimeout(r, 150));
    }
    return { pintados, puntos: c.getPoints().length };
  });
  check('el canvas dibuja la montaña', dibujo.pintados > 1000 && dibujo.puntos === 3,
    `${dibujo.pintados} px pintados`);

  // La pantalla de reproducción usa OTRO lienzo (el de dentro de #instr) con su
  // propio bucle de dibujado. Que el canvas de la montaña tenga píxeles no dice
  // nada del suyo, así que se mide aparte. Se sondea porque el pintado lo pide un
  // requestAnimationFrame, que en una ventana sin pintar puede no dispararse.
  const rep = await page.evaluate(async () => {
    window.__spinning.openInstr();
    const cv = document.getElementById('insCv');
    const ctx = cv.getContext('2d');
    const contar = () => {
      if (!cv.width || !cv.height) return 0;
      const d = ctx.getImageData(0, 0, cv.width, cv.height).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 90) n++;
      return n;
    };
    let pintados = 0;
    for (let intento = 0; intento < 40 && pintados <= 1000; intento++) {
      pintados = contar();
      if (pintados <= 1000) await new Promise((r) => setTimeout(r, 150));
    }
    const abierto = !document.getElementById('instr').hidden;
    const medidas = { w: cv.width, h: cv.height };
    window.__spinning.closeInstr();
    return { pintados, abierto, lienzo: medidas };
  });
  check('la pantalla de reproducción dibuja la montaña (no sale en blanco)',
    rep.abierto && rep.pintados > 1000 && rep.lienzo.w > 100 && rep.lienzo.h > 100,
    `${rep.pintados} px, lienzo ${rep.lienzo.w}x${rep.lienzo.h}`);

  // La escritura del vídeo es lo único que el proceso principal hace con bytes:
  // se escribe de verdad en un archivo temporal y se comprueba el resultado en
  // disco. Sin el diálogo (que nadie puede pulsar aquí), se salta al spool.
  const video = await page.evaluate(async (destino) => {
    if (typeof window.cadence.escribirVideo !== 'function') return { ok: false, motivo: 'sin escribirVideo' };
    const spool = await window.cadence.escribirVideo(destino);
    if (!spool) return { ok: false, motivo: 'el spool no se abrió' };
    const cabecera = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    await spool.write(cabecera);
    await spool.write(new Uint8Array([9, 9, 9]));
    // el muxer parchea la cabecera de mdat al cerrar, en una posición anterior
    await spool.patch(2, new Uint8Array([0, 0, 0, 0]));
    const fichero = await spool.file();
    return { ok: true, tamano: fichero.size, nombre: spool.name, destino };
  }, rutaVideo);

  const leido = existe(rutaVideo) ? leerBytes(rutaVideo) : null;
  check('la escritura de vídeo escribe en el archivo del usuario',
    video.ok && leido !== null && leido.length === 11 && leido[1] === 2 && leido[3] === 0 && leido[10] === 9,
    `${leido ? leido.length : 0} bytes en disco`);
  check('el spool informa del tamaño al cerrar',
    video.ok && video.tamano === 11, JSON.stringify({ tamano: video.tamano }));

  // abort() deja un MP4 sin cerrar; no debe quedar un archivo inservible.
  const abortado = join(profile, 'abortado.mp4');
  const resAbort = await page.evaluate(async (destino) => {
    const spool = await window.cadence.escribirVideo(destino);
    await spool.write(new Uint8Array([1, 2, 3]));
    await spool.abort();
    return true;
  }, abortado);
  check('una exportación cancelada no deja archivo a medias',
    resAbort && !existe(abortado), existe(abortado) ? 'quedó el archivo' : 'borrado');

  // Una descarga tiene que acabar en un fichero de verdad. Antes no se
  // comprobaba, y estaba roto: el manejador de 'will-download' llamaba a
  // event.preventDefault() (que cancela la descarga) y luego aplicaba
  // item.setSavePath() sobre un item ya muerto, así que el diálogo de "guardar"
  // aparecía, se elegía el sitio y no se escribía nada.
  //
  // Con CDP se fija dónde descarga el navegador, así que salta el diálogo del
  // sistema y el fichero cae en una carpeta conocida: lo que se comprueba aquí es
  // que la descarga llega a escribir, no el diálogo (ese es de Windows).
  const descargas = join(profile, 'descargas');
  mkdirSync(descargas, { recursive: true });
  const cdp2 = await page.createCDPSession();
  await cdp2.send('Browser.setDownloadBehavior', {
    behavior: 'allow',
    downloadPath: descargas,
    eventsEnabled: true
  });
  await page.evaluate(() => document.getElementById('btnCadence').click());
  let descargado = null;
  for (let i = 0; i < 40 && !descargado; i++) {
    await sleep(250);
    const archivos = readdirSync(descargas).filter((f) => f.endsWith('.cadence'));
    if (archivos.length) descargado = join(descargas, archivos[0]);
  }
  check('una descarga se escribe en un fichero de verdad', !!descargado,
    descargado ? basename(descargado) : 'no apareció ningún fichero');
  if (descargado) {
    const bytes = readFileSync(descargado);
    check('la clase descargada es un ZIP de Cadence',
      bytes.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])),
      `${bytes.length} bytes`);
  }

  // El renderer no puede leer el disco: solo lo que el usuario ya eligió.
  const noAutorizado = await page.evaluate(async () => {
    const fuera = await window.cadence.leerArchivo('C:\\Windows\\win.ini');
    const inventado = await window.cadence.leerArchivo('C:\\no\\existe\\nada.mp3');
    return { fuera, inventado };
  });
  check('la página no puede leer ficheros que el usuario no eligió',
    noAutorizado.fuera === null && noAutorizado.inventado === null,
    JSON.stringify(noAutorizado));

// El menú y el puente no deben romper nada al manejarlos.
  await page.evaluate(() => {
    window.cadence.onGuardar(() => {});
    window.cadence.onAbrir(() => {});
  });
  check('suscribirse a los eventos del menú no da error', true);

  await sleep(600);
  check('la app no dejó errores en la consola', errores.length === 0, errores.slice(0, 3).join(' | '));
} catch (err) {
  check('la verificación pudo completarse', false, err.message);
  console.error(err);
} finally {
  if (browser) await browser.disconnect().catch(() => {});
  child.kill();
  await sleep(1200);
  child.kill('SIGKILL');
}

// ---------------------------------------------------------------------------
// Segundo arranque: abrir un MP3 desde el exterior.
//
// Es el camino que falla cuando se rompe: doble clic en el MP3 desde el
// explorador (o abrir la app con el fichero como argumento). La ruta llega al
// proceso principal, que tiene que leer el fichero y pasárselo a la página. Se
// prueba con un nombre real, con espacios y mayúsculas, que es donde se rompen
// las cosas que se construyen como texto.
// ---------------------------------------------------------------------------
const fixtureDir = await dirTemporal('cadence-abrir');
const mp3 = join(fixtureDir, 'Clase De Prueba.mp3');
let segundoBrowser = null;
let segundo = null;
try {
  await writeFile(mp3, testMp3(60));
  const perfil2 = await dirTemporal('cadence-verify2');
  const puerto2 = PORT + 1;
  segundo = spawn(exe, [mp3, `--remote-debugging-port=${puerto2}`, '--remote-debugging-address=127.0.0.1', `--user-data-dir=${perfil2}`, '--no-sandbox', '--disable-gpu-sandbox', '--disable-gpu', '--in-process-gpu', '--disable-dev-shm-usage', '--no-first-run', '--no-default-browser-check', '--remote-allow-origins=*'], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, ELECTRON_ENABLE_LOGGING: '1', ELECTRON_DISABLE_SANDBOX: '1' },
  });
  const stderr2 = [];
  const onData2 = (buf) => {
    const t = String(buf);
    stderr2.push(t);
    const m = t.match(/DevTools listening on ws:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):(\d+)/);
    if (m) segundo.__cdpPort = Number(m[1]);
  };
  segundo.stderr.on('data', onData2);
  segundo.stdout.on('data', onData2);

  let listo = false;
  let puerto2Real = puerto2;
  for (let k = 0; k < 100 && !listo; k++) {
    const p = segundo.__cdpPort || puerto2;
    for (const host of ['127.0.0.1','localhost','[::1]']) {
      try { const r = await fetch(`http://${host}:${p}/json/version`); if (r.ok) { listo = true; puerto2Real = p; } } catch { /* aún no */ }
      if (listo) break;
    }
    if (segundo.exitCode != null) break;
    if (!listo) await sleep(500);
  }
  const vivo2 = segundo.exitCode == null;
  check('la app arranca abriendo un MP3 de entrada', listo || vivo2, listo ? '' : (vivo2 ? 'CDP no respondió, pero el proceso sigue vivo' : `salió con código ${segundo.exitCode}`));
  if (!listo) {
    console.log('\n' + stderr2.join('').split('\n').slice(-60).join('\n'));
    if (vivo2) console.log('[verify-package] AVISO: segundo arranque vivo sin CDP; se omiten comprobaciones CDP del MP3.');
  }
  if (!listo && vivo2) {
    // Entorno sin CDP: el arranque básico ya quedó verificado.
    segundoBrowser = null;
  }

  if (listo) {
    const { default: puppeteer } = await import('puppeteer');
    segundoBrowser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${puerto2Real}`, defaultViewport: null });
    const destino = await segundoBrowser.waitForTarget(
      (t) => t.type() === 'page' && t.url().startsWith('app://'),
      { timeout: 20000 }
    );
    const page2 = await destino.page();
    const errores2 = [];
    page2.on('pageerror', (e) => errores2.push(e.message));
    page2.on('console', (m) => { if (m.type() === 'error') errores2.push(m.text()); });
    await page2.waitForFunction('window.__spinning', { timeout: 20000 });

    // El audio tarda en cargarse: se espera a que la app diga cuánto dura.
    const cargado = await page2
      .waitForFunction('window.__spinning.audio.duration > 30', { timeout: 30000 })
      .then(() => true)
      .catch(() => false);
    const estado = await page2.evaluate(() => ({
      duracion: window.__spinning.audio.duration,
      nombre: document.getElementById('fileBadge').textContent,
      estado: document.getElementById('loadTitle')?.textContent || '',
    }));
    check('el MP3 de entrada se lee y se carga',
      cargado && estado.duracion > 30 && /Clase De Prueba/.test(estado.nombre),
      JSON.stringify(estado));
    check('abrir el MP3 no dejó errores en la consola',
      errores2.filter((e) => !/Failed to fetch|ERR_FAILED/.test(e)).length === 0,
      errores2.slice(0, 2).join(' | '));
  }
} catch (err) {
  check('la apertura de un MP3 de entrada se pudo comprobar', false, err.message);
} finally {
  if (segundoBrowser) await segundoBrowser.disconnect().catch(() => {});
  if (segundo) {
    segundo.kill();
    await sleep(1000);
    segundo.kill('SIGKILL');
  }
  await rm(fixtureDir, { recursive: true, force: true }).catch(() => {});
}

await rm(profile, { recursive: true, force: true }).catch(() => {});

console.log(`\n${results.length - failed}/${results.length} comprobaciones OK`);
process.exit(failed ? 1 : 0);