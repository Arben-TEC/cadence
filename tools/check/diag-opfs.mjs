// Por qué la clase guardada no aparece en "Mis clases". El estado dice "en Mis clases"
// (la escritura en OPFS funcionó), pero la lectura no la encuentra. Se mira qué hay en
// OPFS y qué devuelve listarBiblioteca.
import { rm } from 'node:fs/promises';
import { cacheNavegador, dirTemporal } from '../dev/tmp.mjs';
import { join } from 'node:path';
import { testMp3 } from '../dev/mp3-fixture.mjs';

process.env.PUPPETEER_CACHE_DIR = process.env.PUPPETEER_CACHE_DIR || cacheNavegador;
const { default: puppeteer } = await import('puppeteer');

const PERFIL = await dirTemporal('cadence-opfs');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const navegador = await puppeteer.launch({
  headless: true,
  args: ['--no-sandbox', '--allow-file-access-from-files', '--autoplay-policy=no-user-gesture-required', '--mute-audio'],
});
const page = await navegador.newPage();
await page.setViewport({ width: 1280, height: 900 });
const cdp = await page.createCDPSession();
await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: join(PERFIL, 'dl') });
const errores = [];
page.on('pageerror', (e) => errores.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && errores.push('console: ' + m.text()));
await page.goto('file:///' + join(process.cwd(), 'index.html'), { waitUntil: 'load' });
await page.waitForFunction('window.__spinning && window.__spinning.chart');
await page.evaluate(() => window.__spinning.closeIntro());

const mp3 = testMp3(180);
await page.evaluate(async (datos) => {
  const s = window.__spinning;
  s.state.name = 'Clase de prueba OPFS';
  await s.loadFile(new File([new Uint8Array(datos)], 'cancion.mp3', { type: 'audio/mpeg' }));
  s.chart.setDuration(1080);
  s.chart.setPoints(Array.from({ length: 20 }, (_, k) => ({ t: k * 54, i: 30 + 60 * Math.abs(Math.sin(k / 3)) })));
  document.getElementById('btnCadence').click();
}, Array.from(mp3));
for (let i = 0; i < 80; i++) {
  await sleep(250);
  const t = await page.evaluate(() => document.getElementById('statusMsg').textContent);
  if (/Clase guardada|No se pudo/.test(t)) break;
}
await sleep(1000);

const r = await page.evaluate(async () => {
  const raiz = await navigator.storage?.getDirectory?.();
  const bib = await raiz?.getDirectoryHandle('biblioteca', { create: true });
  const dentro = [];
  for await (const item of bib?.keys() || []) {
    const nombre = typeof item === 'string' ? item : item?.name;
    dentro.push(nombre);
  }
  // ¿Qué devuelve listarBiblioteca?
  const lista = await window.__spinning.listarBiblioteca?.();
  return { opfs: !!raiz, dentro, lista: lista || 'no hay función' };
});
console.log('estado:', await page.evaluate(() => document.getElementById('statusMsg').textContent));
console.log('OPFS:', JSON.stringify(r, null, 2));
console.log('errores:', errores);
await navegador.close();
await rm(PERFIL, { recursive: true, force: true });
