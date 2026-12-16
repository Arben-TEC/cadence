// tools/smoke/compartido.mjs — lo que comparten las secciones del smoke.
//
// Cada sección monta su propia página de Chrome y hace sus comprobaciones.
// Lo que hay aquí es el arranque: el navegador, la página, los ayudantes de
// evaluación y los ficheros de prueba (un MP3 y su WAV equivalente).

import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { basename, dirname, join } from 'node:path';
import { cacheNavegador, dirTrabajo } from '../dev/tmp.mjs';
import { testMp3, testWav, BPM } from '../dev/mp3-fixture.mjs';
import { startServer } from '../dev/serve.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Segundos del audio de prueba (un tono a 128 BPM). */
export const FX_SECONDS = 180;

let fixtures = null;

/**
 * Prepara los ficheros de prueba: un MP3 (el caso bueno) y su WAV equivalente
 * (el que la app debe rechazar). Los usa todas las secciones, así que se
 * hacen una sola vez.
 */
export async function preparaFixtures() {
  if (fixtures) return fixtures;
  const fxDir = await dirTrabajo('cadence-smoke');
  await mkdir(fxDir, { recursive: true });
  const fxMp3 = join(fxDir, 'smoke-fixture.mp3');
  const fxWav = join(fxDir, 'smoke-fixture.wav');
  await writeFile(fxWav, testWav(FX_SECONDS));
  await writeFile(fxMp3, testMp3(FX_SECONDS));
  fixtures = { fxDir, fxMp3, fxWav };
  return fixtures;
}

/**
 * Monta el contexto de una sección: navegador, página y ayudantes.
 * @param {{nombre:string, dev:boolean, resultados:Array}} op
 */
export async function creaContexto(op) {
  const resultados = op.resultados;
  let failed = 0;

  const check = (name, ok, extra = '') => {
    resultados.push({ seccion: op.nombre, name, ok });
    if (!ok) failed++;
    console.log(`${ok ? '  ok  ' : ' FAIL '} ${name}${extra ? ' → ' + extra : ''}`);
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // Cada sección tiene su carpeta de descargas: si no, dos secciones en
  // paralelo se pisan los ficheros.
  const dl = join(root, '.tmp-downloads', op.nombre);
  if (existsSync(dl)) await rm(dl, { recursive: true, force: true });
  await mkdir(dl, { recursive: true });

  // Fixtures de audio autocontenidos: la app solo admite MP3 (se comprueba
  // por contenido), así que el caso bueno es un MP3 de 3 min y el que debe
  // rechazarse es su equivalente WAV. Los prepara el corredor, una sola vez
  // para todas las secciones.
  const { fxDir, fxMp3, fxWav } = await preparaFixtures();
  // El Chrome de puppeteer se guarda dentro del proyecto. La variable tiene que
  // estar puesta antes de importar puppeteer, así que la importación es dinámica.
  process.env.PUPPETEER_CACHE_DIR = process.env.PUPPETEER_CACHE_DIR || cacheNavegador;
  const { default: puppeteer } = await import('puppeteer');

  const browser = await puppeteer.launch({
    headless: true,
    args: [
      '--no-sandbox',
      '--allow-file-access-from-files',
      '--autoplay-policy=no-user-gesture-required',
      '--mute-audio',
      '--js-flags=--max-old-space-size=4096',
    ],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) =>
    errors.push('pageerror: ' + e.message + ' @ ' + (e.stack || '').split('\n').slice(1, 3).map((l) => l.trim()).join(' | '))
  );
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push('console: ' + m.text());
  });
  // SONDEO TEMPORAL: rastrear en qué momento entra el error de ResizeObserver
  await page.evaluateOnNewDocument(() => {
    window.__roHit = () => console.log('MARK-RO', performance.now().toFixed(0));
    window.__mark = () => console.log('MARK', performance.now().toFixed(0));
    window.addEventListener('error', (ev) => {
      if (/ResizeObserver loop/i.test(ev.message || '')) window.__roHit();
    });
  });
  page.on('dialog', async (d) => await d.accept());

  const cdp = await page.createCDPSession();
  await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dl, eventsEnabled: true });
  // Los botones que piden un fichero abren el diálogo del sistema, que en
  // headless se queda abierto y bloquea la página. Interceptándolo, el
  // <input type="file"> recibe el click (que es lo que se quiere comprobar) y
  // la página sigue viva.
  await cdp.send('Page.setInterceptFileChooserDialog', { enabled: true }).catch(() => {});
  // Con el diálogo interceptado, el input no dispara su evento de click: lo
  // que se ve es el aviso del navegador. Se cuenta ese.
  let ficherosPedidos = 0;
  cdp.on('Page.fileChooserOpened', () => {
    ficherosPedidos++;
  });

  // Modo desarrollo: se prueba src/dev.html, que carga los módulos sueltos en
  // vez de un bundle. En el bundle todos los módulos comparten un único ámbito,
  // así que un import que falte no se ve ahí: en la página de desarrollo cada
  // módulo es el suyo y sí se nota. Los módulos ES no se cargan desde file://
  // (CORS lo bloquea), así que hace falta el servidor estático del proyecto.
  let servidor = null;
  let url = 'file://' + join(root, 'index.html');
  if (op.dev) {
    servidor = await startServer(0);
    url = servidor.url + '/src/dev.html';
  }

  await page.goto(url, { waitUntil: 'load' });
  await sleep(400);

  const origClick = page.click.bind(page);
  page.click = async (sel, ...rest) => {
    const trigger = await page.evaluate((s) => {
      const el = document.querySelector(s);
      const menu = el?.closest('.menu[hidden]');
      const btn = menu?.parentElement?.querySelector('button[aria-haspopup="menu"]');
      return btn?.id ? '#' + btn.id : null;
    }, sel);
    if (trigger) {
      await origClick(trigger);
      await new Promise((r) => setTimeout(r, 80));
    }
    return origClick(sel, ...rest);
  };

  /* helpers de evaluación (solo primitivos, sin objetos DOM) */
  const ev = (fn, ...a) => page.evaluate(fn, ...a);
  const pts = () => ev(() => window.__spinning.chart.getPoints());
  const chartState = () =>
    ev(() => {
      const c = window.__spinning.chart;
      return {
        sel: c.selected,
        span: c.span,
        playhead: c.playhead,
        t: c.timeToX ? null : null,
      };
    });
  const playhead = () => ev(() => window.__spinning.chart.playhead);
  const toLocal = (t, i) => ev(([tt, ii]) => {
    const c = window.__spinning.chart;
    return [c.timeToX(tt), c.intensityToY(ii)];
  }, [t, i]);
  const getBox = () => ev(() => {
    const r = document.getElementById('chart').getBoundingClientRect();
    return { x: r.x, y: r.y };
  });
  const toScreen = async (t, i) => {
    const b = await getBox();
    const [lx, ly] = await toLocal(t, i);
    return { x: b.x + lx, y: b.y + ly };
  };

  return {
    nombre: op.nombre,
    dev: op.dev,
    DEV: op.dev,
    root, dl, fxDir, fxMp3, fxWav, FX_SECONDS, BPM,
    browser, page, errors, resultados,
    check, sleep, ev, pts, chartState, playhead, toLocal, toScreen, getBox,
    servidor,
    /** Cuántas veces se ha pedido un fichero (un diálogo del sistema). */
    ficherosPedidos: () => ficherosPedidos,
    // Lo que usan las secciones sin importar de nuevo
    readFile, readdir, writeFile, rm, mkdir, existsSync, join, basename, Buffer,
    get failed() { return failed; },
  };
}

/**
 * Deja la app con una clase de ejemplo, como hace el editor al empezar: una
 * clase nueva y el "Ejemplo" de 45 minutos. Las secciones que no empiezan por
 * el editor la necesitan para tener puntos con los que trabajar.
 */
export async function preparaClase(ctx) {
  const { page, ev, sleep } = ctx;
  await page.evaluate((sel)=>document.querySelector(sel).click(), '#introNew');
  await sleep(150);
  await page.evaluate(() => { document.getElementById('newName').value = 'Clase del smoke'; });
  await page.evaluate((sel)=>document.querySelector(sel).click(), '#newCreate');
  await sleep(300);
  await page.evaluate((sel)=>document.querySelector(sel).click(), '#btnDemo');
  await sleep(300);
}

/**
 * Lo mismo, pero además con el MP3 de prueba cargado. Las secciones que
 * exportan la clase (el .cadence, el vídeo) lo necesitan: sin audio, el
 * fichero sale sin la música.
 */
export async function preparaClaseConAudio(ctx) {
  await preparaClase(ctx);
  const { page, sleep, fxMp3 } = ctx;
  const input = await page.$('#fileInput');
  await input.uploadFile(fxMp3);
  await page.waitForFunction(
    () => window.__spinning.audio.duration > 0 && document.getElementById('loadOverlay').hidden,
    { timeout: 60000 }
  );
  await sleep(300);
}

/** Cierra el navegador de una sección. */
export async function cierra(ctx) {
  try {
    await ctx.browser.close();
  } catch {
    /* ya estaba cerrado */
  }
  if (ctx.servidor) await ctx.servidor.cerrar();
}
