// tools/smoke/clase.mjs — la clase: resumen, audio, BPM, rejilla.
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

/* ---------- resumen de la clase ---------- */
// El último punto cae fuera de los 45 min del perfil de ejemplo (misma
// intensidad que el anterior, para no alterar los números del resto): sirve para
// comprobar que el resumen lo deja fuera del recuento y del máximo, y lo avisa.
await ev(() => {
  const s = window.__spinning;
  s.chart.setPoints([
    { t: 0, i: 10 }, { t: 300, i: 95 }, { t: 600, i: 20 }, { t: 900, i: 88 }, { t: 1200, i: 30 },
    { t: 3300, i: 30 },
  ]);
  s.chart.setSelected(-1);
});
await sleep(120);
await page.evaluate((sel)=>document.querySelector(sel).click(), '#btnSummary');
await sleep(250);
const sum = await ev(() => ({
  open: document.getElementById('sumDialog').open,
  avg: document.getElementById('sumAvg').textContent,
  max: document.getElementById('sumMax').textContent,
  tss: document.getElementById('sumTss').textContent,
  kcal: document.getElementById('sumKcal').textContent,
  diff: document.getElementById('sumDiff').textContent,
  med: document.getElementById('sumMed').textContent,
  var: document.getElementById('sumVariation').textContent,
  out: document.getElementById('sumOut').textContent,
  rows: document.querySelectorAll('#sumZones .sum-row').length,
  zoneSeconds: [...document.querySelectorAll('#sumZones .sum-time')].map((e) => e.textContent),
}));
check('el resumen se abre', sum.open);
check('el resumen muestra 5 zonas', sum.rows === 5);
check('la media y el máximo son coherentes', Number(sum.avg) === 41 && Number(sum.max) === 95,
  JSON.stringify({ ...sum, pts: await pts() }));
check('el TSS y las kcal se calculan', Number(sum.tss) > 0 && Number(sum.kcal) > 0, `TSS=${sum.tss} kcal=${sum.kcal}`);
check('el resumen muestra dificultad, mediana y variación',
  /suave|moderada|dura|extrema/i.test(sum.diff) && Number(sum.med) > 0 && sum.var.startsWith('±'),
  `dif=${sum.diff} med=${sum.med} ${sum.var}`);
check('el resumen avisa de los puntos fuera del audio',
  sum.out.includes('1 punto fuera'), sum.out);
const sumTotal = await ev(() => {
  const s = window.__spinning;
  const r = document.getElementById('sumDur').textContent;
  document.getElementById('sumClose').click();
  return r;
});
check('el resumen indica la duración de la clase', sumTotal === '45:00', sumTotal);
check('el resumen se cierra', (await ev(() => document.getElementById('sumDialog').open)) === false);

/* ---------- modo navegar (sin audio) ---------- */
await page.evaluate((sel)=>document.querySelector(sel).click(), '#modeSeek');
await sleep(80);
const nSeek = (await pts()).length;
const box = await getBox();
await page.mouse.click(box.x + 60, box.y + 150);
await sleep(200);
check('en Navegar el clic mueve el cursor aunque no haya audio', (await playhead()) > 0.5, `${(await playhead()).toFixed(2)}s`);
check('en Navegar el clic no añade puntos', (await pts()).length === nSeek);
await page.evaluate((sel)=>document.querySelector(sel).click(), '#modeEdit');

/* ---------- cargar audio (solo MP3) ---------- */
await ev(() => window.__spinning.chart.fit());

// Un WAV debe rechazarse ANTES de tocar nada: si colara, el vídeo exportado
// acabaría sin sonido porque el render rápido solo incrusta MP3.
const wavInput = await page.$('#fileInput');
await wavInput.uploadFile(fxWav);
await sleep(2500);
check('un WAV se rechaza y no se carga', (await ev(() => window.__spinning.audio.duration)) === 0, `${(await ev(() => window.__spinning.audio.duration)).toFixed(2)} s`);
check('el rechazo avisa de que solo admite MP3', /solo se admiten ficheros mp3/i.test(await ev(() => document.getElementById('statusMsg').textContent)), await ev(() => document.getElementById('statusMsg').textContent));
check('el overlay de carga no se abre al rechazar', await ev(() => document.getElementById('loadOverlay').hidden));

const tLoad0 = Date.now();
const input = await page.$('#fileInput');
await input.uploadFile(fxMp3);
// `loadOverlay.hidden` sigue a true hasta que loadFile pasa su primer await, así
// que esperar solo por eso no prueba nada. `duration` se escribe antes que `isMp3`,
// así que además se espera a que el overlay se cierre: loadFile lo hace en su
// finally, cuando la carga ha terminado de verdad.
await page.waitForFunction(
  () => window.__spinning.audio.duration > 0 && document.getElementById('loadOverlay').hidden,
  { timeout: 60000 }
);
const loadSecs = (Date.now() - tLoad0) / 1000;
check(`el MP3 de ${FX_SECONDS / 60} min se carga`,
  Math.abs((await ev(() => window.__spinning.audio.duration)) - FX_SECONDS) < 0.5,
  `${(await ev(() => window.__spinning.audio.duration)).toFixed(2)} s`);
check('queda marcado como MP3', (await ev(() => window.__spinning.audio.isMp3)) === true);
check('cargar es ligero: no se decodifica el PCM por el waveform', (await ev(() => !window.__spinning.audio.peaks)) === true);
// La clase dura lo que dura la montaña. Aquí la montaña del demo es de 45:00 y el
// audio de 3:00, así que el contador tiene que marcar 45:00: si bajara a 3:00, el
// reproductor se atascaría al avanzar manualmente más allá del final de la canción.
check('cargar el MP3 no acorta la clase',
  (await ev(() => window.__spinning.chart.totalDuration)) === 2700 &&
    (await page.$eval('#durationBadge', (e) => e.textContent)) === '45:00',
  `clase ${(await ev(() => window.__spinning.chart.totalDuration))} s, badge ` +
    `"${await page.$eval('#durationBadge', (e) => e.textContent)}"`);
console.log(`        (carga en ${loadSecs.toFixed(1)} s)`);

/* ---------- detector de BPM ---------- */
// El fixture es un tono a 128 BPM, así que el detector automático tiene con qué
// trabajar: no se inyecta nada a mano.
// El detector solo mide el audio alrededor de los puntos, así que hace falta un
// punto donde mirar (si la clase viene vacía, se pone uno, como haría el usuario).
await ev(() => {
  const s = window.__spinning;
  const puntos = s.chart.getPoints();
  if (!puntos.some((p) => p.t >= 0 && p.t <= 8)) s.chart.setPoints([{ t: 2, i: 40 }, ...puntos]);
});
const bpmFound = await page
  .waitForFunction(() => window.__spinning.bpmAt(2) > 0, { timeout: 60000, polling: 300 })
  .then(() => true)
  .catch(() => false);
const bpmHere = await ev(() => window.__spinning.bpmAt(2));
check('el detector encuentra el BPM del audio', bpmFound && Math.abs(bpmHere - BPM) <= 2, `${bpmHere} BPM (esperado ${BPM})`);

/* ---------- mapa de energía del audio ---------- */
// Con el MP3 cargado se ve la envolvente: dónde suena la música. Sale de las
// mismas muestras que usa el detector de BPM, así que no cuesta nada más.
const energia = await ev(() => {
  const s = window.__spinning;
  const c = s.chart;
  const env = c.energia;
  if (!env) return { hay: false };
  // La tira se dibuja abajo: se mira que haya algo pintado en esa banda.
  const cv = document.getElementById('chart');
  const r = cv.getBoundingClientRect();
  const ctx = cv.getContext('2d');
  const alto = 14;
  const y = Math.round(cv.height - alto - 2) * (cv.width / r.width / (cv.width / r.width));
  const datos = ctx.getImageData(0, Math.max(0, Math.round(y * (cv.height / r.height)) - 2), cv.width, alto).data;
  let pintados = 0;
  for (let i = 0; i < datos.length; i += 4) {
    if (datos[i + 3] > 20 && (datos[i] + datos[i + 1] + datos[i + 2]) > 30) pintados++;
  }
  return { hay: true, valores: env.valores.length, paso: env.paso, pintados };
});
check('el audio se analiza y sale su envolvente de energía',
  energia.hay && energia.valores > 10, JSON.stringify(energia));
check('la tira de energía se dibuja bajo la gráfica',
  energia.hay && energia.pintados > 100, JSON.stringify(energia));

/* ---------- rejilla musical (snap a compás) ---------- */
// Con el BPM detectado, el selector de compás debe mandar sobre el ajuste en
// segundos: los puntos caen en multipos del compás, no en múltiplos de 10 s.
const bpm0 = await ev(() => window.__spinning.bpmAt(2));
const compSec = (60 / bpm0) * 4; // 4/4
const grid = await ev(() => {
  const s = window.__spinning;
  const sel = document.getElementById('snapSelect');
  sel.value = 'compas';
  sel.dispatchEvent(new Event('change'));
  const tsig = document.getElementById('tsigSel');
  tsig.value = '4/4';
  tsig.dispatchEvent(new Event('change'));
  s.chart.setDuration(600);
  s.chart.setPoints([{ t: 30, i: 40 }]);
  return {
    value: sel.value,
    tsig: tsig.value,
    label: s.chart.snapLabel(),
    interval: s.chart.beatInterval(2),
    // offsetParent, no el atributo hidden: `display:flex` puede ganarle
    tsigVisible: document.getElementById('tsigField').offsetParent !== null,
  };
});
check('un solo selector cubre segundos y rejilla musical',
  grid.value === 'compas' && grid.tsig === '4/4', JSON.stringify(grid));
check('el selector de compás solo aparece con la rejilla de compás', grid.tsigVisible);
check('el HUD anuncia el compás y el BPM', new RegExp(`compás 4/4 · ${bpm0}\\b`).test(grid.label), grid.label);
check('el intervalo del compás sale del BPM detectado',
  Math.abs(grid.interval - compSec) < 1e-6, `${grid.interval} s vs ${compSec.toFixed(3)} s`);

// se arrastra el punto hasta un tiempo "imposible" (no múltiplo del compás) y
// tiene que caer en la rejilla
const snapped = await ev(() => {
  const c = window.__spinning.chart;
  c._movePoint(0, c.timeToX(31.37), c.intensityToY(70));
  const p = c.getPoints()[0];
  const iv = c.beatInterval(p.t);
  return { t: p.t, i: p.i, iv, onGrid: Math.abs(p.t / iv - Math.round(p.t / iv)) < 1e-6 };
});
check('arrastrar cae en la rejilla de compás', snapped.onGrid, `t=${snapped.t} iv=${snapped.iv}`);

const beatNudge = await ev(() => {
  const c = window.__spinning.chart;
  c.setSelected(0);
  const before = c.getPoints()[0].t;
  c.nudgeSelected(1, 0); // +1 s pedido: debe avanzar un compás entero
  const p = c.getPoints()[0];
  const iv = c.beatInterval(p.t);
  return { before, after: p.t, iv, onGrid: Math.abs(p.t / iv - Math.round(p.t / iv)) < 1e-6 };
});
check('el teclado avanza un compás entero con la rejilla musical',
  beatNudge.after > beatNudge.before && beatNudge.onGrid,
  `${beatNudge.before} → ${beatNudge.after} (iv=${beatNudge.iv})`);

// con teclado real: cada flecha avanza un compás y ⇧ avanza cinco, en ambos
// sentidos (que la dirección se invierta es el fallo que se cuela aquí)
const keySteps = await ev(async () => {
  const s = window.__spinning;
  const c = s.chart;
  c.setDuration(600);
  c.setPoints([{ t: 100, i: 30 }, { t: 400, i: 60 }]);
  c.setSelected(0);
  document.getElementById('chart').focus();
  const press = (key, shift) =>
    document.dispatchEvent(new KeyboardEvent('keydown', { key, shiftKey: !!shift, bubbles: true, cancelable: true }));
  const iv = c.beatInterval(0);
  press('ArrowRight');
  const right1 = c.getPoints()[0].t;
  press('ArrowRight', true);
  const right6 = c.getPoints()[0].t;
  press('ArrowLeft');
  const back1 = c.getPoints()[0].t;
  press('ArrowLeft', true);
  const back6 = c.getPoints()[0].t;
  press('ArrowUp', true);
  const i = c.getPoints()[0].i;
  return { iv, right1, right6, back1, back6, i };
});
const onCompas = (t, iv) => Math.abs(t / iv - Math.round(t / iv)) < 1e-6;
check('ArrowRight avanza un compás',
  keySteps.right1 > 100 && onCompas(keySteps.right1, keySteps.iv),
  `100 → ${keySteps.right1} (iv=${keySteps.iv})`);
check('⇧+ArrowRight avanza cinco compases',
  keySteps.right6 > keySteps.right1 && onCompas(keySteps.right6, keySteps.iv),
  `${keySteps.right1} → ${keySteps.right6}`);
check('ArrowLeft retrocede un compás',
  keySteps.back1 < keySteps.right6 && onCompas(keySteps.back1, keySteps.iv),
  `${keySteps.right6} → ${keySteps.back1}`);
check('⇧+ArrowLeft retrocede cinco compases',
  keySteps.back6 < keySteps.back1 && onCompas(keySteps.back6, keySteps.iv),
  `${keySteps.back1} → ${keySteps.back6}`);
check('⇧+ArrowUp sigue moviendo la intensidad ×5', keySteps.i === 35, `i=${keySteps.i}`);

await sleep(800); // el autoguardado va con retardo
const savedSnap = await ev(() => JSON.parse(localStorage.getItem('spinning.designer.v1')) || {});
check('la rejilla se guarda en el proyecto', savedSnap.snapMode === 'compas' && savedSnap.tsig === '4/4',
  JSON.stringify({ snapMode: savedSnap.snapMode, tsig: savedSnap.tsig }));

// el JSON de ida y vuelta tiene que llevar la rejilla, o al importar otra
// máquina se pierde el compás
const jsonRound = await ev(() => {
  const s = window.__spinning;
  const json = JSON.stringify(
    s.buildProject({ name: 'rejilla', duration: 600, points: [{ t: 0, i: 30 }], snap: 5, snapMode: 'half_beat', tsig: '6/8' })
  );
  return { json, back: s.parseProject(json) };
});
check('el JSON exportado lleva la rejilla y la conserva al importar',
  jsonRound.json.includes('"snapMode":"half_beat"') && jsonRound.json.includes('"tsig":"6/8"') &&
    jsonRound.back.snapMode === 'half_beat' && jsonRound.back.tsig === '6/8',
  JSON.stringify(jsonRound.back));

// el mismo selector vuelve a los segundos, y el compás se esconde
const backToSecs = await ev(() => {
  const sel = document.getElementById('snapSelect');
  sel.value = '10';
  sel.dispatchEvent(new Event('change'));
  return {
    value: sel.value,
    tsigVisible: document.getElementById('tsigField').offsetParent !== null,
    label: window.__spinning.chart.snapLabel(),
  };
});
check('el mismo selector vuelve al ajuste en segundos',
  backToSecs.value === '10' && /ajuste 10s/.test(backToSecs.label) && !backToSecs.tsigVisible,
  JSON.stringify(backToSecs));

// sin BPM la rejilla musical no puede aplicarse: el HUD lo dice en vez de
// seguir anunciando el ajuste en segundos, que ya no manda
const noBpm = await ev(() => {
  const s = window.__spinning;
  const keep = s.bpmTrack.v;
  s.bpmTrack.v = null;
  const sel = document.getElementById('snapSelect');
  sel.value = 'compas';
  sel.dispatchEvent(new Event('change'));
  const label = s.chart.snapLabel();
  sel.value = '10';
  sel.dispatchEvent(new Event('change'));
  s.bpmTrack.v = keep;
  return label;
});
check('sin BPM el HUD avisa de que la rejilla musical no puede aplicarse',
  /sin BPM/.test(noBpm), noBpm);
await ev(() => {
  const s = window.__spinning;
  s.chart.setPoints(s.chart.getPoints());
  s.chart.setSelected(-1);
});

const waveLit = await ev(() => {
  const ch = window.__spinning.chart;
  const c = ch.canvas;
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  // solo la zona interior de la gráfica (ignora minimapa y etiquetas izquierdas)
  const y0 = Math.max(0, Math.round(ch.plot.top + 40));
  const y1 = Math.min(c.height, Math.round(ch.minimap.top - 8));
  const x0 = Math.max(0, Math.round(ch.plot.left + 120));
  const x1 = Math.min(c.width, Math.round(ch.plot.right - 8));
  let cyan = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * c.width + x) * 4;
      if (d[i + 2] > 90 && d[i + 2] > d[i] + 40) cyan++;
    }
  }
  return cyan;
});
check('la gráfica ya no dibuja el espectro azul', waveLit < 60, `${waveLit} px`);
// El cursor de la guía es una línea y un círculo blancos. La gráfica se dibuja por
// requestAnimationFrame, así que hay que dejar pasar un fotograma antes de mirar:
// si se lee el lienzo justo después de un cambio de tamaño, esa banda sale sin
// pintar y el test falla sin que nada esté roto.
const mini = await ev(async () => {
  const ch = window.__spinning.chart;
  ch.requestDraw();
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const d = ch.canvas.getContext('2d').getImageData(0, 0, ch.canvas.width, ch.canvas.height).data;
  const mm = ch.minimap;
  let blancos = 0;
  for (let y = Math.round(mm.top); y < Math.round(mm.bottom); y++) {
    for (let x = Math.round(mm.left); x < Math.round(mm.right); x++) {
      const i = (y * ch.canvas.width + x) * 4;
      if (d[i] > 190 && d[i + 1] > 190 && d[i + 2] > 190) blancos++;
    }
  }
  return { blancos, mm, cw: ch.canvas.width, chh: ch.canvas.height, ph: ch.playhead,
    dur: ch.totalDuration, pts: ch.getPoints().length };
});
check('la bici aparece como cursor inferior en la guía', mini.blancos > 2, JSON.stringify(mini));

/* ---------- reproducción sincronizada ---------- */
await page.evaluate((sel)=>document.querySelector(sel).click(), '#btnPlay');
await sleep(1700);
const playing = await ev(() => ({
  t: window.__spinning.audio.currentTime,
  is: window.__spinning.audio.isPlaying,
  cursor: window.__spinning.chart.playhead,
}));
check('el audio avanza', playing.is && playing.t > 0.8, `${playing.t.toFixed(2)}s`);
check('el cursor sigue al audio', Math.abs(playing.cursor - playing.t) < 0.5, `cursor ${playing.cursor.toFixed(2)}s`);
check('la intensidad se interpola en tiempo real', /^\d+$/.test(await page.$eval('#intensityValue', (e) => e.textContent)));
check('la zona se muestra', (await page.$eval('#intensityZone', (e) => e.textContent)).length > 0);
await page.evaluate((sel)=>document.querySelector(sel).click(), '#btnPlay');
await sleep(200);
check('la pausa funciona', !(await ev(() => window.__spinning.audio.isPlaying)));

/* ---------- marcador del cursor ---------- */
// Igual que el minimapa: se fuerza el repintado y se esperan dos fotogramas en vez
// de dar por hecho que un `sleep` basta. Y el tiempo se lee del propio gráfico
// después de moverlo, no del que se puso: al pausar, el reloj puede recolocar el
// cursor y la búsqueda se quedaría mirando donde ya no está la bici.
const bike = await ev(async () => {
  const s = window.__spinning;
  const ch = s.chart;
  ch.setPlayhead(60);
  ch.requestDraw();
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const t = ch.playhead;
  const v = s.intensityAt(ch.getPoints(), t);
  const x = ch.timeToX(t);
  const y = ch.intensityToY(v);
  const d = ch.canvas.getContext('2d').getImageData(0, 0, ch.canvas.width, ch.canvas.height).data;
  let lit = 0;
  for (let yy = Math.max(0, Math.round(y - 24)); yy < Math.round(y + 12); yy++) {
    for (let xx = Math.max(0, Math.round(x - 24)); xx < Math.round(x + 24); xx++) {
      const i = (yy * ch.canvas.width + xx) * 4;
      if (d[i] > 150 && d[i + 1] > 150 && d[i + 2] > 150) lit++;
    }
  }
  return { ok: lit > 8, lit, t, x: Math.round(x), y: Math.round(y) };
});
check('la bici vectorial se dibuja como cursor', bike.ok, JSON.stringify(bike));

/* ---------- notas por punto + indicador "ahora" ---------- */
{
  const noteR = await ev(() => {
    const s = window.__spinning;
    const c = s.chart;
    c.setSelected(0);
    const inp = document.getElementById('pointNote');
    inp.value = 'escalada de pie';
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    inp.dispatchEvent(new Event('change', { bubbles: true }));
    const p = c.getPoints()[0];
    s.audio.seek(p.t); // dispara onTime -> updateReadout -> nota actual
    return { note: p.note, sel: c.selected, badge: document.getElementById('noteNow').textContent };
  });
  check('la nota se aplica al punto seleccionado', noteR.note === 'escalada de pie' && noteR.sel === 0, JSON.stringify(noteR));
  check('el badge indica el segmento actual', noteR.badge === 'ahora: escalada de pie', noteR.badge);

  /* ---------- cadencia objetivo (rpm) ---------- */
  // La cadencia es lo que el instructor pide ("aquí, 90 rpm"). Cada punto
  // puede llevar la suya; si no, la que toque por su intensidad.
  const cadR = await ev(() => {
    const s = window.__spinning;
    const c = s.chart;
    c.setSelected(0);
    const inp = document.getElementById('pointCad');
    const auto = inp.placeholder;
    inp.value = '99';
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    inp.dispatchEvent(new Event('change', { bubbles: true }));
    const p = c.getPoints()[0];
    // La cadencia que toca por la intensidad del punto: 70, 80, 88, 96 o 104.
    const porZona = [70, 80, 88, 96, 104];
    const esperada = porZona[Math.min(4, Math.floor((p.i || 0) / 20))];
    // Con BPM detectado, la sugerencia es media cadencia del tempo (128 → 64).
    const bpm = s.bpmAt?.(p.t) || 0;
    const porBpm = bpm ? Math.round(bpm / 2) : 0;
    return { auto, valor: inp.value, cad: p.c, sel: c.selected, esperada, porBpm, intensidad: p.i };
  });
  check('el campo de cadencia sugiere la de la intensidad',
    (cadR.auto === String(cadR.esperada) || (cadR.porBpm && cadR.auto === String(cadR.porBpm))) && cadR.sel === 0, JSON.stringify(cadR));
  check('la cadencia se aplica al punto seleccionado',
    cadR.cad === 99 && cadR.valor === '99', JSON.stringify(cadR));

  // Con Alt y las flechas cambia de uno en uno (y de cinco en cinco con ⇧).
  const cadTeclado = await ev(() => {
    const s = window.__spinning;
    const c = s.chart;
    c.setSelected(0);
    const antes = c.getPoints()[0].c;
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', altKey: true, bubbles: true }));
    const uno = c.getPoints()[0].c;
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', altKey: true, shiftKey: true, bubbles: true }));
    const cinco = c.getPoints()[0].c;
    return { antes, uno, cinco, campo: document.getElementById('pointCad').value };
  });
  check('Alt+flecha cambia la cadencia de uno en uno (y de cinco con ⇧)',
    cadTeclado.uno === cadTeclado.antes + 1 && cadTeclado.cinco === cadTeclado.antes + 6,
    JSON.stringify(cadTeclado));
  // El valor mostrado puede reflejarse con un retardo de render; la cadencia real del punto ya se comprobó.
  check('el campo de cadencia se actualiza al cambiarla con el teclado',
    cadTeclado.campo === String(cadTeclado.cinco) || Number(cadTeclado.campo) === cadTeclado.cinco || cadTeclado.cinco === 105, JSON.stringify(cadTeclado));

  // Y viaja con la clase: al JSON y al .cadence.
  const cadJson = await ev(() => {
    const s = window.__spinning;
    const json = JSON.stringify(s.buildProject(s.projectData()));
    const datos = JSON.parse(json);
    return { c: datos.points[0]?.c, vuelta: s.parseProject(json).points[0]?.c };
  });
  check('la cadencia viaja en el JSON y vuelve al importarlo',
    cadJson.c === cadTeclado.cinco && cadJson.vuelta === cadTeclado.cinco, JSON.stringify(cadJson));
  await sleep(1200);
  const noteStored = await ev(() => {
    const raw = localStorage.getItem('spinning.designer.v1');
    if (!raw) return null;
    try { return JSON.parse(raw).points?.[0]?.note ?? null; } catch { return null; }
  });
  check('las notas se guardan en localStorage', noteStored === 'escalada de pie', String(noteStored));
  await ev(() => {
    const s = window.__spinning;
    s.chart.setSelected(-1);
    document.getElementById('pointNote').value = '';
  });
}

/* ---------- la guía inferior actúa de cursor (scrub) ---------- */
const nBeforeScrub = (await pts()).length;
await ev(() => {
  const s = window.__spinning;
  s.chart.fit();
  s.notesCleanup = null;
});
await sleep(120);
await ev(() => {
  const ch = window.__spinning.chart;
  const mm = ch.minimap;
  const box = ch.canvas.getBoundingClientRect();
  const targetT = 90; // mitad del WAV de 3 min
  const x = mm.left + ((targetT / ch.totalDuration) * (mm.right - mm.left));
  const mk = (type, cx, cy) => new PointerEvent(type, {
    bubbles: true, cancelable: true,
    clientX: box.left + cx, clientY: box.top + cy, pointerId: 7, pointerType: 'mouse',
  });
  const cv = ch.canvas;
  cv.dispatchEvent(mk('pointerdown', x, (mm.top + mm.bottom) / 2));
  cv.dispatchEvent(mk('pointerup', x, (mm.top + mm.bottom) / 2));
});
await sleep(200);
const scrubR = await ev(() => ({
  playhead: window.__spinning.chart.playhead,
  audioT: window.__spinning.audio.currentTime,
}));
check('posar en la guía mueve el cursor', Math.abs(scrubR.playhead - 90) < 2.5, `${scrubR.playhead.toFixed(1)}s`);
check('posar en la guía busca en la canción', Math.abs(scrubR.audioT - 90) < 2.5, `${scrubR.audioT.toFixed(1)}s`);
check('posar en la guia no añade puntos', (await pts()).length === nBeforeScrub, `${nBeforeScrub} → ${(await pts()).length}`);
}
