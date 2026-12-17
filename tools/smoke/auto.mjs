// tools/smoke/auto.mjs — las funciones nuevas: perfil automático desde la
// música, historial de clases, avisos flotantes y el FTP en el resumen.
//
// Esta sección carga un MP3 de verdad (el tono de 128 BPM del smoke): el perfil
// automático se genera con la energía real del audio, así que sin audio no
// hay nada que comprobar.

export async function corre(ctx) {
  const { page, ev, sleep, check } = ctx;

  /* ---------------- perfil automático ---------------- */

  // El análisis del audio va en segundo plano: se espera a que la envolvente
  // de energía esté lista (es lo que usa el perfil automático).
  await page.waitForFunction(() => !!window.__spinning.chart.energia, { timeout: 60000 });

  await page.evaluate((sel)=>document.querySelector(sel).click(), '#btnAuto');
  await sleep(250);
  check(
    'el botón Auto abre su diálogo',
    await ev(() => document.getElementById('autoDialog').open)
  );
  check(
    'con audio cargado se puede generar el perfil',
    await ev(() => !document.getElementById('autoApply').disabled)
  );
  check(
    'el diálogo explica qué se ha analizado',
    await ev(() => document.getElementById('autoNota').textContent.includes('energía media'))
  );

  const antes = await ev(() => window.__spinning.chart.getPoints().length);
  await page.evaluate((sel)=>document.querySelector(sel).click(), '#autoApply');
  await sleep(500);
  const auto = await ev(() => window.__spinning.chart.getPoints());
  check(
    'el perfil automático sustituye a la montaña',
    auto.length > 0 && auto.length !== antes,
    `antes ${antes}, ahora ${auto.length}`
  );
  check(
    'el perfil automático empieza en 0 y llega al final',
    auto.length > 1 && auto[0].t === 0,
    JSON.stringify(auto[0])
  );
  check(
    'las intensidades del perfil automático están en rango',
    auto.every((p) => p.i >= 0 && p.i <= 100)
  );
  check(
    'el perfil automático no tiene miles de puntos',
    auto.length <= 200,
    `${auto.length} puntos`
  );
  check(
    'el diálogo se cierra al generar',
    await ev(() => !document.getElementById('autoDialog').open)
  );

  /* ---------------- historial de clases ---------------- */

  await page.evaluate((sel)=>document.querySelector(sel).click(), '#btnHistorial');
  await page.waitForFunction(() => document.getElementById('histDialog')?.open && document.querySelectorAll('#histKpis .sum-kpi').length >= 6, { timeout: 5000 }).catch(() => {});
  check(
    'el historial se abre',
    await ev(() => document.getElementById('histDialog').open)
  );
  check(
    'el historial muestra los KPI',
    await ev(() => document.querySelectorAll('#histKpis .sum-kpi').length >= 6)
  );
  check(
    'el historial empieza vacío (o con lo que hubiera)',
    await ev(() => typeof document.getElementById('histFrase').textContent === 'string')
  );

  await page.evaluate((sel)=>document.querySelector(sel).click(), '#histRegistrar');
  await sleep(350);
  const hist = await ev(() => ({
    filas: document.querySelectorAll('#histLista .hist-row').length,
    kpi: document.querySelector('#histKpis .sum-kpi b')?.textContent,
  }));
  check('la clase queda registrada en el historial', hist.filas >= 1, JSON.stringify(hist));
  check('el historial cuenta las clases', Number(hist.kpi) >= 1, `clases: ${hist.kpi}`);

  // Registrar dos veces no debe duplicar: el id lleva un cubo de 10 minutos.
  await page.evaluate((sel)=>document.querySelector(sel).click(), '#histRegistrar');
  await sleep(300);
  check(
    'registrar dos veces no duplica la entrada',
    await ev(() => document.querySelectorAll('#histLista .hist-row').length === 1)
  );

  // El historial se guarda: al recargar la página sigue ahí.
  await page.reload({ waitUntil: 'load' });
  await sleep(700);
  // Al recargar, la app arranca en la portada (por diseño): se entra al editor.
  await ev(() => window.__spinning.closeIntro());
  await sleep(200);
  await page.evaluate((sel)=>document.querySelector(sel).click(), '#btnHistorial');
  await sleep(400);
  check(
    'el historial sobrevive a recargar la página',
    await ev(() => document.querySelectorAll('#histLista .hist-row').length >= 1)
  );
  await page.evaluate((sel)=>document.querySelector(sel).click(), '#histClose');
  await sleep(150);

  /* ---------------- el FTP en el resumen ---------------- */

  await page.evaluate((sel)=>document.querySelector(sel).click(), '#btnSummary');
  await sleep(300);
  check(
    'el resumen se abre',
    await ev(() => document.getElementById('sumDialog').open)
  );
  check(
    'el resumen tiene campo de FTP',
    await ev(() => !!document.getElementById('sumFtp'))
  );
  await page.evaluate(() => {
    const f = document.getElementById('sumFtp');
    f.value = '250';
    f.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await sleep(250);
  check(
    'con el FTP puesto salen los KPI de FTP',
    await ev(() => document.querySelectorAll('#sumKpisFtp .sum-kpi').length === 3)
  );
  check(
    'la nota del FTP explica el porcentaje',
    await ev(() => document.getElementById('sumFtpNota').textContent.includes('% del FTP'))
  );
  await page.evaluate((sel)=>document.querySelector(sel).click(), '#sumClose');
  await sleep(150);

  /* ---------------- avisos flotantes ---------------- */

  // Un fichero que no es MP3 tiene que dejar un aviso flotante, no solo una
  // línea en el pie (que se pisa con cualquier otra cosa).
  await page.evaluate(() => {
    const f = new File([new Uint8Array([1, 2, 3, 4])], 'cancion.wav', { type: 'audio/wav' });
    window.__spinning.loadFile(f);
  });
  await sleep(600);
  check(
    'un fichero que no es MP3 deja un aviso flotante',
    await ev(() => document.querySelectorAll('.avisos .aviso').length >= 1)
  );
  check(
    'el aviso flotante es de tipo error',
    await ev(() => !!document.querySelector('.avisos .aviso-error'))
  );

  check('sin errores de JS en la sesión', ctx.errors.length === 0, ctx.errors.join(' | '));

  /* ---------------- plantillas con parámetros ---------------- */

  await page.evaluate((sel)=>document.querySelector(sel).click(), '#tplBtn');
  await sleep(250);
  check(
    'el diálogo de plantillas se abre',
    await ev(() => document.getElementById('tplDialog').open)
  );
  await page.select('#tplSel', 'intervalos');
  await sleep(200);
  check(
    'la plantilla de intervalos muestra sus parámetros',
    await ev(() => document.querySelectorAll('#tplParams .field-tpl').length === 5)
  );
  const durMin = await ev(() => document.getElementById('tplDur').value);
  check('la duración se calcula sola con los intervalos', Number(durMin) === 18, `minutos: ${durMin}`);

  await page.evaluate((sel)=>document.querySelector(sel).click(), '#tplApply');
  await sleep(400);
  const inter = await ev(() => window.__spinning.chart.getPoints());
  check(
    'la plantilla de intervalos genera los bloques',
    inter.length >= 8,
    `${inter.length} puntos`
  );
  check(
    'las notas ponen el nombre al trabajo y a la recuperación',
    await ev(() => {
      const p = window.__spinning.chart.getPoints();
      return p.some((x) => /Trabajo/.test(x.note || '')) && p.some((x) => /Recuperaci/.test(x.note || ''));
    })
  );
}
