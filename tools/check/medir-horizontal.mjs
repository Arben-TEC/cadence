// tools/check/medir-horizontal.mjs — comprueba que la gráfica no se achica en horizontal.
//
//   uso: node tools/check/medir-horizontal.mjs
//
// El bug que vigila: `ChartGraf._resize` se imponía un tamaño mínimo de 320×220
// en el lienzo. Con el móvil girado la caja real del escenario mide bastante
// menos de 220 px de alto, así que el buffer del canvas quedaba más grande que su
// caja, el navegador comprimía el dibujo y la gráfica salía encogida sin error
// ni aviso. Además, con la barra de título, la de herramientas y la de estado, el
// escenario se quedaba en un tercio de la pantalla.
//
// Se mide con `uiautomator dump`, que da el rectángulo real de cada elemento tal
// y como lo ve el sistema. Es más fiable que contar píxeles de una captura
// porque son las medidas del layout, no una impresión.
//
// Sale con código distinto de 0 si la gráfica no llena el escenario.

import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const ADB = join(root, '.tooling', 'android-sdk', 'platform-tools', 'adb.exe');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const adb = (...a) => run(ADB, a, { maxBuffer: 1 << 26 });

/** "bounds=[0,420][2412,897]" → {x0, y0, x1, y1} */
function rect(bounds) {
  const m = bounds.match(/\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]/);
  return m
    ? { x0: +m[1], y0: +m[2], x1: +m[3], y1: +m[4] }
    : null;
}

async function ids(ids) {
  await adb('shell', 'uiautomator', 'dump', '/sdcard/ui.xml');
  const { stdout } = await adb('shell', 'cat', '/sdcard/ui.xml');
  const xml = stdout.toString();
  const fuera = {};
  for (const id of ids) {
    const n = xml.match(new RegExp(`<node[^>]*resource-id="${id}"[^>]*>`));
    const b = n && n[0].match(/bounds="([^"]+)"/);
    fuera[id] = b ? rect(b[1]) : null;
  }
  // El nodo raíz es la ventana, y sus bounds son el tamaño real de la pantalla
  // con la orientación puesta: sirve de denominador para medir cuánto alto se
  // queda la gráfica.
  const raiz = xml.match(/<hierarchy[^>]*>\s*<node[^>]*bounds="([^"]+)"/);
  fuera.pantalla = raiz ? rect(raiz[1]) : null;
  return fuera;
}

let failed = 0;
function check(nombre, ok, detalle = '') {
  console.log(`  ${ok ? 'ok  ' : 'FALLA'}  ${nombre}${detalle ? ' → ' + detalle : ''}`);
  if (!ok) failed++;
}

const ECS = process.env.ADB_DEVICE;

async function girar(user_rotation) {
  const extra = ECS ? ['-s', ECS] : [];
  await adb(...extra, 'shell', 'settings', 'put', 'system', 'user_rotation', String(user_rotation));
  await sleep(4000);
}

console.log('medir-horizontal: la gráfica debe llenar el escenario con el móvil girado');

// El escenario y el lienzo son lo que hay que comparar; los otros dos acotan el
// espacio que la app gasta en cromo.
const ELEMENTOS = ['stage', 'chart', 'toolbar', 'topbar'];
await adb('shell', 'settings', 'put', 'system', 'accelerometer_rotation', '0');

await girar(0);
const vertical = await ids(ELEMENTOS);
await girar(1);
const horizontal = await ids(ELEMENTOS);

const desc = (r) => (r ? `${r.x1 - r.x0}×${r.y1 - r.y0} px` : 'no está en pantalla');
console.log(`\n  vertical   escenario ${desc(vertical.stage)}   gráfica ${desc(vertical.chart)}`);
console.log(`  horizontal escenario ${desc(horizontal.stage)}   gráfica ${desc(horizontal.chart)}`);

check('el móvil se ha girado de verdad',
  !!horizontal.stage && horizontal.stage.x1 > (vertical.stage?.x1 ?? 0),
  `${vertical.stage ? vertical.stage.x1 : '?'} → ${horizontal.stage ? horizontal.stage.x1 : '?'} px de ancho`);

if (horizontal.stage && horizontal.chart) {
  const stage = horizontal.stage;
  const chart = horizontal.chart;

  // La gráfica debe ocupar el escenario entero: es su único hijo y va con
  // width/height al 100 %. Los pocos píxeles de diferencia son el relleno.
  const margenAncho = stage.x1 - stage.x0 - (chart.x1 - chart.x0);
  const margenAlto = stage.y1 - stage.y0 - (chart.y1 - chart.y0);
  check('la gráfica llena el ancho del escenario', margenAncho >= 0 && margenAncho < 40,
    `sobran ${margenAncho} px a lo largo`);
  check('la gráfica llena el alto del escenario', margenAlto >= 0 && margenAlto < 40,
    `sobran ${margenAlto} px de alto`);

  // El fallo original: en horizontal el escenario cae por debajo de los 220 px que
  // el lienzo se imponía. Si se queda corto, la gráfica se comprime.
  const altoGrafica = chart.y1 - chart.y0;
  check('el escenario no baja del mínimo forzado del lienzo (220 px)', altoGrafica >= 220,
    `${altoGrafica} px de alto`);

  // Y tiene que aprovechar la pantalla: si el cromo de la app (barra de título,
  // herramientas y estado) se come el escenario, la gráfica sale pequeña aunque
  // llene su caja. En horizontal es la otra mitad del arreglo.
  const pantallaAlta = horizontal.pantalla ? horizontal.pantalla.y1 - horizontal.pantalla.y0 : 0;
  const proporcion = pantallaAlta ? altoGrafica / pantallaAlta : 0;
  check('la gráfica aprovecha el alto de la pantalla en horizontal', proporcion > 0.45,
    `${(proporcion * 100).toFixed(0)} % de los ${pantallaAlta} px de pantalla`);

  // El diseño horizontal es de dos columnas: la gráfica a la izquierda, las
  // herramientas en un panel a la derecha. Si el panel no está a la derecha,
  // significa que la rejilla no se ha aplicado y la barra se ha vuelto a la
  // línea de arriba —justo el defecto que se daba antes.
  if (horizontal.toolbar && horizontal.stage) {
    // 6 px de tolerancia: el borde de 1 px del panel y el redondeo de los bounds
    // hacen que las cajas se toquen, no que se pisen. Lo que no puede pasar es
    // que el panel empiece antes de que acabe la gráfica.
    const aLaDerecha = horizontal.toolbar.x0 >= horizontal.stage.x1 - 6;
    const encima = horizontal.toolbar.y1 <= horizontal.stage.y0 + 6;
    check('las herramientas están en un panel lateral, a la derecha de la gráfica',
      aLaDerecha && !encima,
      `panel en x=${horizontal.toolbar.x0}–${horizontal.toolbar.x1} y=${horizontal.toolbar.y0}–${horizontal.toolbar.y1}, gráfica acaba en x=${horizontal.stage.x1} y=${horizontal.stage.y0}`);
  } else {
    check('el panel lateral de herramientas está en pantalla', false,
      'no se encuentra #toolbar con la app en horizontal');
  }

  // Y la cabecera tiene que ser una línea fina, no media pantalla.
  if (horizontal.topbar && pantallaAlta) {
    const altoBarra = horizontal.topbar.y1 - horizontal.topbar.y0;
    check('la cabecera no se come el alto de la pantalla', altoBarra < pantallaAlta * 0.15,
      `${altoBarra} px de ${pantallaAlta}`);
  }
} else {
  check('el escenario y la gráfica están en pantalla', false,
    'la app no está en la pantalla de edición (¿está abierta la hoja de herramientas?)');
}

// Se deja el móvil como estaba.
await girar(0);
await adb('shell', 'settings', 'put', 'system', 'accelerometer_rotation', '1');

console.log(failed ? `\n${failed} comprobación(es) fallida(s)` : '\nhorizontal correcto');
process.exit(failed ? 1 : 0);