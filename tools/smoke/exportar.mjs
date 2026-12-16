// tools/smoke/exportar.mjs — las exportaciones: PNG, JSON, clase y vídeo.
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

/* ---------- render PNG (pulsando el botón) ---------- */
await ev(() => {
  const s = window.__spinning;
  s.state.name = 'Sesión Smoke 45';
  s.chart.setPoints(Array.from({ length: 25 }, (_, k) => ({ t: k * 30 + 5, i: 25 + 70 * Math.abs(Math.sin(k / 3)) })));
});
await sleep(250);
// Se pulsa el botón de verdad: lo que se comprueba es el camino que el
// cliente recorre, con el botón y su manejador, no la función suelta.
await page.evaluate((sel)=>document.querySelector(sel).click(), '#btnPng');
let file = null;
for (let i = 0; i < 40 && !file; i++) {
  await sleep(250);
  const files = (await readdir(dl)).filter((f) => f.endsWith('.png'));
  if (files.length) file = join(dl, files[0]);
}
check('se descarga el PNG', !!file, file ? basename(file) : 'sin archivo');
if (file) {
  const buf = await readFile(file);
  const isPng = buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const w = buf.readUInt32BE(16);
  const h = buf.readUInt32BE(20);
  check('PNG válido 1920x1080', isPng && w === 1920 && h === 1080, `${w}x${h}, ${(buf.length / 1024).toFixed(0)} kB`);
  check('el nombre deriva del título', /^sesion-smoke-45\.png$/.test(basename(file)), basename(file));
}

/* ---------- exportar el proyecto en JSON (también por el botón) ---------- */
await page.evaluate((sel)=>document.querySelector(sel).click(), '#btnJson');
let jsonFile = null;
for (let i = 0; i < 40 && !jsonFile; i++) {
  await sleep(250);
  const files = (await readdir(dl)).filter((f) => f.endsWith('.json'));
  if (files.length) jsonFile = join(dl, files[0]);
}
check('se descarga el proyecto en JSON', !!jsonFile, jsonFile ? basename(jsonFile) : 'sin archivo');
if (jsonFile) {
  const datos = JSON.parse(await readFile(jsonFile, 'utf8'));
  check('el JSON lleva la clase: puntos, nombre y rejilla',
    datos.app === 'cadence' && datos.name === 'Sesión Smoke 45' && datos.points.length === 25,
    `${datos.points?.length} puntos, "${datos.name}"`);
}

/* ---------- Guardar clase: el botón de verdad, no la función por dentro ---------- */
// Importante pulsar el botón y no llamar a buildCadence: el manejador del botón es
// código que solo se ejecuta al pulsar, y ahí es donde se esconden los errores. Ya
// ha pasado: declaraba `const audio = audio.file`, que es un ReferenceError (la
// constante se está inicializando) y el botón no guardaba nada.
await sleep(300);
await page.evaluate((sel)=>document.querySelector(sel).click(), '#btnCadence');
let clase = null;
for (let i = 0; i < 60 && !clase; i++) {
  await sleep(250);
  const candidatos = (await readdir(dl)).filter((f) => f.endsWith('.cadence'));
  if (candidatos.length) clase = join(dl, candidatos[0]);
}
// Guardar la clase deja además una copia en la biblioteca (el ZIP se escribe otra vez
// en el almacenamiento privado de la app), así que el mensaje final llega después de
// que el archivo ya esté en la carpeta de descargas. Sin esperar a ese mensaje, lo que
// se lee es el de "Empaquetando…".
let avisoGuardado = '';
for (let i = 0; i < 80; i++) {
  avisoGuardado = await ev(() => document.getElementById('statusMsg').textContent);
  if (/Clase guardada|No se pudo/.test(avisoGuardado)) break;
  await sleep(250);
}
check('pulsar "Guardar clase" descarga una clase .cadence', !!clase,
  clase ? basename(clase) : 'sin archivo');
if (clase) {
  const buf = await readFile(clase);
  const esZip = buf.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
  const dentro = buf.toString('latin1');
  check('el .cadence es un ZIP con el proyecto y el MP3 dentro',
    esZip && dentro.includes('proyecto.json') && dentro.includes('audio.mp3'),
    `${(buf.length / (1 << 20)).toFixed(2)} MB`);
  check('el .cadence lleva el audio (el MP3 pesa más que el proyecto solo)',
    buf.length > 100000,
    `${(buf.length / 1024).toFixed(0)} kB`);
  const aviso = avisoGuardado;
  check('el botón avisa de que se ha guardado', /Clase guardada/.test(aviso), aviso);
  // Se deja en una ruta fija: este fichero es el que se pasa al móvil para probar
  // el viaje completo (exportar en el ordenador, abrir en el teléfono).
  const destino = join(fxDir, 'clase-exportada.cadence');
  await writeFile(destino, buf);
  console.log(`     (clase exportada en ${destino}, para abrir en el móvil)`);
}

/* ---------- "Mis clases": guardar, listar en miniatura y abrir sonando ---------- */
// El caso que se comprueba: guardar una clase con el botón, encontrarla después en
// "Mis clases" sin volver a exportarla, y que al tocarla se abra a pantalla completa
// con el audio. Antes esto no se probaba, y por eso se podía quedar roto sin que
// nadie se enterase.
const bibAbierta = await ev(async () => {
  const s = window.__spinning;
  // El botón real de la portada, no la función: es lo que toca el usuario.
  s.closeInstr();
  document.getElementById('introBib').click();
  await new Promise((r) => setTimeout(r, 1200));
  const pantalla = document.getElementById('bibScreen');
  const lista = document.getElementById('bibLista');
  return {
    visible: !pantalla.hidden,
    // La pantalla tiene que tapar todo: si la portada se queda detrás, al pintar se
    // ve el cambio a medias.
    zIndex: getComputedStyle(pantalla).zIndex,
    tarjeta: lista.querySelector('.bib-card')?.getBoundingClientRect().height || 0,
    tarjetas: lista.querySelectorAll('.bib-card').length,
    cuenta: document.getElementById('bibCuenta').textContent,
    nombre: lista.querySelector('.bib-nom')?.textContent || '',
    cancion: lista.querySelector('.bib-can')?.textContent || '',
    duracion: lista.querySelector('.bib-dur')?.textContent || '',
    vacio: document.getElementById('bibVacio').hidden,
    escanear: document.getElementById('bibEscanear').hidden,
    // El botón de escanear solo puede existir donde el sistema deja leer carpetas.
    puedeEscanear: typeof window.showDirectoryPicker === 'function',
    // En el navegador de prueba, showDirectoryPicker existe pero falla al usarlo.
    // La app lo comprueba de verdad una vez y lo recuerda.
    puedeEscanearReal: await (async () => {
      try {
        await window.showDirectoryPicker({ mode: 'read' });
        return true;
      } catch {
        return false;
      }
    })(),
  };
});
check('"Mis clases" se abre desde la portada como pantalla completa',
  bibAbierta.visible === true && Number(bibAbierta.zIndex) >= 200,
  `visible=${bibAbierta.visible} · z-index=${bibAbierta.zIndex}`);
// Detrás de la lista no puede quedar la portada: se vería un borde de la portada
// en cuanto se abrase el diálogo de otra cosa.
check('la lista tapa la portada mientras está abierta',
  await ev(() => {
    const r = document.getElementById('bibScreen').getBoundingClientRect();
    return r.width >= window.innerWidth - 1 && r.height >= window.innerHeight - 1;
  }), 'la pantalla ocupa toda la ventana');
check('la clase recién guardada aparece en la lista', bibAbierta.tarjetas >= 1,
  `${bibAbierta.tarjetas} tarjeta(s)`);
check('el contador de clases está en mayúsculas', /^\d+ CLASES?$/.test(bibAbierta.cuenta),
  bibAbierta.cuenta);
// El nombre que sale tiene que ser el de la clase, no el del archivo. El archivo se
// llama "sesion-smoke-45.cadence" y la clase "Sesión smoke 45": si el índice no se
// escribiera, saldría el nombre del archivo en minúsculas y sin acentos.
check('la tarjeta muestra el nombre de la clase, no el del archivo',
  /[A-ZÁÉÍÓÚÑ]/.test(bibAbierta.nombre),
  `«${bibAbierta.nombre}»`);
check('la tarjeta tiene altura de verdad, no una línea de texto',
  bibAbierta.tarjeta > 120, `${Math.round(bibAbierta.tarjeta)} px de alto`);
check('con clases guardadas no sale el aviso de "ninguna todavía"', bibAbierta.vacio === true,
  `oculto=${bibAbierta.vacio}`);

// La miniatura tiene que tener algo dibujado: un canvas en blanco delata que la
// clase se leyó pero no se pintó.
const miniatura = await ev(() => {
  const cv = document.querySelector('#bibLista .bib-mini');
  if (!cv) return null;
  const ctx = cv.getContext('2d');
  const d = ctx.getImageData(0, 0, cv.width, cv.height).data;
  let distintos = 0;
  const primero = [d[0], d[1], d[2]];
  for (let i = 0; i < d.length; i += 4) {
    if (d[i] !== primero[0] || d[i + 1] !== primero[1] || d[i + 2] !== primero[2]) distintos++;
  }
  return { ancho: cv.width, alto: cv.height, distintos };
});
check('la miniatura dibuja la montaña y no se queda en blanco',
  !!miniatura && miniatura.distintos > 200,
  miniatura ? `${miniatura.ancho}×${miniatura.alto}, ${miniatura.distintos} px distintos` : 'sin miniatura');

// El botón de escanear solo puede existir en el ordenador; en el navegador abierto
// sin File System Access tampoco. Lo que importa es que no se ofrezca donde no puede.
check('el escaneo de carpetas no se ofrece donde no funciona',
  bibAbierta.escanear === !bibAbierta.puedeEscanearReal,
  `botón oculto=${bibAbierta.escanear}, showDirectoryPicker=${bibAbierta.puedeEscanearReal}`);

// El caso del móvil: la lista tiene que dejar crecer cada tarjeta en vez de encogerlas
// para que quepan en la pantalla. Si se encogen, el nombre se aplasta hasta
// desaparecer y el usuario ve montañas sin saber qué clase es.
const bibMovil = await (async () => {
  const anchoAntes = await page.evaluate(() => window.innerWidth);
  await page.setViewport({ width: 360, height: 640, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await sleep(500);
  // Ojo: cambiar la emulación a móvil recarga la página (así funciona Chrome), y al
  // recargar se vuelve a la portada. Por eso hay que abrir "Mis clases" otra vez;
  // no es que la pantalla se cierre sola.
  const recargada = await ev(() => document.getElementById('bibScreen').hidden);
  if (recargada) {
    await ev(() => {
      window.__spinning.closeIntro();
      document.getElementById('introOverlay').hidden = false;
      document.getElementById('introBib').click();
    });
    await sleep(900);
  }
  const r = await ev(() => {
    const card = document.querySelector('#bibLista .bib-card');
    const nom = card?.querySelector('.bib-nom');
    const pie = card?.querySelector('.bib-pie2');
    const lista = document.getElementById('bibLista');
    return {
      ancho: Math.round(card?.getBoundingClientRect().width || 0),
      altoCard: Math.round(card?.getBoundingClientRect().height || 0),
      altoNom: Math.round(nom?.getBoundingClientRect().height || 0),
      altoPie: Math.round(pie?.getBoundingClientRect().height || 0),
      textoNombre: nom?.textContent || '',
      columnas: getComputedStyle(lista).gridTemplateColumns.split(' ').length,
      boton: Math.round(document.getElementById('bibBack').getBoundingClientRect().width),
    };
  });
  // Volver al tamaño de escritorio también recarga, por el mismo motivo: se deja la
  // biblioteca abierta para que las pruebas siguientes puedan usarla.
  await page.setViewport({ width: anchoAntes, height: 900, deviceScaleFactor: 1 });
  await sleep(600);
  if (await ev(() => document.getElementById('bibScreen').hidden)) {
    await ev(() => {
      window.__spinning.closeIntro();
      document.getElementById('introOverlay').hidden = false;
      document.getElementById('introBib').click();
    });
    await sleep(900);
  }
  return r;
})();
check('en móvil las tarjetas van a una columna y ocupan el ancho', bibMovil.columnas === 1 && bibMovil.ancho > 300,
  `${bibMovil.columnas} columna(s), ${bibMovil.ancho} px de ancho`);
check('el nombre de la clase se ve entero, sin aplastarse',
  bibMovil.altoNom >= 14 && bibMovil.textoNombre.length > 0,
  `nombre de ${bibMovil.altoNom} px: «${bibMovil.textoNombre}»`);
check('la fecha y la duración se ven, no quedan aplastadas',
  bibMovil.altoPie >= 10, `pie de ${bibMovil.altoPie} px`);
check('el botón de volver es grande para el dedo', bibMovil.boton >= 40, `${bibMovil.boton} px`);

// Ahora lo importante: tocar la tarjeta tiene que abrir la clase a pantalla completa
// con el audio cargado, sin exportar nada.
const bibAbre = await ev(async () => {
  const s = window.__spinning;
  document.querySelector('#bibLista .bib-card').click();
  await new Promise((r) => setTimeout(r, 4000));
  return {
    pantallaBib: !document.getElementById('bibScreen').hidden,
    pantalla: !document.getElementById('instr').hidden,
    puntos: s.chart.getPoints().length,
    audio: s.audio.el ? Math.round(s.audio.duration) : 0,
    reproduciendo: document.body.classList.contains('reproduciendo'),
  };
});
check('tocar una clase la abre a pantalla completa y sale de la biblioteca',
  bibAbre.pantallaBib === false && bibAbre.pantalla === true,
  `biblioteca=${bibAbre.pantallaBib} · pantalla completa=${bibAbre.pantalla}`);
check('la clase abierta conserva sus puntos', bibAbre.puntos > 0, `${bibAbre.puntos} puntos`);
check('la clase abierta trae su audio, sin volver a exportarlo', bibAbre.audio > 0,
  bibAbre.audio ? `${bibAbre.audio} s de audio` : 'sin audio');

// Volver: desde la portada se vuelve a la portada, y desde la barra se vuelve a la
// gráfica. Si "Mis clases" se abriera desde la portada y al salir se quedara en la
// gráfica, el usuario se perdería la portada sin poder recuperarla.
const bibVolver = await ev(async () => {
  document.getElementById('introBib').click();
  await new Promise((r) => setTimeout(r, 500));
  const desdePortada = {
    bib: !document.getElementById('bibScreen').hidden,
    intro: !document.getElementById('introOverlay').hidden,
  };
  document.getElementById('bibBack').click();
  await new Promise((r) => setTimeout(r, 200));
  desdePortada.trasVolver = {
    bib: !document.getElementById('bibScreen').hidden,
    intro: !document.getElementById('introOverlay').hidden,
  };
  return desdePortada;
});
check('"Mis clases" se abre desde la portada tapándola del todo',
  bibVolver.bib === true && bibVolver.intro === false,
  `biblioteca=${bibVolver.bib} · portada=${bibVolver.intro}`);
check('al volver desde la portada se vuelve a la portada',
  bibVolver.trasVolver.bib === false && bibVolver.trasVolver.intro === true,
  `biblioteca=${bibVolver.trasVolver.bib} · portada=${bibVolver.trasVolver.intro}`);

// Y desde la barra: al salir, a la gráfica, sin tocar la portada.
const bibDesdeBarra = await ev(async () => {
  document.getElementById('btnClasses').click();
  await new Promise((r) => setTimeout(r, 400));
  const abierto = !document.getElementById('bibScreen').hidden;
  document.getElementById('bibBack').click();
  await new Promise((r) => setTimeout(r, 200));
  return { abierto, bib: !document.getElementById('bibScreen').hidden };
});
check('"Mis clases" también se abre desde el botón de la barra',
  bibDesdeBarra.abierto === true && bibDesdeBarra.bib === false,
  `abierto=${bibDesdeBarra.abierto} · cerrado al volver=${!bibDesdeBarra.bib}`);

check('entra en modo reproducción', bibAbre.reproduciendo === true, `clase body=${bibAbre.reproduciendo}`);
// La clase se abrió desde "Mis clases": al salir de la pantalla completa se vuelve
// a la lista (no al editor), y con su flecha, a donde se estaba.
const vueltaBib = await ev(async () => {
  const s = window.__spinning;
  s.closeInstr();
  await new Promise((r) => setTimeout(r, 200));
  const enLista = !document.getElementById('bibScreen').hidden;
  const sonando = s.audio.isPlaying;
  document.getElementById('bibBack').click();
  // La clase se abrió sonando, y las pruebas siguientes (el vídeo) necesitan el
  // audio parado: se deja como estaba.
  await s.audio.pause();
  if (!document.getElementById('introOverlay').hidden) s.closeIntro();
  return { enLista, sonando };
});
check('al salir de la pantalla completa se vuelve a Mis clases, con el audio parado',
  vueltaBib.enLista && !vueltaBib.sonando, JSON.stringify(vueltaBib));

/* ---------- exportar vídeo ---------- */
await ev(() => {
  const s = window.__spinning;
  s.chart.setPoints(Array.from({ length: 11 }, (_, k) => ({ t: k * 18, i: 20 + 75 * Math.abs(Math.sin(k / 2.2)) })));
});
await sleep(250);
const recType = await ev(() => window.__spinning.videoExport.pickRecorderType());
check('hubo códec de vídeo disponible', !!recType, recType?.type || 'ninguno');
await page.evaluate((sel)=>document.querySelector(sel).click(), '#btnVideo');
await sleep(200);
check('se abre el diálogo de exportación', await ev(() => document.getElementById('videoDialog').open));

// Con MP3 cargado el diálogo no debe avisar de nada: el render rápido puede
// incrustarlo tal cual.
const vFormat = await ev(() => document.getElementById('vFormat').textContent);
check('con MP3 cargado no aparece el aviso de formato incompatible', !/no es un MP3/i.test(vFormat), vFormat.slice(0, 60));
check('el render rápido queda disponible', await ev(() => document.getElementById('vMethod').options[0].value === 'fast'));

// Para probar la grabación en vivo hay que pedirla explícitamente.
await ev(() => {
  document.getElementById('vMethod').value = 'live';
});
await page.evaluate((sel)=>document.querySelector(sel).click(), '#vStartBtn');
// La app comprueba que el códec arranca de verdad y, si no, prueba con otro
// formato: eso tarda unos cientos de ms más que antes.
await sleep(1200);
const recOn = await ev(() => window.__spinning.videoExport.state());
check('la grabación arranca', recOn && recOn.recState === 'recording', JSON.stringify(recOn || null));
check('la grabación usa un formato con el grabador vivo',
  recOn && /^video\//.test(recOn.mime), recOn?.mime || '—');
await sleep(3000);
const mid = await ev(() => {
  const s = window.__spinning.videoExport.state();
  const vc = document.querySelector('canvas[style*="left: -9999px"]');
  const p = document.getElementById('vPreview');
  const pd = p?.getContext('2d')?.getImageData(500, 0, 140, 90).data;
  let lit = 0;
  if (pd) for (let i = 0; i < pd.length; i += 12) if (Math.max(pd[i], pd[i + 1], pd[i + 2]) > 90) lit++;
  return {
    s,
    vcW: vc ? vc.width : 0,
    vcH: vc ? vc.height : 0,
    bar: document.getElementById('vBar').style.width,
    previewLit: lit,
  };
});
check('el reloj de grabación avanza', mid.s && mid.s.vt > 0, `${mid.s?.vt?.toFixed(2)}s`);
check('el grabador ya produjo datos', mid.s.chunks > 0, `${mid.s.chunks} chunks`);
check('la miniatura en vivo se dibuja', mid.previewLit > 5, `${mid.previewLit} px claros`);
check(`el canvas de grabación es ${mid.s.width}x${mid.s.height}`, mid.vcW === mid.s.width && mid.vcH === mid.s.height, `${mid.vcW}x${mid.vcH}`);
check('la barra de progreso avanza', parseFloat(mid.bar) > 0, mid.bar);
await page.evaluate((sel)=>document.querySelector(sel).click(), '#vStopBtn');
await sleep(400);
check('cancelar detiene la grabación', (await ev(() => window.__spinning.videoExport.state())) == null);
check('el diálogo de progreso se cierra', await ev(() => !document.getElementById('videoProgress').open));
check('la audio queda pausado tras grabar', !(await ev(() => window.__spinning.audio.isPlaying)));
}
