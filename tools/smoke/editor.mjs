// tools/smoke/editor.mjs — el editor: puntos, teclado, bloques.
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
    readFile, readdir, writeFile, rm, mkdir, existsSync, join, basename, Buffer,
    // el navegador y el servidor (modo desarrollo)
    browser, servidor, DEV, root,
  } = ctx;

/* ---------- carga inicial ---------- */
check('la página carga sin errores de JS', errors.length === 0, errors.join(' | ').slice(0, 120));
// El bundle es un archivo único; la página de desarrollo carga los módulos
// sueltos, así que ahí sí hay scripts con src.
if (!DEV) {
  check(
    'archivo único sin dependencias externas',
    await ev(() => document.querySelectorAll('script[src], link[rel=stylesheet]').length === 0)
  );
}

// El primer pintado llega en el primer rAF, que no se ha pedido al abrir la
// página: hay que esperarlo en vez de asumirlo a los 400 ms.
//
// El umbral es del 3 % y no del 5 %: al abrir, detrás de la portada, el gráfico
// está vacío y solo pintan la rejilla y las zonas de intensidad, que ocupan
// alrededor del 4,5 % de los píxeles muestreados. Con el 5 % daba falso negativo
// en headless, donde el suavizado del fondo no sumaba nada. Lo que se quiere
// comprobar aquí es "no sale en blanco", y un canvas vacío da 0.
const painted = await page
  .waitForFunction(
    () => {
      const c = document.getElementById('chart');
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let lit = 0;
      const samples = Math.floor(d.length / (4 * 97));
      for (let i = 0; i < d.length; i += 4 * 97) if (d[i] > 25 || d[i + 1] > 25 || d[i + 2] > 35) lit++;
      return lit > samples * 0.03 ? { lit, samples } : null;
    },
    { timeout: 10000, polling: 100 }
  )
  .then((h) => h.jsonValue())
  .catch(() => ({ lit: 0, samples: 0 }));
check('el canvas se dibuja', painted.lit > painted.samples * 0.03, JSON.stringify(painted));

/* ---------- portada de inicio ---------- */
check(
  'la portada se muestra al abrir',
  await ev(() => !document.getElementById('introOverlay').hidden)
);
check(
  'la portada muestra la marca de la casa y el codename',
  await ev(() => {
    const code = document.querySelector('#introOverlay .intro-foot').textContent.replace(/\s+/g, ' ');
    return code.includes('Arben-Tec') && document.getElementById('introTitle').textContent.trim().toLowerCase() === 'cadence' &&
      document.getElementById('introTitle').textContent.trim().toLowerCase() === 'cadence';
  })
);
check(
  'la portada lleva el isotipo de Arben-Tec',
  await ev(() => !!document.querySelector('#introOverlay .intro-icon'))
);

/* ---------- nueva gráfica (diálogo) ---------- */
// "Nueva gráfica" no cierra la portada por su cuenta: abre el diálogo de nueva
// clase. Sin canción ni nombre no hay clase que crear, así que se vuelve a la
// portada sin haber tocado nada (createNewClass en src/main.js).
await page.evaluate((sel)=>document.querySelector(sel).click(), '#introNew');
await sleep(150);
check('"Nueva gráfica" abre el diálogo de nueva clase', await ev(() => document.getElementById('newDialog').open));
await page.evaluate(()=>document.getElementById('newCancel').click());
await sleep(150);
check('el diálogo se cierra al cancelar', await ev(() => !document.getElementById('newDialog').open));

// Con nombre sí crea la clase, y ahí es cuando se aparta la portada.
await page.evaluate((sel)=>document.querySelector(sel).click(), '#introNew');
await sleep(150);
await page.evaluate(() => { document.getElementById('newName').value = 'Clase del smoke'; });
await page.evaluate((sel)=>document.querySelector(sel).click(), '#newCreate');
await sleep(300);
check('crear una clase por su nombre cierra la portada', await ev(() => document.getElementById('introOverlay').hidden));
check('el nombre de la clase queda puesto', (await ev(() => window.__spinning.state.name)) === 'Clase del smoke');

/* ---------- demo ---------- */
await page.evaluate((sel)=>document.querySelector(sel).click(), '#btnDemo');
await sleep(200);
check('el demo crea 16 puntos en 45:00', (await pts()).length === 16);
check('el badge muestra 45:00', (await ev(() => window.__spinning.chart.totalDuration)) === 2700);

/* sin audio: la casilla "incluir audio" debe seguir permitiendo el clic */
await page.evaluate((sel)=>document.querySelector(sel).click(), '#btnVideo');
await sleep(150);
check('sin audio, "incluir audio" sigue activo', await ev(() => document.getElementById('vAudio').disabled === false));
check('sin audio, el aviso avisa de que saldrá mudo', await ev(() => /mudo|sin audio/i.test(document.getElementById('vFormat').textContent)));
await page.evaluate(()=>document.getElementById('vCancelBtn').click());
await sleep(150);
check('el diálogo se cierra al cancelar', await ev(() => !document.getElementById('videoDialog').open));

/* ---------- zoom ---------- */
await page.mouse.move(720, 430);
await page.mouse.wheel({ deltaY: -400 });
await sleep(150);
check('la rueda hace zoom', (await ev(() => window.__spinning.chart.span)) < 2700 * 0.9);
await page.evaluate((sel)=>document.querySelector(sel).click(), '#btnFit');
await sleep(120);
check('Ajustar restaura vista completa', Math.abs((await ev(() => window.__spinning.chart.span)) - 2700) < 1);

await ev(() => window.__spinning.chart.panTo(1200, 120));
await sleep(120);
check('zoom fino de 120 s', Math.abs((await ev(() => window.__spinning.chart.span)) - 120) < 1);

/* ---------- añadir punto ---------- */
const nBefore = (await pts()).length;
const { x, y } = await toScreen(1200, 50);
await page.mouse.click(x, y);
await sleep(200);
const added = await pts();
const idx = await ev(() => window.__spinning.chart.selected);
check('el clic inserta un punto', added.length === nBefore + 1);
check('los puntos quedan ordenados', added.every((p, i) => i === 0 || p.t >= added[i - 1].t));
const pNew = added[idx];
check('tiempo ≈ 1200 con snap a 10 s', pNew.t % 10 === 0 && Math.abs(pNew.t - 1200) <= 10, `t=${pNew.t}`);
check('intensidad ≈ 50', Math.abs(pNew.i - 50) <= 3, `i=${pNew.i}`);
check('el punto nuevo queda seleccionado', idx === added.findIndex((p) => p.t === pNew.t) && pNew.t < 2000, `idx=${idx}`);

/* ---------- arrastrar ---------- */
const p0 = added[idx];
const s0 = await toScreen(p0.t, p0.i);
await page.mouse.move(s0.x, s0.y);
await page.mouse.down();
await page.mouse.move(s0.x + 260, s0.y - 40, { steps: 8 }); // +260px ≈ +19 s (snap 10 s)
await page.mouse.up();
await sleep(150);
const dragged = await pts();
check('arrastrar mueve el punto en X e Y', dragged[idx].t > p0.t && dragged[idx].i > p0.i, JSON.stringify(dragged[idx]));
check('se conserva el orden', dragged.every((p, i) => i === 0 || p.t >= dragged[i - 1].t));

/* no cruzarse: intento de arrastrarlo debajo del anterior */
const cross = await ev((k) => {
  const c = window.__spinning.chart;
  const p = c.getPoints();
  c._movePoint(k, c.timeToX(p[k - 1].t - 900), c.intensityToY(50));
  const q = c.getPoints();
  return { t: q[k].t, prev: q[k - 1].t, ok: q[k].t > q[k - 1].t };
}, idx);
check('los puntos no se cruzan en X', cross.ok, `${cross.prev} < ${cross.t}`);

/* ---------- dblclick borra ---------- */
await ev(() => window.__spinning.chart.panTo(1200, 120));
await sleep(80);
const beforeDel = await pts();
const idxDel = beforeDel.findIndex((p) => p.t >= 1100);
const dPos = await toScreen(beforeDel[idxDel].t, beforeDel[idxDel].i);
// puppeteer no genera el evento nativo 'dblclick'; lo despachamos sinteticamente
await ev((cx, cy) => {
  document.getElementById('chart').dispatchEvent(
    new MouseEvent('dblclick', { bubbles: true, cancelable: true, button: 0, clientX: cx, clientY: cy })
  );
}, dPos.x, dPos.y);
await sleep(200);
const afterDel = await pts();
check('el doble clic borra un punto', afterDel.length === beforeDel.length - 1, `${beforeDel.length} → ${afterDel.length}`);
check('se borró el punto correcto', !afterDel.some((p) => p.t === beforeDel[idxDel].t));

/* ---------- clic derecho borra ---------- */
const beforeRC = await pts();
const rcPos = await toScreen(beforeRC[1].t, beforeRC[1].i);
await ev((cx, cy) => {
  document.getElementById('chart').dispatchEvent(
    new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: cx, clientY: cy })
  );
}, rcPos.x, rcPos.y);
await sleep(200);
const afterRC = await pts();
check('el clic derecho borra un punto', afterRC.length === beforeRC.length - 1, `${beforeRC.length} → ${afterRC.length}`);

/* ---------- deshacer / rehacer ---------- */
const nU0 = (await pts()).length;
await page.evaluate((sel)=>document.querySelector(sel).click(), '#btnUndo');
await sleep(150);
check('deshacer restaura el punto', (await pts()).length === nU0 + 1);
await page.evaluate((sel)=>document.querySelector(sel).click(), '#btnRedo');
await sleep(150);
check('rehacer borra de nuevo', (await pts()).length === nU0);

/* ---------- edición por teclado ---------- */
await page.evaluate((sel)=>document.querySelector(sel).click(), '#modeEdit');
await sleep(60);
const kb0 = await ev(() => {
  const c = window.__spinning.chart;
  c.setSelected(2);
  const p = c.getPoints()[2];
  return { t: p.t, i: p.i, snap: c.snap };
});
await ev(() => document.getElementById('chart').focus());
await page.keyboard.press('ArrowUp');
await sleep(120);
const kbUp = await ev(() => window.__spinning.chart.getPoints()[2]);
check('flecha ↑ sube la intensidad del punto seleccionado', kbUp.i === kb0.i + 1, `${kb0.i} → ${kbUp.i}`);
await page.keyboard.down('Shift');
await page.keyboard.press('ArrowDown');
await page.keyboard.up('Shift');
await sleep(120);
const kbDown = await ev(() => window.__spinning.chart.getPoints()[2]);
check('⇧+flecha mueve 5 puntos', kbDown.i === kbUp.i - 5, `${kbUp.i} → ${kbDown.i}`);
await page.keyboard.press('ArrowRight');
await sleep(120);
const kbT = await ev(() => window.__spinning.chart.getPoints()[2]);
check('flecha → avanza el tiempo un ajuste', kbT.t === kb0.t + kb0.snap, `${kb0.t} → ${kbT.t}`);
const kbUndo = await ev(() => {
  window.__spinning.state; // el historial vive en el módulo
  document.getElementById('btnUndo').click();
  return window.__spinning.chart.getPoints()[2];
});
check('deshacer revierte la ráfaga de teclado de una vez', kbUndo.t === kb0.t, `${kbT.t} → ${kbUndo.t}`);
const kbLimit = await ev(() => {
  const c = window.__spinning.chart;
  c.setSelected(0);
  const t0 = c.getPoints()[0].t;
  c.nudgeSelected(-50, 0);
  return { t0, t1: c.getPoints()[0].t };
});
check('el primer punto no puede cruzar el inicio', kbLimit.t1 === 0, JSON.stringify(kbLimit));
await page.keyboard.press('BracketRight');
await sleep(120);
const kbSel = await ev(() => window.__spinning.chart.selected);
check('] selecciona el punto siguiente', kbSel === 1, `selected=${kbSel}`);

/* ---------- suavizar la montaña ---------- */
// parte del perfil que haya en pantalla: el flujo real es suavizar → deshacer
await ev(() => {
  const c = window.__spinning.chart;
  const p = c.getPoints().map((x, k) => (k === 1 ? { ...x, note: 'sprint' } : x));
  c.setPoints(p); // el comentario debe sobrevivir al suavizado
});
await sleep(120);
const jag = (vals) => vals.slice(1).reduce((s, v, k) => s + Math.abs(v - vals[k]), 0);
const basePts = await pts();
const beforeJag = jag(basePts.map((p) => p.i));
await page.evaluate((sel)=>document.querySelector(sel).click(), '#btnSmooth');
await sleep(200);
const smoothed = await pts();
const afterJag = jag(smoothed.map((p) => p.i));
check('suavizar aplana la montaña', afterJag < beforeJag, `${beforeJag} → ${afterJag}`);
check('suavizar mantiene los extremos',
  smoothed[0].i === basePts[0].i && smoothed[smoothed.length - 1].i === basePts[basePts.length - 1].i);
check('suavizar no mueve los puntos en el tiempo',
  smoothed.every((p, k) => p.t === basePts[k].t && p.note === basePts[k].note));
check('suavizar conserva los comentarios', smoothed.some((p) => p.note));
await page.evaluate((sel)=>document.querySelector(sel).click(), '#btnUndo');
await sleep(200);
const undone = await pts();
check('suavizar se puede deshacer',
  undone.length === basePts.length && undone.every((p, k) => p.i === basePts[k].i),
  jag(undone.map((p) => p.i)));

/* ---------- perfil de bloques ---------- */
// Los mismos puntos, leídos como escalón: cada bloque manda hasta el siguiente.
await page.evaluate((sel)=>document.querySelector(sel).click(), '#shapeBlocks');
await sleep(200);
const blocks = await ev(() => {
  const s = window.__spinning;
  s.chart.setPoints([{ t: 0, i: 20 }, { t: 100, i: 80 }, { t: 200, i: 40 }]);
  s.chart.setDuration(240);
  return {
    shape: s.state.shape,
    activo: document.getElementById('shapeBlocks').classList.contains('is-active'),
    montanaInactivo: !document.getElementById('shapeLine').classList.contains('is-active'),
    en50: s.chart.valueAt(50),
    en150: s.chart.valueAt(150),
    hud: s.chart.snapLabel(),
    puntos: s.chart.getPoints().length,
  };
});
check('el selector de bloque activa el modo sin tocar los datos',
  blocks.shape === 'blocks' && blocks.activo && blocks.montanaInactivo && blocks.puntos === 3,
  JSON.stringify(blocks));
check('en bloques la intensidad se mantiene hasta el punto siguiente',
  blocks.en50 === 20 && blocks.en150 === 80, JSON.stringify(blocks));
check('el HUD anuncia el modo bloques', /^bloques/.test(blocks.hud), blocks.hud);

// el recuento y la nota del resumen hablan de bloques, no de puntos
const blockWording = await ev(() => {
  const sp = window.__spinning;
  sp.chart.setPoints([{ t: 0, i: 20 }, { t: 120, i: 80 }, { t: 240, i: 40 }]);
  sp.updateCounters();
  return {
    contador: document.getElementById('pointsCount').textContent,
    escala: document.getElementById('sumScale').textContent,
  };
});
check('el contador llama bloques a los puntos',
  blockWording.contador === '3 bloques', blockWording.contador);
await page.evaluate((sel)=>document.querySelector(sel).click(), '#btnSummary');
await sleep(250);
const summaryWording = await ev(() => ({
  puntos: document.getElementById('sumPts').textContent,
  escala: document.getElementById('sumScale').textContent,
}));
check('el resumen explica el reparto por bloques',
  summaryWording.puntos === '3 bloques' && /nivel constante/.test(summaryWording.escala),
  JSON.stringify(summaryWording));
await page.evaluate((sel)=>document.querySelector(sel).click(), '#sumClose');
await sleep(150);

// el clic y el arrastre caen en un nivel de zona, no en un valor arbitrario
const blockEdit = await ev(() => {
  const c = window.__spinning.chart;
  c.setPoints([]);
  const before = c.getPoints().length;
  c._handleClick({ x: c.timeToX(50), y: c.intensityToY(47) }, 50);
  const p = c.getPoints()[c.getPoints().length - 1];
  // arrastre vertical a media altura entre dos niveles
  c._movePoint(0, c.timeToX(p.t), c.intensityToY(31));
  const arrastrado = c.getPoints()[0].i;
  // las flechas saltan de nivel en nivel
  c.setSelected(0);
  const i0 = c.getPoints()[0].i;
  c.nudgeSelected(0, 1);
  const i1 = c.getPoints()[0].i;
  c.nudgeSelected(0, 1);
  const i2 = c.getPoints()[0].i;
  return { antes: before, clic: p.i, arrastrado, i0, i1, i2, niveles: [0, 20, 40, 60, 80, 100].includes(i2) };
});
check('en bloques el clic cae en un nivel de zona',
  blockEdit.clic === 40, JSON.stringify(blockEdit));
check('en bloques el arrastre cae en un nivel de zona',
  blockEdit.arrastrado === 40, JSON.stringify(blockEdit));
check('en bloques las flechas saltan de nivel en nivel',
  blockEdit.i1 === 60 && blockEdit.i2 === 80 && blockEdit.niveles, JSON.stringify(blockEdit));

/* ---------- crear un bloque arrastrando ---------- */
// En modo Bloques, arrastrar en horizontal dentro de la gráfica crea el bloque.
// Esto vive en el manejador de arrastre del gráfico, así que hay que mandar
// eventos de puntero de verdad: llamar a los métodos sueltos no lo comprobaría.
const blockDrag = await ev(() => {
  const s = window.__spinning;
  const c = s.chart;
  // Se guardan los puntos de antes: esta prueba vacía la gráfica y, al
  // terminar, la deja como estaba para que lo que viene detrás no cambie.
  const antes = c.getPoints();
  c.setPoints([]);
  const canvas = document.getElementById('chart');
  const r = canvas.getBoundingClientRect();
  const x0 = c.timeToX(20);
  const x1 = c.timeToX(60);
  const y = c.intensityToY(47);
  const puntero = (tipo, x, yy, botones) =>
    canvas.dispatchEvent(new PointerEvent(tipo, {
      bubbles: true,
      cancelable: true,
      pointerId: 11,
      pointerType: 'mouse',
      isPrimary: true,
      button: 0,
      buttons: botones,
      clientX: r.left + x,
      clientY: r.top + yy,
    }));
  puntero('pointerdown', x0, y, 1);
  puntero('pointermove', x1, y, 1);
  puntero('pointerup', x1, y, 0);
  const pts = c.getPoints();
  const red = (v) => Math.round(v * 10) / 10;
  const salida = {
    puntos: pts.map((p) => ({ t: red(p.t), i: p.i })),
    esperado: [
      red(c._snap(c.xToTime(x0), 0, c.totalDuration)),
      red(c._snap(c.xToTime(x1), 0, c.totalDuration)),
    ],
  };
  c.setPoints(antes);
  return salida;
});
check('en bloques, arrastrar en horizontal crea el bloque',
  blockDrag.puntos.length === 2 &&
    blockDrag.puntos[0].t === blockDrag.esperado[0] &&
    blockDrag.puntos[1].t === blockDrag.esperado[1],
  JSON.stringify(blockDrag));
check('el bloque creado sale al nivel de zona, con los dos extremos iguales',
  blockDrag.puntos.length === 2 &&
    blockDrag.puntos[0].i === 40 &&
    blockDrag.puntos[0].i === blockDrag.puntos[1].i,
  JSON.stringify(blockDrag));

/* ---------- la rejilla: pasos finos, marcas visibles y desvío ---------- */
// El punto se ajusta a la rejilla, y con un ajuste de 10 s el salto se nota:
// por eso hay pasos más finos, las líneas de la rejilla se ven y se marca
// dónde se hizo clic cuando el punto no cae ahí.
const rejilla = await ev(() => {
  const sel = document.getElementById('snapSelect');
  const opciones = [...sel.options].map((o) => o.value);
  return { opciones };
});
check('el ajuste ofrece pasos finos de 1 s y 2 s',
  rejilla.opciones.includes('1') && rejilla.opciones.includes('2'),
  JSON.stringify(rejilla.opciones));

const marcas = await ev(() => {
  const c = window.__spinning.chart;
  const sel = document.getElementById('snapSelect');
  sel.value = '2';
  sel.dispatchEvent(new Event('change', { bubbles: true }));
  c.view = { start: 0, end: 60 };
  c.requestDraw();
  return { n: c.beatMarkers().length, snap: c.snap };
});
check('con zoom, se ven las líneas de la rejilla',
  marcas.snap === 2 && marcas.n > 5, JSON.stringify(marcas));

const desvio = await ev(() => {
  const c = window.__spinning.chart;
  c.setPoints([]);
  c._handleClick({ x: c.timeToX(13.4), y: c.intensityToY(50) }, 13.4, {});
  const p = c.getPoints()[0];
  return { t: p?.t, i: p?.i, aviso: document.getElementById('statusMsg').textContent };
});
check('un clic fuera de la rejilla ajusta el punto y lo avisa',
  desvio.t === 14 && /ajustado/i.test(desvio.aviso || ''), JSON.stringify(desvio));

const exacto = await ev(() => {
  const c = window.__spinning.chart;
  // En Montaña: la intensidad también es exacta. En Bloques no puede serlo:
  // el punto es un nivel de zona, y por eso se marca el desvío.
  c.setShape('line');
  c.setPoints([]);
  // Con Mayús, el punto cae justo donde se hizo clic.
  c._handleClick({ x: c.timeToX(13.4), y: c.intensityToY(50) }, 13.4, { shiftKey: true });
  const p = c.getPoints()[0];
  return { t: p?.t, i: p?.i };
});
check('con Mayús el punto cae justo donde se hizo clic',
  Math.abs(exacto.t - 13.4) < 0.01 && exacto.i === 50, JSON.stringify(exacto));

const enBloques = await ev(() => {
  const c = window.__spinning.chart;
  c.setShape('blocks');
  c.setPoints([]);
  c._handleClick({ x: c.timeToX(13.4), y: c.intensityToY(50) }, 13.4, { shiftKey: true });
  const p = c.getPoints()[0];
  return { t: p?.t, i: p?.i };
});
check('en Bloques, con Mayús el tiempo es exacto pero la intensidad es un nivel',
  Math.abs(enBloques.t - 13.4) < 0.01 && enBloques.i === 40, JSON.stringify(enBloques));

// el resumen y el guardado tienen que seguir el modo, no la rampa
const blockStats = await ev(() => {
  const s = window.__spinning;
  const pts = [{ t: 0, i: 0 }, { t: 100, i: 100 }];
  return {
    bloques: s.classStats(pts, 200, { weightKg: 70, step: true }),
    rampa: s.classStats(pts, 200, { weightKg: 70 }),
  };
});
const zonas = (x) => Object.fromEntries(x.zones.map((z) => [z.label, Math.round(z.seconds)]));
check('el reparto por zonas sigue al perfil que se ve',
  zonas(blockStats.bloques).Calor === 100 && zonas(blockStats.bloques)['Máximo'] === 100,
  JSON.stringify({ bloques: zonas(blockStats.bloques), rampa: zonas(blockStats.rampa) }));

await sleep(800);
const savedShape = await ev(() => JSON.parse(localStorage.getItem('spinning.designer.v1')) || {});
check('el modo de perfil se guarda', savedShape.shape === 'blocks', savedShape.shape);
const jsonShape = await ev(() => {
  const s = window.__spinning;
  const json = JSON.stringify(s.buildProject({ name: 'b', duration: 200, points: [], shape: 'blocks' }));
  return { json, back: s.parseProject(json).shape };
});
check('el JSON lleva el modo y lo conserva al importar',
  jsonShape.json.includes('"shape":"blocks"') && jsonShape.back === 'blocks', JSON.stringify(jsonShape.back));

// y se vuelve a la montaña sin perder nada
await page.evaluate((sel)=>document.querySelector(sel).click(), '#shapeLine');
await sleep(150);
// se restaura el perfil de ejemplo de 45 min para el resto de la sesión
await ev(() => {
  const c = window.__spinning.chart;
  c.setDuration(2700);
  c.setSelected(-1);
});
const backToLine = await ev(() => ({
  shape: window.__spinning.state.shape,
  en50: window.__spinning.chart.valueAt(0),
  pts: window.__spinning.chart.getPoints().length,
}));
check('volver a la montaña recupera la lectura continua',
  backToLine.shape === 'line' && backToLine.pts === 1, JSON.stringify(backToLine));

/* ---------- el deshacer sobrevive a cerrar y abrir ---------- */
// Se cierra un cambio "de verdad" para que el punto de referencia del deshacer
// coincida con lo que se guarda, y se deja terminar el temporizador.
await ev(() => {
  const s = window.__spinning;
  s.commitHistory();
  s.saveProject(s.projectData());
});
await sleep(900);
const undoAntes = await ev(() => window.__spinning.state.undo.length);
await page.reload({ waitUntil: 'load' });
await page.waitForFunction(() => !!window.__spinning, { timeout: 10000 });
await sleep(300);
const undoDespues = await ev(() => ({
  n: window.__spinning.state.undo.length,
  boton: !document.getElementById('btnUndo').disabled,
}));
check('el historial se conserva al recargar',
  undoAntes > 0 && undoDespues.n === undoAntes && undoDespues.boton,
  undoAntes + ' → ' + JSON.stringify(undoDespues));
}
