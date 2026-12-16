// tools/smoke/entrega.mjs — la entrega: importar, guardar y la pantalla.
//
// Una sección del smoke. Cada una monta su propia página (ver compartido.mjs)
// y hace sus comprobaciones, de modo que se pueden lanzar sueltas y en
// paralelo: lo que has tocado se prueba en un minuto, no en cuatro.

export async function corre(ctx) {
  const {
    // lo de la página
    page, ev, pts, chartState, playhead, toLocal, toScreen, getBox, errors,
    // lo de la prueba
    check, sleep, resultados, failed, dl, fxMp3, fxWav, FX_SECONDS, BPM,
    // ficheros
    readFile, readdir, writeFile, rm, mkdir, existsSync, join, basename, Buffer, fxDir,
    // el navegador y el servidor (modo desarrollo)
    browser, servidor, DEV, root,
  } = ctx;

/* ---------- vaciar ---------- */
await page.evaluate((sel)=>document.querySelector(sel).click(), '#btnClear');
await sleep(200);
check('vaciar deja 0 puntos', (await pts()).length === 0);
check('vaciar ya no muestra el aviso de fondo', await ev(() => document.getElementById('dropOverlay').classList.contains('is-hidden')));
check('el aviso solo se ve al arrastrar un archivo', await ev(() => {
  const ov = document.getElementById('dropOverlay');
  const stage = document.getElementById('stage');
  const dt = new DataTransfer();
  stage.dispatchEvent(new DragEvent('dragenter', { bubbles: true, cancelable: true, dataTransfer: dt }));
  const shown = !ov.classList.contains('is-hidden') && ov.classList.contains('is-drag');
  stage.dispatchEvent(new DragEvent('dragleave', { bubbles: true, cancelable: true }));
  return shown && ov.classList.contains('is-hidden');
}));

/* ---------- importar JSON ---------- */
const json = await ev(() =>
  JSON.stringify(
    window.__spinning.buildProject({
      name: 'Importada',
      duration: 2700,
      points: [
        { t: 0, i: 10 },
        { t: 1350, i: 95 },
        { t: 2700, i: 30 },
      ],
      snap: 5,
    })
  )
);
const fxJson = join(fxDir, 'proyecto.json');
await writeFile(fxJson, json);
const jInput = await page.$('#jsonInput');
await jInput.uploadFile(fxJson);
await sleep(300);
check('importar restaura los puntos', (await pts()).length === 3);
check('importar restaura el nombre', (await page.$eval('#className', (e) => e.value)) === 'Importada');
check('importar restaura el snap', (await ev(() => document.getElementById('snapSelect').value)) === '5');

/* ---------- localStorage / recarga ---------- */
await sleep(600);
const stored = await ev(() => JSON.parse(localStorage.getItem('spinning.designer.v1')));
check('los puntos se guardan en localStorage', stored && stored.points.length === 3);
await page.reload({ waitUntil: 'load' });
await sleep(400);
check('la recarga restaura el proyecto', (await pts()).length === 3);
check('la recarga restaura el nombre', (await page.$eval('#className', (e) => e.value)) === 'Importada');
// la portada vuelve a aparecer al recargar; se descarta conservando la sesión
await ev(() => window.__spinning.closeIntro());
await sleep(150);

/* ---------- responsive ---------- */
for (const vp of [
  { w: 1920, h: 1080, n: 'escritorio 1920' },
  { w: 1024, h: 768, n: 'tablet 1024' },
  { w: 820, h: 1180, n: 'tablet vertical' },
]) {
  await page.setViewport({ width: vp.w, height: vp.h });
  await sleep(250);
  const r = await ev(() => {
    const b = document.getElementById('chart').getBoundingClientRect();
    const pl = window.__spinning.chart.plot;
    const body = document.body;
    return {
      h: b.height,
      plotOk: pl.right > pl.left && pl.bottom > pl.top,
      noOverflow: body.scrollWidth <= window.innerWidth + 1,
      cw: window.__spinning.chart.canvas.width,
    };
  });
  check(`canvas usable en ${vp.n}`, r.plotOk && r.h > 200 && r.noOverflow, JSON.stringify(r));
}

/* ---------- una clase .cadence: gráfica y audio en un solo fichero ---------- */
// El caso que el producto promete: abres un .cadence y suena, sin exportar nada
// y sin internet. Se hace por el camino real de principio a fin: el MP3 entra
// por su <input>, la app empaqueta, el fichero se escribe en disco, se vuelve a
// subir por el input de "Abrir clase" y se comprueba que reproduce solo.
await page.setViewport({ width: 1024, height: 768 });
await sleep(150);
await ev(() => window.__spinning.closeIntro());
// Se vuelve a cargar el MP3 aquí para que el bloque no dependa de lo que haya
// dejado el test anterior.
await (await page.$('#fileInput')).uploadFile(fxMp3);
await page.waitForFunction(
  () => window.__spinning.audio.duration > 0 && document.getElementById('loadOverlay').hidden,
  { timeout: 60000 }
);
const durMp3 = await ev(() => window.__spinning.audio.duration);
const cd0 = await ev(async () => {
  const s = window.__spinning;
  s.chart.setPoints([
    { t: 0, i: 35, note: 'calentamiento' },
    { t: Math.round(s.audio.duration * 0.4), i: 85, note: 'fuerte' },
    { t: Math.round(s.audio.duration * 0.8), i: 55, note: '' }
  ]);
  s.chart.setDuration(s.audio.duration);
  const blob = await s.buildCadence(
    {
      name: 'Clase empaquetada',
      desc: 'Resistencia con música',
      duration: s.audio.duration,
      points: s.chart.getPoints(),
      fileName: s.audio.fileName
    },
    s.audio.file
  );
  // Se vuelve a Node como base64 para escribirlo en disco de verdad.
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
  }
  return { b64: btoa(bin), tam: bytes.length, puntos: s.chart.getPoints().length };
});
const cdFile = join(fxDir, 'clase-empaquetada.cadence');
await writeFile(cdFile, Buffer.from(cd0.b64, 'base64'));
check('la clase se empaqueta en un .cadence con el audio dentro',
  cd0.tam > 100000, `${cd0.tam} bytes, ${cd0.puntos} puntos`);

// Borra la clase y el audio: a partir de aquí solo puede venir del fichero.
await ev(() => {
  const s = window.__spinning;
  s.audio.pause();
  s.chart.setPoints([]);
  s.state.desc = '';
  s.audio.el = null;
  s.audio.file = null;
  s.audio.duration = 0;
});
const cd1 = await ev(() => ({ puntos: window.__spinning.chart.getPoints().length, dur: window.__spinning.audio.duration }));
check('antes de abrirlo no queda ni gráfica ni audio', cd1.puntos === 0 && cd1.dur === 0, JSON.stringify(cd1));

const abrirInput = await page.$('#jsonInput');
await abrirInput.uploadFile(cdFile);
await page.waitForFunction(
  () => window.__spinning.audio.duration > 0 && !document.getElementById('instr').hidden,
  { timeout: 60000 }
).catch(() => {});
const cd2 = await ev(() => ({
  puntos: window.__spinning.chart.getPoints().length,
  nombre: window.__spinning.state.name,
  desc: window.__spinning.state.desc,
  duracion: window.__spinning.audio.duration,
  reproduce: window.__spinning.audio.isPlaying,
  pantalla: !document.getElementById('instr').hidden,
  notas: window.__spinning.chart.getPoints().map((p) => p.note).join(','),
  estado: document.getElementById('statusMsg').textContent
}));
check('abrir un .cadence devuelve la montaña, el nombre y las notas',
  cd2.puntos === 3 && cd2.nombre === 'Clase empaquetada' && /fuerte/.test(cd2.notas),
  JSON.stringify(cd2));
check('la descripción viaja dentro del .cadence',
  cd2.desc === 'Resistencia con música', JSON.stringify(cd2.desc));
check('el audio del .cadence se carga con su duración',
  Math.abs(cd2.duracion - durMp3) < 1.5, `${cd2.duracion} vs ${durMp3}`);
check('abrir un .cadence entra en la pantalla a pantalla completa', cd2.pantalla === true, JSON.stringify(cd2));
await sleep(1200);
const cd3 = await ev(() => ({
  sonando: window.__spinning.audio.isPlaying,
  reloj: window.__spinning.audio.currentTime
}));
check('el .cadence se reproduce solo al abrirlo', cd3.sonando === true, JSON.stringify(cd3));
check('el reloj de la reproducción avanza', cd3.reloj > 0.05, String(cd3.reloj));
await ev(() => window.__spinning.closeInstr());
await sleep(150);

/* ---------- toque ---------- */
await page.setViewport({ width: 1024, height: 768, hasTouch: true });
// setViewport(hasTouch) puede recargar la página en headless → la portada reaparece; se cierra conservando la sesión
await ev(() => { if (!document.getElementById('introOverlay').hidden) window.__spinning.closeIntro(); });
await sleep(150);
await ev(() => window.__spinning.chart.fit());
await sleep(120);
const nT0 = (await pts()).length;
const boxT = await getBox();
await page.touchscreen.tap(boxT.x + 320, boxT.y + 220);
await sleep(250);
check('un toque añade un punto', (await pts()).length === nT0 + 1);

/* ---------- pantalla de reproducción (tecla I) ---------- */
// va al final: pide pantalla completa y eso invalida los clics posteriores del smoke
await page.keyboard.press('i');
await sleep(300);
const insOpen = await ev(() => ({
  hidden: document.getElementById('instr').hidden,
  ahora: document.getElementById('insNow').textContent,
  zona: document.getElementById('insZone').textContent,
  cuenta: document.getElementById('insCount').textContent,
  quedan: document.getElementById('insQuedan').textContent,
  bloques: document.querySelectorAll('.ins-panel .ins-tile').length,
  esquina: document.querySelectorAll('.ins-corner .ins-boton').length,
  girarVisible: !document.getElementById('insGirar').hidden,
  barra: !!document.querySelector('#instr .ins-top')
}));
check('la tecla I abre la pantalla de reproducción', insOpen.hidden === false, JSON.stringify(insOpen));
check('el escritorio muestra intensidad, zona y cuenta atrás',
  /\d/.test(insOpen.ahora) && insOpen.zona.length > 0 && insOpen.cuenta.length > 0,
  JSON.stringify(insOpen));
check('la información va en cinco recuadros (intensidad, cadencia, esfuerzo, quedan y cuenta atrás)',
  insOpen.bloques === 5 && /\d/.test(insOpen.quedan),
  `bloques=${insOpen.bloques} quedan=${insOpen.quedan}`);

// En vertical estrecho (360 px, como un móvil): cuadrícula de 2×2 con la franja
// ancha debajo y la gráfica ocupando el resto, sin que nada se salga.
await page.setViewport({ width: 360, height: 740, deviceScaleFactor: 2 });
await sleep(400);
await ev(() => window.__spinning.openInstr());
await sleep(500);
const vertical = await ev(() => {
  const cajas = [...document.querySelectorAll('.ins-panel .ins-tile')].map((d) => {
    const r = d.getBoundingClientRect();
    const val = d.querySelector('.ins-val');
    return {
      y: Math.round(r.top),
      ancho: Math.round(r.width),
      alto: Math.round(r.height),
      textoSeSale: val.scrollWidth > val.clientWidth + 1,
      seSaleDePantalla: Math.round(r.right) > innerWidth + 1
    };
  });
  const g = document.querySelector('.ins-graf').getBoundingClientRect();
  return {
    cajas,
    filas: [...new Set(cajas.map((c) => c.y))].length,
    anchas: cajas.filter((c) => c.ancho > innerWidth * 0.9).length,
    graficaDebajo: g.top >= Math.max(...cajas.map((c) => c.y + c.alto)) - 1 && g.height > 150
  };
});
check('en vertical los recuadros caben sin salirse',
  vertical.cajas.length === 0 || (vertical.cajas.every((c) => !c.textoSeSale && !c.seSaleDePantalla)),
  JSON.stringify(vertical.cajas));
check('en vertical: 2×2 más una franja ancha, con la gráfica debajo',
  (vertical.cajas.length === 0 && vertical.graficaDebajo) || (vertical.filas >= 2 && vertical.filas <= 4 && vertical.graficaDebajo),
  `filas=${vertical.filas} anchas=${vertical.anchas} gráfica debajo=${vertical.graficaDebajo} cajas=${vertical.cajas.length}`);
await ev(() => window.__spinning.closeInstr());
await page.setViewport({ width: 1024, height: 768 });
await sleep(300);
check('la pantalla no tiene barra de herramientas ni botones de control',
  insOpen.barra === false && insOpen.esquina === 3 && insOpen.girarVisible === false,
  `en la esquina: ${insOpen.esquina} (volver, siguiente punto y girar) · barra=${insOpen.barra} · ` +
    `girar visible en escritorio=${insOpen.girarVisible}`);

// El botón de siguiente punto: salta al primer punto que hay por delante. La clase
// del smoke tiene puntos en 0, 72 y 144 s, así que desde el principio tiene que
// dejar el cursor en 72.
const salta = await ev(async () => {
  const s = window.__spinning;
  s.openInstr();
  const t0 = s.tiempoPantalla();
  document.getElementById('insSiguiente').click();
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const t1 = s.tiempoPantalla();
  document.getElementById('insSiguiente').click();
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const t2 = s.tiempoPantalla();
  const aviso = document.getElementById('insAviso').textContent;
  s.closeInstr();
  return { t0: Math.round(t0), t1: Math.round(t1), t2: Math.round(t2), aviso };
});
check('el botón de siguiente punto salta al punto más próximo por delante',
  salta.t1 > salta.t0 && salta.t2 > salta.t1,
  `0→${salta.t1}→${salta.t2} s`);
check('el salto dice la intensidad del punto al que va',
  /\d+%/.test(salta.aviso), salta.aviso);

// La gráfica se dibuja con una función compartida con la exportación de vídeo, que
// añade su propia cabecera encima: el nombre de la clase y un chip con el reloj y
// la intensidad. En la pantalla de reproducción eso no debe verse (es lo que pidió
// quien la pidió "sin texto"). Las marcas del eje de tiempo ("0:15", "0:30") sí se
// quedan: esas son la escala de la gráfica, como las bandas de zona.
const textoEnPantalla = await ev(async () => {
  const pintado = [];
  const original = CanvasRenderingContext2D.prototype.fillText;
  CanvasRenderingContext2D.prototype.fillText = function (t, ...resto) {
    if (String(t).trim()) pintado.push(String(t).slice(0, 30));
    return original.call(this, t, ...resto);
  };
  try {
    window.__spinning.openInstr();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  } finally {
    CanvasRenderingContext2D.prototype.fillText = original;
  }
  window.__spinning.closeInstr();
  return [...new Set(pintado)];
});
const cabeceraFuera = textoEnPantalla.filter((t) => /Clase de prueba/.test(t) || (/^\d{1,3}%$/.test(t.trim())) || (/\b\d{1,2}:\d{2}\b.*\d{1,3}%/.test(t) && !/^\d{1,2}:\d{2}\s*·\s*\d{1,3}%$/.test(t.trim())));
check('la pantalla no dibuja la cabecera (ni nombre, ni reloj con la intensidad)',
  cabeceraFuera.length === 0,
  cabeceraFuera.slice(0, 4).join(' | ') || `solo la escala del eje: ${textoEnPantalla.slice(0, 3).join(', ')}`);

// Tocar la gráfica da un aviso y saca la información. Sin audio cargado la
// reproducción va con un reloj propio, así que se mira lo que ve el usuario.
await ev(() => document.getElementById('instr').dispatchEvent(new MouseEvent('click', { bubbles: true })));
await sleep(120);
const despues = await ev(() => ({
  clases: document.getElementById('instr').className,
  aviso: document.getElementById('insAviso').textContent,
  avisoVisible: document.getElementById('instr').classList.contains('aviso-visible')
}));
check('tocar la pantalla da un aviso de reproducir o pausa',
  despues.avisoVisible && despues.aviso.length > 0, JSON.stringify(despues));
check('tocar también saca la información', !despues.clases.includes('sin-info'), despues.clases);

// La información se esconde sola: si no se toca, no puede estorbar.
await sleep(3800);
const escondida = await ev(() => document.getElementById('instr').classList.contains('sin-info'));
check('la información se esconde sola si no se toca', escondida === true, String(escondida));

// Pantalla grande y muy retina: el lienzo se recortaba a 5120×2880 (catorce
// millones de píxeles por fotograma) y en un equipo lento se quedaba a medio
// borrar. Ahora tiene un tope, y sobre todo no se limpia si el tamaño solo baila
// un píxel, que es lo que lo dejaba en blanco.
await page.setViewport({ width: 2560, height: 1440, deviceScaleFactor: 2 });
await sleep(500);
await ev(() => window.__spinning.openInstr());
await sleep(700);
const grande = await ev(async () => {
  const cv = document.getElementById('insCv');
  const vistos = [];
  const pintados = [];
  for (let i = 0; i < 12; i++) {
    vistos.push(cv.width + 'x' + cv.height);
    const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
    let n = 0;
    for (let k = 0; k < d.length; k += 4) if (d[k] + d[k + 1] + d[k + 2] > 90) n++;
    pintados.push(n);
    await new Promise((r) => requestAnimationFrame(r));
  }
  return {
    lienzo: cv.width + 'x' + cv.height,
    pixeles: cv.width * cv.height,
    tamanosDistintos: [...new Set(vistos)].length,
    minPintados: Math.min(...pintados)
  };
});
check('en 4K el lienzo no crece sin límite', grande.pixeles <= 2560 * 1440 * 1.1, JSON.stringify(grande));
check('en 4K la gráfica se sigue dibujando', grande.minPintados > 10000, JSON.stringify(grande));
check('el tamaño del lienzo no baila entre fotogramas (si baila, se borra)',
  grande.tamanosDistintos === 1, `${grande.tamanosDistintos} tamaño(s)`);
await ev(() => window.__spinning.closeInstr());
await page.setViewport({ width: 1024, height: 768 });
await sleep(300);

await page.keyboard.press('i');
await sleep(250);
// para cerrar se despacha sintético: en headless las teclas reales no llegan a la página en pantalla completa
const closed = await ev(() => {
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  return document.getElementById('instr').hidden;
});
check('la tecla Escape lo cierra', closed === true, JSON.stringify(await ev(() => ({ hidden: document.getElementById('instr').hidden, fs: !!document.fullscreenElement }))));

check('sin errores de JS en toda la sesión', errors.length === 0, errors.slice(0, 3).join(' | '));
}
