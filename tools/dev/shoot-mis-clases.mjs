// Mira cómo queda "Mis clases" en el móvil y en el ordenador, y deja los pantallazos
// en disco para poder verlos. Se usan clases de verdad, no gráficas falsas: se
// generan unas cuantas con MP3 y se guardan con el botón de verdad.
import { mkdirSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { cacheNavegador, dirTemporal, dirTrabajo } from './tmp.mjs';
import { join } from 'node:path';
import { testMp3, testWav } from './mp3-fixture.mjs';

process.env.PUPPETEER_CACHE_DIR = process.env.PUPPETEER_CACHE_DIR || cacheNavegador;
const { default: puppeteer } = await import('puppeteer');

const PERFIL = await dirTemporal('cadence-misclases');
const DESCARGAS = join(PERFIL, 'descargas');
const SALIDA = process.env.MIS_CLASES_DIR || (await dirTrabajo('cadence-mis-clases'));
mkdirSync(DESCARGAS, { recursive: true });
mkdirSync(SALIDA, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Clases de ejemplo con nombres y canciones distintos, para ver la lista llena.
// [nombre, canción, minutos]. Con nombres y canciones distintos, y duraciones
// distintas: si todo fuera igual, la lista parecería correcta y no se vería que el
// nombre o la duración no se pintan de cada clase.
const CLASES = [
  ['MÁSTER GABI Y ÁLEX (EL GUAPO)', 'Gritando por Álex - Pitbull', 45],
  ['011', 'Alejandro Ruiz Benito', 48],
  ['Sesión de subida', 'Bicicleta estática 45', 60],
  ['Ritmo constante', 'Coste de Vendor', 30],
  ['Clase corta', 'Warm up session', 20],
  ['Intervalos', 'Power ride mix', 90],
];

const navegador = await puppeteer.launch({
  headless: true,
  args: [
    '--no-sandbox',
    '--allow-file-access-from-files',
    '--autoplay-policy=no-user-gesture-required',
    '--mute-audio',
    '--js-flags=--max-old-space-size=4096',
  ],
});
const page = await navegador.newPage();
await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
// Las descargas van a una carpeta fija, así el diálogo del sistema no aparece y la
// clase se guarda en la biblioteca sin que nada haya que responder.
const cdp = await page.createCDPSession();
await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: DESCARGAS });
await page.goto('file:///' + join(process.cwd(), 'index.html'), { waitUntil: 'load' });
await page.waitForFunction('window.__spinning && window.__spinning.chart');
await page.evaluate(() => window.__spinning.closeIntro());

// El MP3 del smoke son 3 minutos y sale bien con el generador de siempre.
const mp3 = testMp3(180);
for (const [nombre, cancion, minutos] of CLASES) {
  await page.evaluate(
    async (nom, can, datos, min) => {
      const s = window.__spinning;
      s.state.name = nom;
      s.state.classId = null;
      await s.loadFile(new File([new Uint8Array(datos)], can + '.mp3', { type: 'audio/mpeg' }));
      s.chart.setDuration(min * 60);
      // Una montaña con forma de picos: se ve mejor en miniatura que una recta, y
      // como cada clase tiene una distinta se nota si el desenho es de verdad.
      s.chart.setPoints(
        Array.from({ length: 26 }, (_, k) => ({
          t: (k * min * 60) / 25,
          i: 25 + 65 * Math.abs(Math.sin(k / 3.1 + nom.length)),
        }))
      );
      document.getElementById('btnCadence').click();
    },
    nombre,
    cancion,
    Array.from(mp3),
    minutos
  );
  // El guardado escribe en disco y en la biblioteca: se espera a que acabe.
  for (let i = 0; i < 60; i++) {
    await sleep(200);
    const n = await page.evaluate(() => document.getElementById('statusMsg').textContent);
    if (/Clase guardada|No se pudo/.test(n)) break;
  }
}

// Se abre "Mis clases" desde la portada, como lo haría el usuario, y se espera a que
// las miniaturas estén pintadas.
await page.evaluate(async () => {
  window.__spinning.closeIntro();
  document.getElementById('introOverlay').hidden = false;
  document.getElementById('introBib').click();
});
await sleep(2500);

const medidas = await page.evaluate(() => {
  const tarjetas = [...document.querySelectorAll('#bibLista .bib-card')];
  const sobra = [...document.querySelectorAll('#bibLista *')].filter((n) => {
    const r = n.getBoundingClientRect();
    return r.right > window.innerWidth + 1 || r.left < -1;
  }).length;
  return {
    cuenta: document.getElementById('bibCuenta').textContent,
    tarjetas: tarjetas.length,
    sobra,
    altoTarjeta: Math.round(tarjetas[0]?.getBoundingClientRect().height || 0),
    nombres: tarjetas.slice(0, 3).map((t) => t.querySelector('.bib-nom').textContent),
    scrolls: document.getElementById('bibLista').scrollHeight >
      document.getElementById('bibLista').clientHeight,
  };
});
console.log('medidas:', JSON.stringify(medidas, null, 2));

// Móvil: 360 px de ancho, que es el caso estrecho que manda.
const MOVIL = { width: 360, height: 800, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
await page.setViewport(MOVIL);
await sleep(700);
// Al cambiar el tamaño puede que la pantalla se haya cerrado sola; se comprueba y,
// si hace falta, se vuelve a abrir para que el pantallazo sea de la biblioteca.
await page.evaluate(() => {
  if (document.getElementById('bibScreen').hidden) {
    document.getElementById('introOverlay').hidden = false;
    document.getElementById('introBib').click();
  }
});
await sleep(1500);
await page.screenshot({ path: join(SALIDA, 'movil-360.png') });
const movil = await page.evaluate(() => {
  const t = document.querySelector('#bibLista .bib-card');
  const r = t?.getBoundingClientRect();
  return {
    columnas: getComputedStyle(document.getElementById('bibLista')).gridTemplateColumns.split(' ').length,
    anchoTarjeta: Math.round(r?.width || 0),
    altoTarjeta: Math.round(r?.height || 0),
    // En el móvil el botón de atrás tiene que verse grande para el dedo.
    boton: Math.round(document.getElementById('bibBack').getBoundingClientRect().width),
  };
});
console.log('móvil 360:', JSON.stringify(movil));

// Orden: se comprueba que el botón de ordenar cambia el listado.
const ordenes = await page.evaluate(async () => {
  const salida = [];
  for (let i = 0; i < 3; i++) {
    document.getElementById('bibOrden').click();
    await new Promise((r) => setTimeout(r, 400));
    salida.push({
      txt: document.getElementById('bibOrdenTxt').textContent,
      primero: document.querySelector('#bibLista .bib-nom')?.textContent || '',
    });
  }
  return salida;
});
console.log('órdenes:', JSON.stringify(ordenes));

// Filtro: escribir en el buscador deja solo lo que coincide.
const filtro = await page.evaluate(async () => {
  document.getElementById('bibOrden').click(); // volver a recientes
  document.getElementById('bibBuscar').click();
  const input = document.getElementById('bibFiltro');
  input.value = '011';
  input.dispatchEvent(new Event('input'));
  await new Promise((r) => setTimeout(r, 600));
  const n = document.querySelectorAll('#bibLista .bib-card').length;
  const visible = !document.getElementById('bibBuscaRow').hidden;
  input.value = '';
  input.dispatchEvent(new Event('input'));
  return { tarjetas: n, visible, cuenta: document.getElementById('bibCuenta').textContent };
});
console.log('filtro "011":', JSON.stringify(filtro));
await sleep(800);
await page.screenshot({ path: join(SALIDA, 'movil-filtro.png') });

await page.setViewport({ width: 1280, height: 900 });
await sleep(700);
await page.evaluate(() => {
  if (document.getElementById('bibScreen').hidden) {
    document.getElementById('introOverlay').hidden = false;
    document.getElementById('introBib').click();
  }
});
await sleep(1500);
await page.screenshot({ path: join(SALIDA, 'ordenador.png') });
const escanear = await page.evaluate(() => ({
  // El botón solo aparece donde el sistema deja leer carpetas del disco.
  // Se mira si se VE, no el atributo: un display:flex del CSS puede ganarle a
  // [hidden] y dejarlo visible aunque el código lo oculte (ya pasó).
  hayBoton: getComputedStyle(document.getElementById('bibEscanear')).display !== 'none',
  api: typeof window.showDirectoryPicker === 'function',
}));
console.log('botón de carpeta en el ordenador:', JSON.stringify(escanear));

console.log('pantallazos en', SALIDA);
await navegador.close();
await rm(PERFIL, { recursive: true, force: true });
