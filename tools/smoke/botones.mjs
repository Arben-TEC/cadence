// tools/smoke/botones.mjs — todos los botones de la interfaz, uno por uno.
//
// Una sección del smoke. Cada una monta su propia página (ver compartido.mjs)
// y hace sus comprobaciones, de modo que se pueden lanzar sueltas y en
// paralelo: lo que has tocado se prueba en un minuto, no en cuatro.
//
// Aquí se pulsa cada botón y se comprueba que hace lo que dice: la idea es
// que ningún botón de la app se quede sin probar.

export async function corre(ctx) {
  const {
    page, ev, pts, check, sleep, readFile, readdir, dl, join, basename, errors,
  } = ctx;

  /* ---------- espía del selector de ficheros ---------- */
  // Los botones que abren un fichero ("Cargar MP3", "Abrir clase", "Elegir
  // MP3") disparan un <input type="file">. En el navegador de verdad se abre un
  // diálogo del sistema, así que en vez de pulsarlos se mira que el input
  // recibe el click: si el botón no está cableado, no salta. (El diálogo del
  // sistema está interceptado en compartido.mjs para que no bloquee la página.)
  await ev(() => {
    window.__ficheroPedido = 0;
    // Hay dos inputs ocultos: el del MP3 y el de la clase (que acepta .cadence
    // y .json). Los botones usan uno u otro según lo que hagan.
    for (const id of ['fileInput', 'jsonInput']) {
      document.getElementById(id).addEventListener('click', () => {
        window.__ficheroPedido++;
      });
    }
  });

  /* ---------- transporte ---------- */
  // El transporte va con el audio: sin música cargada no hay reloj que mover.
  await ev(() => window.__spinning.audio.seek(100));
  await sleep(300);
  await page.evaluate((sel)=>document.querySelector(sel).click(), '#btnBack');
  await sleep(400);
  const atras = await ev(() => window.__spinning.chart.playhead);
  check('el botón de atrás salta 10 s atrás', Math.abs(atras - 90) < 2, `${atras.toFixed(1)} s`);
  await page.evaluate((sel)=>document.querySelector(sel).click(), '#btnFwd');
  await sleep(400);
  const adelante = await ev(() => window.__spinning.chart.playhead);
  check('el botón de adelante salta 10 s adelante', Math.abs(adelante - 100) < 2, `${adelante.toFixed(1)} s`);

  /* ---------- borrar el punto seleccionado ---------- */
  const antesDeBorrar = (await pts()).length;
  await ev(() => window.__spinning.chart.setSelected(0));
  await page.evaluate((sel)=>document.querySelector(sel).click(), '#btnDelete');
  await sleep(150);
  check('el botón de borrar quita el punto seleccionado',
    (await pts()).length === antesDeBorrar - 1, `${antesDeBorrar} → ${(await pts()).length}`);

  /* ---------- zoom ---------- */
  await page.evaluate((sel)=>document.querySelector(sel).click(), '#btnFit');
  await sleep(150);
  const spanCompleto = await ev(() => window.__spinning.chart.span);
  await page.evaluate((sel)=>document.querySelector(sel).click(), '#btnZoomIn');
  await sleep(150);
  const spanAcercado = await ev(() => window.__spinning.chart.span);
  check('el botón de acercar hace zoom', spanAcercado < spanCompleto,
    `${spanCompleto.toFixed(0)} → ${spanAcercado.toFixed(0)} s`);
  await page.evaluate((sel)=>document.querySelector(sel).click(), '#btnZoomOut');
  await sleep(150);
  check('el botón de alejar deshace el zoom',
    Math.abs((await ev(() => window.__spinning.chart.span)) - spanCompleto) < 1,
    `${(await ev(() => window.__spinning.chart.span)).toFixed(0)} s`);
  await page.evaluate((sel)=>document.querySelector(sel).click(), '#btnFit');
  await sleep(150);

  /* ---------- tipo de perfil y modo de interacción ---------- */
  await page.evaluate((sel)=>document.querySelector(sel).click(), '#shapeBlocks');
  await sleep(150);
  check('el botón de bloques cambia el perfil',
    (await ev(() => window.__spinning.state.shape)) === 'blocks');
  await page.evaluate((sel)=>document.querySelector(sel).click(), '#shapeLine');
  await sleep(150);
  check('el botón de montaña vuelve al perfil de rampa',
    (await ev(() => window.__spinning.state.shape)) === 'line');
  await page.evaluate((sel)=>document.querySelector(sel).click(), '#modeSeek');
  await sleep(120);
  check('el botón de navegar cambia el modo',
    (await ev(() => window.__spinning.state.mode)) === 'seek');
  await page.evaluate((sel)=>document.querySelector(sel).click(), '#modeEdit');
  await sleep(120);
  check('el botón de añadir vuelve al modo de edición',
    (await ev(() => window.__spinning.state.mode)) === 'edit');

  /* ---------- plantillas ---------- */
  await page.evaluate((sel)=>document.querySelector(sel).click(), '#tplBtn');
  await sleep(200);
  check('el botón de plantillas abre el diálogo',
    await ev(() => document.getElementById('tplDialog').open));
  await page.evaluate((sel)=>document.querySelector(sel).click(), '#tplCancel');
  await sleep(200);
  check('el botón de cancelar plantillas cierra el diálogo',
    await ev(() => !document.getElementById('tplDialog').open));

  // Aplicar una plantilla: pone puntos y cambia la duración.
  const antesDePlantilla = (await pts()).length;
  await page.evaluate((sel)=>document.querySelector(sel).click(), '#tplBtn');
  await sleep(200);
  await ev(() => {
    const dlg = document.getElementById('tplDialog');
    const sel = dlg.querySelector('select');
    if (sel && sel.options.length > 1) sel.selectedIndex = 1;
    sel?.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await sleep(200);
  await page.evaluate((sel)=>document.querySelector(sel).click(), '#tplApply');
  await sleep(400);
  check('el botón de aplicar plantilla pone los puntos del perfil',
    (await pts()).length > 0 && (await pts()).length !== antesDePlantilla,
    `${antesDePlantilla} → ${(await pts()).length} puntos`);

  /* ---------- los que abren un fichero ---------- */
  await page.evaluate((sel)=>document.querySelector(sel).click(), '#btnLoad');
  await sleep(150);
  check('el botón de cargar MP3 pide un fichero',
    (await ev(() => window.__ficheroPedido)) >= 1);

  await page.evaluate((sel)=>document.querySelector(sel).click(), '#btnImport');
  await sleep(150);
  check('el botón de abrir clase pide un fichero',
    (await ev(() => window.__ficheroPedido)) >= 2);

  /* ---------- la portada ---------- */
  await page.evaluate((sel)=>document.querySelector(sel).click(), '#btnHome');
  await sleep(300);
  check('el botón de inicio vuelve a la portada',
    await ev(() => !document.getElementById('introOverlay').hidden));
  await page.evaluate((sel)=>document.querySelector(sel).click(), '#introLoad');
  await sleep(150);
  check('el botón de cargar de la portada pide un fichero',
    (await ev(() => window.__ficheroPedido)) >= 3);
  await page.evaluate((sel)=>document.querySelector(sel).click(), '#introSeguir');
  await sleep(300);
  check('el botón de seguir con la gráfica vuelve al editor',
    await ev(() => document.getElementById('introOverlay').hidden));

  /* ---------- la biblioteca de clases ---------- */
  await page.evaluate((sel)=>document.querySelector(sel).click(), '#btnClasses');
  await sleep(300);
  check('el botón de Mis clases abre la biblioteca',
    await ev(() => !!document.querySelector('#bibScreen') && !document.querySelector('#bibScreen').hidden));

  // La lista tarda en leerse (el almacenamiento del navegador), así que se
  // espera a que esté pintada antes de tocar sus botones.
  await page
    .waitForFunction(
      () => document.getElementById('bibCuenta').textContent !== 'CARGANDO…',
      { timeout: 30000, polling: 200 }
    )
    .catch(() => {});

  // El buscador: integrado directamente en la cabecera de Mis clases.
  await page.evaluate((sel)=>document.querySelector(sel).click(), '#bibFiltro');
  await sleep(150);
  const filtroVisible = await ev(() => {
    const inp = document.getElementById('bibFiltro');
    if (!inp || inp.offsetParent === null) return { ok:false, reason:'hidden' };
    inp.focus();
    return { ok: document.activeElement === inp || inp.tabIndex >= 0, active: document.activeElement?.id || null };
  });
  check('el buscador de Mis clases está integrado y enfocable', !!(filtroVisible && filtroVisible.ok), JSON.stringify(filtroVisible));

  // El orden: va dando vueltas. El texto está en un span aparte del botón.
  // Se pulsa desde el propio botón (y no con el ratón) porque la pantalla se
  // repinta al abrirla y el clic puede caer en otro sitio.
  const ordenAntes = await ev(() => document.getElementById('bibOrdenTxt').textContent.trim());
  await ev(() => document.getElementById('bibOrden').click());
  await sleep(500);
  const ordenDespues = await ev(() => document.getElementById('bibOrdenTxt').textContent.trim());
  check('el botón de orden cambia el orden de la lista', ordenDespues !== ordenAntes,
    `"${ordenAntes}" → "${ordenDespues}"`);

  // Las clases en diseño: su propio diálogo.
  await page.evaluate((sel)=>document.querySelector(sel).click(), '#bibDiseno');
  await sleep(300);
  check('el botón de clases en diseño abre su diálogo',
    await ev(() => document.getElementById('libDialog').open));
  await page.evaluate((sel)=>document.querySelector(sel).click(), '#libClose');
  await sleep(250);
  check('el botón de cerrar cierra el diálogo de diseño',
    await ev(() => !document.getElementById('libDialog').open));

  // "+ Nueva clase" dentro de la biblioteca: sale de la biblioteca y deja una
  // clase nueva (sin puntos).
  await page.evaluate((sel)=>document.querySelector(sel).click(), '#bibNueva');
  await sleep(400);
  check('el botón de nueva clase sale de la biblioteca y deja una clase nueva',
    (await ev(() => document.getElementById('bibScreen').hidden)) &&
      (await pts()).length === 0 &&
      (await ev(() => window.__spinning.state.name)) === 'Clase nueva',
    `biblioteca oculta=${await ev(() => document.getElementById('bibScreen').hidden)} ` +
    `puntos=${(await pts()).length} nombre="${await ev(() => window.__spinning.state.name)}"`);

  // El botón de volver cierra la biblioteca (se abre otra vez para comprobarlo).
  await page.evaluate((sel)=>document.querySelector(sel).click(), '#btnClasses');
  await sleep(400);
  await page.evaluate((sel)=>document.querySelector(sel).click(), '#bibBack');
  await sleep(300);
  check('el botón de volver cierra la biblioteca',
    await ev(() => document.getElementById('bibScreen').hidden));

  /* ---------- la pantalla de reproducción ---------- */
  await page.evaluate((sel)=>document.querySelector(sel).click(), '#btnInstr');
  await sleep(400);
  check('el botón de pantalla completa abre la pantalla de clase',
    await ev(() => !document.getElementById('instr').hidden));
  // El botón de salir (la flecha de la esquina).
  await ev(() => document.getElementById('insExit').click());
  await sleep(300);
  check('el botón de salir cierra la pantalla de clase',
    await ev(() => document.getElementById('instr').hidden));

  /* ---------- el botón de herramientas (solo en la APK) ---------- */
  check('el botón de herramientas solo existe en la APK',
    await ev(() => document.getElementById('btnTools').offsetParent === null),
    'en el navegador no se muestra');

  /* ---------- el diálogo de nueva clase ---------- */
  await page.evaluate((sel)=>document.querySelector(sel).click(), '#btnHome');
  await sleep(300);
  await page.evaluate((sel)=>document.querySelector(sel).click(), '#introNew');
  await sleep(200);
  await page.evaluate((sel)=>document.querySelector(sel).click(), '#newMp3');
  await sleep(150);
  check('el botón de elegir MP3 pide un fichero',
    (await ev(() => window.__ficheroPedido)) >= 4);
  await page.evaluate((sel)=>document.querySelector(sel).click(), '#newCancel');
  await sleep(200);
  check('el botón de cancelar cierra el diálogo de nueva clase',
    await ev(() => !document.getElementById('newDialog').open));

  // Se sale de la portada creando la clase (si no, tapa la barra y los
  // botones de debajo no reciben el clic).
  await page.evaluate((sel)=>document.querySelector(sel).click(), '#introNew');
  await sleep(200);
  await ev(() => { document.getElementById('newName').value = 'Clase de botones'; });
  await page.evaluate((sel)=>document.querySelector(sel).click(), '#newCreate');
  await sleep(400);
  check('crear la clase cierra la portada',
    await ev(() => document.getElementById('introOverlay').hidden));

  /* ---------- el diálogo de vídeo ---------- */
  await page.evaluate((sel)=>document.querySelector(sel).click(), '#btnVideo');
  await sleep(400);
  check('el botón de exportar MP4 abre el diálogo',
    await ev(() => document.getElementById('videoDialog').open));
  await page.evaluate((sel)=>document.querySelector(sel).click(), '#vCancelBtn');
  await sleep(250);
  check('el botón de cancelar cierra el diálogo de vídeo',
    await ev(() => !document.getElementById('videoDialog').open));

  /* ---------- el resumen ---------- */
  await page.evaluate((sel)=>document.querySelector(sel).click(), '#btnSummary');
  await sleep(300);
  check('el botón de resumen abre el resumen de la clase',
    await ev(() => document.getElementById('sumDialog').open));
  await ev(() => document.getElementById('sumDialog').close());
  await sleep(150);

  /* ---------- sin errores de JavaScript en toda la sesión ---------- */
  check('sin errores de JS al pulsar todos los botones', errors.length === 0, errors.slice(0, 3).join(' | '));
}
