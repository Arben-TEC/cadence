// tools/check/visual.mjs — capturas de referencia y comparación pixel a pixel.
//
//   npm run visual          compara con tests/visual/baseline/*.png
//   npm run visual:update   reescribe esas referencias (cuando el cambio es a propósito)
//
// La comparación se hace dentro de Chrome: Node no sabe decodificar PNG y no
// merece la pena traer una librería solo para esto. Se permiten pequeñas
// diferencias de antialiasing, pero no un cambio de layout, de color o de texto.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from '../dev/serve.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const base = join(root, 'tests', 'visual', 'baseline');
const UPDATE = process.argv.includes('--update');

process.env.PUPPETEER_CACHE_DIR ||= join(root, '.tooling', 'puppeteer');
const { default: puppeteer } = await import('puppeteer');

const servidor = await startServer(0);
const navegador = await puppeteer.launch({
  headless: true,
  args: ['--no-sandbox', '--allow-file-access-from-files', '--force-device-scale-factor=1'],
});

const fallos = [];

/** Deja la app siempre en el mismo estado, sin portada ni animaciones. */
async function prepara(modo) {
  const contexto = await navegador.createBrowserContext();
  const pagina = await contexto.newPage();
  await pagina.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
  await pagina.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await pagina.goto(servidor.url + '/index.html', { waitUntil: 'load' });
  await pagina.evaluate(() => localStorage.clear());
  await pagina.reload({ waitUntil: 'load' });
  await pagina.addStyleTag({
    content: '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important;scrollbar-width:none!important}::-webkit-scrollbar{display:none!important}',
  });
  await pagina.evaluate(() => document.fonts.ready);
  await pagina.evaluate(() => {
    const s = window.__spinning;
    s.closeIntro();
    s.state.name = 'Clase visual';
    s.chart.setDuration(1800);
    s.chart.setPoints([
      { t: 0, i: 20, note: 'calentamiento' },
      { t: 300, i: 55, note: 'fuerza' },
      { t: 700, i: 90, note: 'pico' },
      { t: 1100, i: 45, note: 'recuperación' },
      { t: 1500, i: 75, note: 'último esfuerzo' },
    ]);
    s.chart.setSelected(2);
    s.chart.fit();
    s.updateCounters();
  });
  if (modo === 'resumen') {
    await pagina.evaluate(() => {
      window.__spinning.renderSummary();
      document.getElementById('sumDialog').showModal();
    });
  }
  await new Promise((r) => setTimeout(r, 400));
  return { contexto, pagina };
}

/** Cuenta píxeles distintos; devuelve un objeto pequeño y serializable. */
async function compara(actual, referencia) {
  const pagina = await navegador.newPage();
  try {
    return await pagina.evaluate(async ([a, b]) => {
      const carga = (datos) => new Promise((res, rej) => {
        const img = new Image();
        img.onload = () => res(img);
        img.onerror = () => rej(new Error('PNG inválido'));
        img.src = 'data:image/png;base64,' + datos;
      });
      const [ia, ib] = await Promise.all([carga(a), carga(b)]);
      if (ia.width !== ib.width || ia.height !== ib.height) {
        return { same: false, reason: 'tamaño', sizeA: [ia.width, ia.height], sizeB: [ib.width, ib.height] };
      }
      const c = document.createElement('canvas');
      c.width = ia.width;
      c.height = ia.height;
      const x = c.getContext('2d', { willReadFrequently: true });
      x.drawImage(ia, 0, 0);
      const da = x.getImageData(0, 0, c.width, c.height).data;
      x.clearRect(0, 0, c.width, c.height);
      x.drawImage(ib, 0, 0);
      const db = x.getImageData(0, 0, c.width, c.height).data;
      let distintos = 0;
      let maxDelta = 0;
      for (let i = 0; i < da.length; i += 4) {
        const d = Math.max(
          Math.abs(da[i] - db[i]),
          Math.abs(da[i + 1] - db[i + 1]),
          Math.abs(da[i + 2] - db[i + 2])
        );
        if (d > maxDelta) maxDelta = d;
        if (d > 16) distintos++;
      }
      const total = da.length / 4;
      // Un 0,2 % tolera el antialiasing de fuentes entre máquinas; un cambio de
      // layout, de paleta o de contenido mueve miles de píxeles.
      const tolerancia = Math.max(200, Math.round(total * 0.002));
      return { same: distintos <= tolerancia, distintos, total, tolerancia, maxDelta };
    }, [actual.toString('base64'), referencia.toString('base64')]);
  } finally {
    await pagina.close();
  }
}

await mkdir(base, { recursive: true });
for (const modo of ['editor', 'resumen']) {
  const { contexto, pagina } = await prepara(modo);
  const png = await pagina.screenshot({ type: 'png' });
  const archivo = join(base, modo + '.png');
  await contexto.close();

  if (UPDATE) {
    await writeFile(archivo, png);
    console.log('  referencia: tests/visual/baseline/' + modo + '.png');
    continue;
  }

  let referencia;
  try {
    referencia = await readFile(archivo);
  } catch {
    fallos.push(modo + ': falta la referencia (' + archivo + '). Ejecuta npm run visual:update');
    continue;
  }
  const r = await compara(png, referencia);
  if (r.same) console.log('  ok   ' + modo);
  else fallos.push(modo + ': ' + JSON.stringify(r));
}

await navegador.close();
await servidor.cerrar();

if (fallos.length) {
  console.error('\nFallos visuales:');
  for (const f of fallos) console.error('  · ' + f);
  process.exit(1);
}
console.log('\nComparación visual OK');
