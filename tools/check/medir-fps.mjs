// tools/check/medir-fps.mjs — mide a cuántos fotogramas va el gráfico.
//
//   uso: node tools/check/medir-fps.mjs [puntos] [factor-de-ralentizacion] [notas]
//        por defecto: 200 puntos, 4x de CPU ralentizada y nota en cada punto
//        El tercer argumento es cuántas notas se ponen: un número, "sin"
//        (ninguna) o "todas" (una en cada punto)
//
// No se arregla lo que no se ha medido. Esta herramienta mide lo que tarda
// el gráfico en repintarse mientras se arrastra un punto, que es el peor caso:
// el puntero se mueve a 60 Hz y cada movimiento pide un repintado completo.
//
// La CPU se ralentiza con CDP (Emulation.setCPUThrottlingRate) para
// aproximarse a un móvil de 2019: un portátil de hoy va sobrado y no dice
// nada de cómo va a ir en una tableta de sala.
//
// Lo que mide:
//   · fps: fotogramas por segundo durante el arrastre
//   · draw: milisegundos que tarda cada repintado (media y el peor)
//   · largo: cuántos milisegundos se pasó el hilo principal en un fotograma
//
// Salida: un resumen por consola y, si se pide, un JSON en .tmp-work/.

import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { cacheNavegador, dirTrabajo } from '../dev/tmp.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PUNTOS = Number(process.argv[2]) || 200;
const RALENTIZAR = Number(process.argv[3]) || 4;
const ARG_NOTAS = process.argv[4] ?? 'todas';
const CON_ENERGIA = process.argv.includes('--energia');
const SEGUNDOS = 3;

process.env.PUPPETEER_CACHE_DIR = process.env.PUPPETEER_CACHE_DIR || cacheNavegador;
const { default: puppeteer } = await import('puppeteer');

const navegador = await puppeteer.launch({
  headless: true,
  args: ['--no-sandbox', '--allow-file-access-from-files', '--autoplay-policy=no-user-gesture-required', '--mute-audio'],
});
const page = await navegador.newPage();

// Un móvil en horizontal: 800x360 a escala 2, que es más o menos una tableta
// de sala con la app a pantalla completa.
await page.setViewport({ width: 800, height: 360, deviceScaleFactor: 2 });
const cdp = await page.createCDPSession();
await cdp.send('Emulation.setCPUThrottlingRate', { rate: RALENTIZAR });

await page.goto('file://' + join(root, 'index.html'), { waitUntil: 'load' });
await new Promise((r) => setTimeout(r, 400));

// De la portada se sale del tirón: la medición es del gráfico, no de la intro.
await page.evaluate(() => {
  window.__spinning.closeIntro?.();
});
// Una clase grande y realista: muchos puntos y nota en cada uno (el texto es
// lo más caro de dibujar, porque hay que medirlo).
await page.evaluate((n) => {
  const s = window.__spinning;
  const puntos = [];
  for (let k = 0; k < n; k++) {
    puntos.push({ t: 5 + k * 2, i: 30 + 60 * Math.abs(Math.sin(k / 5)), note: '' });
  }
  s.chart.setPoints(puntos);
  s.chart.fit();
}, PUNTOS);
// Las notas van en algunos puntos: en una clase de verdad no todos los
// puntos tienen nota, y eso cambia lo que se tarda.
await page.evaluate((cuantas) => {
  const s = window.__spinning;
  const puntos = s.chart.getPoints().map((p, k) => ({
    ...p,
    note: k < cuantas ? 'nota del punto ' + k : '',
  }));
  s.chart.setPoints(puntos);
}, ARG_NOTAS === 'todas' ? PUNTOS : ARG_NOTAS === 'sin' ? 0 : Number(ARG_NOTAS) || 0);

// Con --energia se mide también el coste de la tira de energía del audio, que
// se dibuja en cada repintado. Se inyecta una envolvente sintética (la app la
// saca de las muestras del MP3) para medirla sin necesidad de un audio.
if (CON_ENERGIA) {
  await page.evaluate(() => {
    const s = window.__spinning;
    const dur = 45 * 60;
    const valores = [];
    for (let t = 0; t < dur * 2; t++) {
      valores.push(0.35 + 0.5 * Math.abs(Math.sin(t / 37)) * (0.6 + 0.4 * Math.abs(Math.sin(t / 211))));
    }
    s.chart.setEnergia({ valores, paso: 0.5, dur });
  });
}
await new Promise((r) => setTimeout(r, 300));

const medida = await page.evaluate(async (segundos) => {
  const s = window.__spinning;
  const chart = s.chart;
  const canvas = document.getElementById('chart');
  const r = canvas.getBoundingClientRect();

  // Se cronometra cada repintado: es el trabajo que hace el hilo principal.
  const original = chart.draw.bind(chart);
  const draws = [];
  chart.draw = function (...args) {
    const t0 = performance.now();
    const r = original(...args);
    draws.push(performance.now() - t0);
    return r;
  };

  const puntero = (tipo, x, y, botones) =>
    canvas.dispatchEvent(new PointerEvent(tipo, {
      bubbles: true, cancelable: true, pointerId: 3, pointerType: 'mouse',
      isPrimary: true, button: 0, buttons: botones,
      clientX: r.left + x, clientY: r.top + y,
    }));

  // Arranca en un punto y arrastra: el peor caso, porque el punto se mueve y
  // hay que repintar la montaña entera en cada paso.
  const puntos = chart.getPoints();
  const medio = puntos[Math.floor(puntos.length / 2)];
  const x0 = chart.timeToX(medio.t);
  const y0 = chart.intensityToY(medio.i);
  puntero('pointerdown', x0, y0, 1);

  const fotogramas = [];
  let ultimo = performance.now();
  const t0 = performance.now();
  await new Promise((done) => {
    const paso = () => {
      const ahora = performance.now();
      fotogramas.push(ahora - ultimo);
      ultimo = ahora;
      const x = chart.timeToX(medio.t) + Math.sin((ahora - t0) / 300) * 60;
      puntero('pointermove', x, y0, 1);
      if (ahora - t0 < segundos * 1000) requestAnimationFrame(paso);
      else done();
    };
    requestAnimationFrame(paso);
  });
  puntero('pointerup', x0, y0, 0);
  chart.draw = original;

  const quitar = (a) => a.filter((v) => v > 0);
  const stat = (arr) => {
    if (!arr.length) return { media: 0, peor: 0, p95: 0 };
    const s2 = [...arr].sort((a, b) => a - b);
    return {
      media: arr.reduce((a, b) => a + b, 0) / arr.length,
      peor: s2[s2.length - 1],
      p95: s2[Math.floor(s2.length * 0.95)],
    };
  };
  const f = stat(quitar(fotogramas));
  const d = stat(draws);
  const largos = quitar(fotogramas).filter((v) => v > 32).length;
  return {
    fotogramas: fotogramas.length,
    fps: f.media ? 1000 / f.media : 0,
    frame: f,
    draw: d,
    repintados: draws.length,
    largos,
  };
}, SEGUNDOS);

await navegador.close();

const resumen = {
  puntos: PUNTOS,
  cpu: `${RALENTIZAR}x`,
  notas: ARG_NOTAS === 'todas' ? 'todas' : ARG_NOTAS === 'sin' ? 'ninguna' : String(ARG_NOTAS),
  energia: CON_ENERGIA ? 'sí' : 'no',
  fps: Math.round(medida.fps),
  frameMedia: +medida.frame.media.toFixed(2),
  frameP95: +medida.frame.p95.toFixed(2),
  framePeor: +medida.frame.peor.toFixed(2),
  drawMedia: +medida.draw.media.toFixed(2),
  drawP95: +medida.draw.p95.toFixed(2),
  drawPeor: +medida.draw.peor.toFixed(2),
  repintados: medida.repintados,
  fotogramasLentos: medida.largos,
};

console.log('\n=== frame rate del gráfico mientras se arrastra ===\n');
console.log(`  puntos:            ${resumen.puntos}`);
console.log(`  CPU:               ${resumen.cpu} de ralentización`);
console.log(`  notas:             ${resumen.notas}`);
console.log(`  tira de energía:   ${resumen.energia}`);
console.log(`  fps:               ${resumen.fps}`);
console.log(`  fotograma (ms):    media ${resumen.frameMedia} · p95 ${resumen.frameP95} · peor ${resumen.framePeor}`);
console.log(`  repintado (ms):    media ${resumen.drawMedia} · p95 ${resumen.drawP95} · peor ${resumen.drawPeor}`);
console.log(`  repintados:        ${resumen.repintados} en ${SEGUNDOS} s`);
console.log(`  fotogramas > 32ms: ${resumen.fotogramasLentos}`);
console.log('');

const out = join(await dirTrabajo('medidas'), 'fps.json');
await mkdir(dirname(out), { recursive: true });
await writeFile(out, JSON.stringify(resumen, null, 2), 'utf8');
console.log(`  detalle: ${out}\n`);
