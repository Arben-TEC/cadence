// Comprobación local en la app de escritorio YA INSTALADA, como la usaría una
// persona: guardar una clase con el botón, abrir "Mis clases" desde la portada,
// comprobar que sale en miniatura con su nombre y que al tocarla se pone a sonar a
// pantalla completa sin exportar nada.
//
// No usa el portable ni el código fuente: arranca el ejecutable instalado.
import { existsSync, rmSync } from 'node:fs';
import { cacheNavegador, dirTemporalSync } from '../dev/tmp.mjs';
import { join } from 'node:path';

process.env.PUPPETEER_CACHE_DIR = process.env.PUPPETEER_CACHE_DIR || cacheNavegador;
const { default: puppeteer } = await import('puppeteer');

const EXE = process.env.LOCALAPPDATA + '\\Programs\\Cadence\\Cadence.exe';
const perfil = dirTemporalSync('cadence-instalada');
const descargas = join(perfil, 'descargas');
const PORT = 9900 + Math.floor(Math.random() * 90);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let fallos = 0;
function check(nombre, ok, extra = '') {
  console.log((ok ? '  ok   ' : '  FAIL ') + nombre + (extra ? ' → ' + extra : ''));
  if (!ok) fallos++;
}

if (!existsSync(EXE)) {
  console.error('no está instalado: ' + EXE);
  process.exit(1);
}

const hijo = (await import('node:child_process')).spawn(
  EXE,
  [`--remote-debugging-port=${PORT}`, `--user-data-dir=${perfil}`],
  { stdio: 'ignore' }
);
let listo = false;
for (let i = 0; i < 60 && !listo; i++) {
  try {
    listo = (await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok;
  } catch {
    /* todavía no */
  }
  if (!listo) await sleep(250);
}
if (!listo) {
  console.error('la app instalada no abrió el puerto de depuración');
  hijo.kill();
  process.exit(1);
}

const navegador = await puppeteer.connect({ browserURL: `http://127.0.0.1:${PORT}`, defaultViewport: null });
const page = await (await navegador.waitForTarget((t) => t.type() === 'page' && t.url().startsWith('app://'), { timeout: 20000 })).page();
const errores = [];
page.on('pageerror', (e) => errores.push('pageerror: ' + e.message));
page.on('console', (m) => m.type() === 'error' && errores.push('console: ' + m.text()));
await page.waitForFunction('window.__spinning && window.__spinning.chart', { timeout: 20000 });

// Las descargas a una carpeta fija: así el diálogo del sistema no aparece y la clase
// se guarda en la biblioteca sin que haya que responder a nada.
const cdp = await page.createCDPSession();
await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: descargas });

// Se carga un MP3 de verdad y se dibuja una clase con nombre y canción.
const { testMp3 } = await import('../dev/mp3-fixture.mjs');
const mp3 = testMp3(180);
await page.evaluate(() => window.__spinning.closeIntro());
await page.evaluate(async (datos) => {
  const s = window.__spinning;
  s.state.name = 'Clase de la app instalada';
  await s.loadFile(new File([new Uint8Array(datos)], 'Cancion de prueba.mp3', { type: 'audio/mpeg' }));
  s.chart.setDuration(1080);
  s.chart.setPoints(
    Array.from({ length: 24 }, (_, k) => ({ t: k * 45, i: 25 + 65 * Math.abs(Math.sin(k / 2.6)) }))
  );
  document.getElementById('btnCadence').click();
}, Array.from(mp3));

let aviso = '';
for (let i = 0; i < 80; i++) {
  await sleep(250);
  aviso = await page.evaluate(() => document.getElementById('statusMsg').textContent);
  if (/Clase guardada|No se pudo/.test(aviso)) break;
}
check('guardar una clase con el botón de la app instalada', /Clase guardada/.test(aviso), aviso);
check('el aviso dice que ha quedado en Mis clases', /en Mis clases/.test(aviso), aviso);

// "Mis clases" desde la portada, como lo haría el usuario.
await page.evaluate(() => {
  document.getElementById('introOverlay').hidden = false;
  document.getElementById('introBib').click();
});
await sleep(2500);

const bib = await page.evaluate(() => {
  const card = document.querySelector('#bibLista .bib-card');
  const cv = card?.querySelector('.bib-mini');
  let pintada = false;
  if (cv) {
    const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
    const primero = [d[0], d[1], d[2]];
    for (let i = 0; i < d.length; i += 4) {
      if (d[i] !== primero[0] || d[i + 1] !== primero[1] || d[i + 2] !== primero[2]) {
        pintada = true;
        break;
      }
    }
  }
  return {
    pantalla: !document.getElementById('bibScreen').hidden,
    cuenta: document.getElementById('bibCuenta').textContent,
    nombre: card?.querySelector('.bib-nom')?.textContent || '',
    cancion: card?.querySelector('.bib-can')?.textContent || '',
    duracion: card?.querySelector('.bib-dur')?.textContent || '',
    miniaturaPintada: pintada,
    alto: Math.round(card?.getBoundingClientRect().height || 0),
    // El botón de carpeta solo puede existir si el sistema deja leer carpetas.
    escanear: !document.getElementById('bibEscanear').hidden,
  };
});
check('"Mis clases" se abre como pantalla completa', bib.pantalla, `z-index de la pantalla`);
check('la clase aparece en la lista', /1 CLASE/.test(bib.cuenta), bib.cuenta);
check('con el nombre de la clase, no el del archivo', bib.nombre === 'Clase de la app instalada', `«${bib.nombre}»`);
check('con la canción', /Cancion de prueba/.test(bib.cancion), `«${bib.cancion}»`);
// La duración de la clase es la del audio. Aquí la montaña es de 18 min y el MP3 de
// 3: si se guardara con la duración de la montaña, la clase quedaría corta y los
// puntos de más no se podrían alcanzar.
// La duración de la clase es la de la montaña. Aquí la montaña es de 18 min y el MP3
// de 3: si se guardara con la duración del audio, la clase quedaría corta y los
// puntos de más no se podrían alcanzar.
check('con la duración de la montaña, no la del MP3', /18:00/.test(bib.duracion), bib.duracion);
check('la miniatura dibuja la montaña', bib.miniaturaPintada, `tarjeta de ${bib.alto} px`);
check('en el ordenador se puede elegir una carpeta', bib.escanear === true, `botón visible=${bib.escanear}`);
// Al tocarla: pantalla completa con el audio sonando, sin exportar nada.
const abierto = await page.evaluate(async () => {
  document.querySelector('#bibLista .bib-card').click();
  await new Promise((r) => setTimeout(r, 4500));
  const s = window.__spinning;
  return {
    biblioteca: !document.getElementById('bibScreen').hidden,
    pantallaCompleta: !document.getElementById('instr').hidden,
    puntos: s.chart.getPoints().length,
    audio: s.audio.el ? Math.round(s.audio.duration) : 0,
    sonando: s.audio.el ? s.audio.isPlaying : false,
    duracionClase: Math.round(s.chart.totalDuration),
    quedan: document.getElementById('insQuedan').textContent,
  };
});
check('la clase abierta dura lo que la montaña', abierto.duracionClase === 1080,
  `${abierto.duracionClase} s, "quedan" ${abierto.quedan}`);
check('al tocarla se sale de la lista', abierto.biblioteca === false, `biblioteca=${abierto.biblioteca}`);
check('se abre a pantalla completa', abierto.pantallaCompleta, `pantalla=${abierto.pantallaCompleta}`);
check('la clase conserva sus 24 puntos', abierto.puntos === 24, `${abierto.puntos} puntos`);
check('trae su audio, sin volver a exportar nada', abierto.audio > 0, `${abierto.audio} s`);
check('y suena', abierto.sonando === true, `sonando=${abierto.sonando}`);

// El botón de siguiente punto, que también es nuevo.
const salto = await page.evaluate(async () => {
  const antes = window.__spinning.tiempoPantalla();
  document.getElementById('insSiguiente').click();
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const despues = window.__spinning.tiempoPantalla();
  return { antes: Math.round(antes), despues: Math.round(despues) };
});
check('el botón de siguiente punto salta hacia delante', salto.despues > salto.antes, `${salto.antes}→${salto.despues} s`);

check('sin errores de JS en toda la sesión', errores.length === 0, errores.slice(0, 2).join(' | '));

await navegador.disconnect();
hijo.kill();
// El ejecutable tarda en soltar la carpeta de perfil: si se borra antes, salta EPERM.
// Es limpieza, no una comprobación, así que un fallo aquí no debe tapar el resultado.
await sleep(1500);
try {
  rmSync(perfil, { recursive: true, force: true, maxRetries: 8, retryDelay: 300 });
} catch {
  console.log('  (aviso: no se pudo borrar el perfil temporal ' + perfil + ')');
}
console.log(fallos ? `\n${fallos} comprobación(es) fallida(s)` : '\ntodo correcto en la app instalada');
process.exit(fallos ? 1 : 0);
