// tools/check/verify-apk.mjs — comprueba el APK antes de mandarlo a nadie.
//
//   uso: node tools/check/verify-apk.mjs [ruta-al-apk]
//
// Lo que se comprueba aquí es estático: que el paquete está firmado (sin firma
// Android ni siquiera lo instala), que la firma es la nuestra y no la de otro,
// que lleva la app dentro y que el icono está.
//
// Lo que NO se comprueba, y conviene no confundir: que la app arranque. Eso solo
// se ve en un teléfono de verdad. Un emulador necesitaría virtualización por
// hardware, que no está disponible en un equipo de desarrollo dentro de una VM.
//
// Sale con código distinto de 0 si algo falla.

import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { readdir, writeFile, rm } from 'node:fs/promises';
import { inflateRawSync } from 'node:zlib';

const run = promisify(execFile);
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

// El APK que se comprueba es el de la versión actual (la del package.json).
// Si no existe, se coge el más reciente que haya en dist/movil: si no, la
// comprobación se estaría haciendo sobre un APK viejo y daría una falsa
// sensación de que todo está bien.
const { version } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const carpetaApk = join(root, 'dist', 'movil');
const porDefecto = join(carpetaApk, `Cadence-${version}-release.apk`);
let apk = resolve(process.argv[2] || porDefecto);
if (!process.argv[2] && !existsSync(apk)) {
  const candidatos = (await readdir(carpetaApk))
    .filter((f) => f.endsWith('.apk'))
    .sort()
    .reverse();
  if (candidatos.length) apk = resolve(join(carpetaApk, candidatos[0]));
  else {
    console.error(`verify-apk: no hay ningún APK en ${carpetaApk}. Compila antes: npm run android:apk`);
    process.exit(1);
  }
}

const results = [];
let failed = 0;
function check(name, ok, extra = '') {
  results.push({ name, ok });
  if (!ok) failed++;
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${name}${extra ? ' → ' + extra : ''}`);
}

/** Herramientas del build-tools más reciente que haya instalado. */
async function buildTools() {
  const base = join(root, '.tooling', 'android-sdk', 'build-tools');
  if (!existsSync(base)) throw new Error('No hay build-tools. Ejecuta: npm run mobile:setup');
  const dirs = (await readdir(base, { withFileTypes: true }))
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort()
    .reverse();
  return join(base, dirs[0]);
}

/**
 * Ejecuta una herramienta del SDK con el JDK de .tooling.
 *
 * Las de build-tools son .bat, y en Windows un .bat no se puede lanzar con
 * execFile (falla con EINVAL): hay que ir por cmd.exe. Se construye una sola
 * línea de comando en vez de pasar argumentos sueltos, que además de evitar el
 * aviso de Node sobre `shell` con argumentos concatenados, deja claro que aquí
 * no entra nada que venga de fuera.
 */
function sdk(tool, args) {
  const linea = ['"' + tool + '"', ...args.map((a) => '"' + a + '"')].join(' ');
  return run(linea, {
    env: {
      ...process.env,
      JAVA_HOME: join(root, '.tooling', 'jdk'),
      PATH: `${join(root, '.tooling', 'jdk', 'bin')};${process.env.PATH}`,
    },
    shell: true,
    maxBuffer: 1024 * 1024 * 32,
  });
}

if (!existsSync(apk)) {
  console.error(`verify-apk: no existe ${apk}\nCompila antes con: npm run android:apk`);
  process.exit(2);
}

console.log(`verify-apk: ${apk}\n`);
const bytes = (await readFile(apk)).length;
check('el APK existe y no está vacío', bytes > 100000, `${(bytes / 1048576).toFixed(2)} MB`);

const bt = await buildTools();

/* ---------------- firma ---------------- */
let firma = { ok: false, salida: '' };
try {
  const { stdout } = await sdk(join(bt, 'apksigner.bat'), ['verify', '--verbose', apk]);
  firma = { ok: true, salida: stdout };
} catch (e) {
  firma = { ok: false, salida: String(e.stdout || e.message) };
}
check('la firma del APK es válida (Android no instala sin ella)', firma.ok, firma.ok ? '' : firma.salida.slice(0, 200));

// v1 es la firma antigua (JAR); v2/v3 son las que usa Android moderno. Con v2
// basta para cualquier versión de Android que todavía se soporta.
const v2 = /v2 scheme.*true/.test(firma.salida) || /Verified using v2 scheme \(APK Signature Scheme v2\): true/.test(firma.salida);
const v3 = /v3 scheme.*true/.test(firma.salida);
check('firmado con un esquema que acepta Android moderno', v2 || v3, `v2=${v2} v3=${v3}`);

let cert = { ok: false, salida: '' };
try {
  const { stdout } = await sdk(join(bt, 'apksigner.bat'), ['verify', '--print-certs', apk]);
  cert = { ok: true, salida: stdout };
} catch (e) {
  cert = { ok: false, salida: String(e.stdout || e.message) };
}
const dn = cert.salida.match(/Signer #1 certificate DN:\s*(.+)/)?.[1]?.trim();
check('la firma es de Cadence / Arben-Tec', !!dn && /Cadence/.test(dn) && /Arben-Tec/.test(dn), dn || 'no se pudo leer');

/* ---------------- manifiesto ---------------- */
let badging = '';
try {
  const { stdout } = await sdk(join(bt, 'aapt2.exe'), ['dump', 'badging', apk]);
  badging = stdout;
} catch (e) {
  badging = String(e.stdout || e.message);
}
const pkg = badging.match(/^package:\s+name='([^']*)'/m)?.[1];
check('el identificador del paquete es el correcto', pkg === 'com.arbTec.cadence', pkg || 'no se pudo leer');

const etiqueta = badging.match(/application-label:'([^']*)'/)?.[1];
check('el nombre visible es Cadence', etiqueta === 'Cadence', etiqueta);

const versionName = badging.match(/versionName='([^']*)'/)?.[1];
const versionCode = badging.match(/versionCode='([^']*)'/)?.[1];
check('tiene versión para las actualizaciones', !!versionName && !!versionCode, `${versionName} (${versionCode})`);

const minSdk = badging.match(/minSdkVersion:'(\d+)'/)?.[1];
check('compatible con Android 7 o superior', Number(minSdk) <= 24, `minSdk=${minSdk}`);

/* ---------------- contenido ---------------- */
let recursos = '';
try {
  const { stdout } = await sdk(join(bt, 'aapt2.exe'), ['dump', 'resources', apk]);
  recursos = stdout;
} catch { /* sin info de recursos */ }
check('lleva el icono del lanzador', /mipmap\/ic_launcher\b/.test(recursos), '');
check('lleva el icono adaptativo (Android lo recorta en círculo)', /mipmap\/ic_launcher_foreground\b/.test(recursos), '');

// El HTML va dentro de assets/public. Se comprueba por la firma binaria de los
// PNG y por el nombre de las entradas del zip.
const buf = await readFile(apk);
let eocd = -1;
for (let i = buf.length - 22; i >= 0; i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
let entradas = [];
/** Cabecera local de cada entrada: método, tamaños y dónde empiezan los datos. */
const fichas = new Map();
if (eocd >= 0) {
  const n = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let k = 0; k < n; k++) {
    const nombre = buf.readUInt32LE(p + 28);
    const extra = buf.readUInt32LE(p + 30);
    const com = buf.readUInt32LE(p + 32);
    if (p + 46 + nombre > buf.length) break;
    const texto = buf.toString('utf8', p + 46, p + 46 + nombre);
    entradas.push(texto);
    fichas.set(texto, {
      metodo: buf.readUInt16LE(p + 10),
      comprimido: buf.readUInt32LE(p + 20),
      local: buf.readUInt32LE(p + 42)
    });
    p += 46 + nombre + extra + com;
  }
}

/** Descomprime una entrada del zip a texto. Un APK no es más que un zip. */
function leerEntrada(zip, nombre) {
  const f = fichas.get(nombre);
  if (!f) return '';
  const nombreLocal = buf.readUInt16LE(f.local + 26);
  const extraLocal = buf.readUInt16LE(f.local + 28);
  const ini = f.local + 30 + nombreLocal + extraLocal;
  const datos = buf.subarray(ini, ini + f.comprimido);
  // 0 = sin comprimir, 8 = deflate en bruto (lo que usa el empaquetado de Android).
  return f.metodo === 8 ? inflateRawSync(datos).toString('utf8') : datos.toString('utf8');
}

/** Igual que leerEntrada, pero devuelve bytes: para el dex, que no es texto. */
function leerEntradaBruta(nombre) {
  const f = fichas.get(nombre);
  if (!f) return Buffer.alloc(0);
  const nombreLocal = buf.readUInt16LE(f.local + 26);
  const extraLocal = buf.readUInt16LE(f.local + 28);
  const ini = f.local + 30 + nombreLocal + extraLocal;
  const datos = buf.subarray(ini, ini + f.comprimido);
  return f.metodo === 8 ? inflateRawSync(datos) : Buffer.from(datos);
}
const html = entradas.find((f) => f.endsWith('assets/public/index.html'));
check('la app (index.html) va dentro del APK', !!html, html || 'no está');
check('la configuración de Capacitor va dentro', entradas.includes('assets/capacitor.config.json'), '');
check('no lleva código de desarrollo dentro (tests, tools, fuentes)',
  !entradas.some((f) => /\/(tests|tools|src)\//.test(f)),
  entradas.filter((f) => /\/(tests|tools|src)\//.test(f)).slice(0, 3).join(', '));

/* ---------------- el recorte es solo de la APK ---------------- */

// El móvil muestra menos herramientas que el PC (se decidió así: en un teléfono
// el producto es cargar el MP3, dibujar, anotar y exportar). El riesgo no es que
// falten botones, es que el recorte se escape al navegador o al programa de
// escritorio, que deben verse igual. Se comprueba sobre el CSS y el JS que van
// dentro del APK, que es lo que el usuario recibe.

const contenido = html ? leerEntrada(buf, html) : '';
const css = contenido.match(/<style[^>]*>([\s\S]*?)<\/style>/)?.[1] || '';

/** Selectores CSS que acaban en `display: none`, uno por selector. */
function selectoresOcultos(texto) {
  // Sin comentarios: si no, el texto del comentario anterior acaba dentro del
  // "selector" y la comprobación compara contra la tontería de al lado.
  const sinComentarios = texto.replace(/\/\*[\s\S]*?\*\//g, '');
  const out = [];
  for (const m of sinComentarios.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!/display\s*:\s*none/.test(m[2])) continue;
    // Una regla puede ser una lista: `a, b, c { display: none }`. Cada selector
    // se juzga por separado, porque puede que uno lleve `es-apk` y otro no.
    for (const sel of m[1].split(',')) {
      const limpio = sel.trim().replace(/\s+/g, ' ');
      if (limpio) out.push(limpio);
    }
  }
  return out;
}

const ocultos = selectoresOcultos(css);
const menciona = (sel, id) => new RegExp(`(^|[^\\w-])${id}(?![\\w-])`).test(sel);
// Lo que la APK esconde de más: plantillas y suavizar. El resto de botones está en
// todas las plataformas.
const recorte = ['tplBtn', 'btnSmooth'];
const fueraDeLaApk = ocultos.filter((sel) => !/es-apk/.test(sel) && recorte.some((id) => menciona(sel, id)));
check('el recorte de funciones está acotado a la APK (nada se oculta fuera de es-apk)',
  fueraDeLaApk.length === 0,
  fueraDeLaApk.slice(0, 2).join(' | ') || `${recorte.length} botones, solo con es-apk`);
check('la APK avisa de que es la APK (main.js marca es-apk al ser nativa)',
  /if\s*\(\s*enMovil\s*\)\s*document\.documentElement\.classList\.add\(\s*["']es-apk["']\s*\)/.test(contenido),
  '');
check('el botón de herramientas se oculta en el navegador y el escritorio',
  ocultos.includes('.group-tools'),
  ocultos.filter((sel) => sel.includes('btn-tools') || sel.includes('group-tools')).join(' | '));
check('el panel de herramientas solo existe en la APK',
  /if\s*\(\s*enMovil\s*&&\s*el\.btnTools\s*\)/.test(contenido),
  '');
// La pantalla de reproducción es justo lo que se usa para dar la clase, así que
// tiene que estar también en el móvil. Si alguien la vuelve a esconder en la APK,
// esta comprobación lo dice.
check('la pantalla de reproducción también está en el móvil',
  !ocultos.some((sel) => menciona(sel, 'btnInstr')),
  ocultos.filter((sel) => menciona(sel, 'btnInstr')).join(' | ') || 'Pantalla completa visible');
// "Mis clases" estuvo escondida en el móvil hasta que se hizo la biblioteca. Ya no
// puede: es la única forma de recuperar una clase guardada en el teléfono, porque
// Android e iOS no dejan a la app listar la carpeta de Descargas. Si alguien la vuelve
// a esconder, esto salta.
check('la biblioteca de clases también está en el móvil',
  !ocultos.some((sel) => menciona(sel, 'btnClasses')),
  ocultos.filter((sel) => menciona(sel, 'btnClasses')).join(' | ') || 'Mis clases visible');
check('la pantalla de Mis clases existe y no es un diálogo (z-index propio)',
  /id="bibScreen"/.test(contenido) && /\.bib\{[^}]*position:\s*fixed/.test(css),
  '');
check('el botón de escanear carpetas no se pinta en el móvil',
  /bibEscanear[\s\S]{0,120}hidden/.test(contenido) && /puedeEscanearCarpetas/.test(contenido),
  'se decide por si el sistema deja leer carpetas, no por el tamaño de la pantalla');
check('la APK lleva la clase .cadence y la pantalla de reproducción',
  /escribirZip/.test(contenido) && /pantallaCompleta/.test(contenido),
  '');

/* ------------------------------------------------------------------ */
/* R8 no se ha comido nada que se busque por reflexión                   */
/* ------------------------------------------------------------------ */
// La release va con minifyEnabled, y R8 borra lo que no ve. El puente de
// Capacitor localiza los plugins por la anotación @CapacitorPlugin y llama a
// sus métodos por @PluginMethod, sin referencias en el código: si una regla de
// proguard está mal, R8 renombra o borra la clase y la app arranca con normalidad
// pero ningún plugin responde. El síntoma en el móvil es "el botón no hace nada",
// que no se parece a un fallo y cuesta horas de buscar.
//
// Mirar el dex es lo más cerca que se puede estar sin un teléfono en la mano: si
// el descriptor sigue ahí y con el nombre entero, la reflexión lo encontrará.
const CLASES_REFLEXION = [
  ['Lcom/arbTec/cadence/MainActivity;', 'la actividad principal'],
  ['Lcom/arbTec/cadence/PantallaCompleta;', 'el plugin de pantalla completa (propio)'],
  ['Lcom/getcapacitor/Bridge;', 'el puente de Capacitor'],
  ['Lcom/getcapacitor/Plugin;', 'la clase base de los plugins'],
  ['Lcom/getcapacitor/BridgeActivity;', 'la actividad que hospeda la WebView'],
  ['Lcom/capacitorjs/plugins/filesystem/FilesystemPlugin;', 'el plugin Filesystem (leer y escribir archivos)'],
  ['SharePlugin', 'el plugin Share (la hoja de compartir)'],
  ['StatusBarPlugin', 'el plugin StatusBar (la barra del sistema)'],
  ['AppPlugin', 'el plugin App (el botón atrás y salir)'],
];

try {
  const bt = await buildTools();
  const nombreDex = entradas.find((f) => f === 'classes.dex');
  if (!nombreDex) throw new Error('el APK no lleva classes.dex');
  // Sin descomprimir a texto: el volcado de dexdump pesa varios MB.
  const bruto = leerEntradaBruta('classes.dex');
  const dex = join(root, 'dist', 'movil', '.dex-check.dex');
  await writeFile(dex, bruto);
  let texto = '';
  try {
    texto = (await sdk(join(bt, 'dexdump.exe'), [dex])).stdout || '';
  } finally {
    await rm(dex, { force: true });
  }
  const faltan = CLASES_REFLEXION.filter(([d]) => !texto.includes(d));
  check('R8 ha dejado las clases que el puente busca por reflexión',
    faltan.length === 0,
    faltan.length
      ? 'faltan: ' + faltan.map(([d]) => d.replace(/^L|;$/g, '')).join(', ')
      : `${CLASES_REFLEXION.length} clases comprobadas`);
} catch (e) {
  check('R8 ha dejado las clases que el puente busca por reflexión', false, String(e.message || e));
}

console.log(`
${results.length - failed}/${results.length} comprobaciones OK
`);
if (!failed) {
  console.log('Pendiente que esto NO comprueba: que la app arranque en un teléfono.');
  console.log('No hay emulador posible en un equipo sin virtualización por hardware.');
  console.log('Instala el APK a mano y ábrelo: https://developer.android.com/…/adb');
}
process.exit(failed ? 1 : 0);