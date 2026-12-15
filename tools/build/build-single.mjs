// tools/build/build-single.mjs
// Genera index.html: un único archivo autocontenido (HTML + CSS + JS) que se
// abre con doble clic (file://) sin servidor ni dependencias externas.
//   uso: node tools/build/build-single.mjs
import { readFile, writeFile, readdir, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const p = (...s) => join(root, ...s);

// El orden de concatenación es el orden de dependencias entre módulos.
const MODULES = [
  'tauri-bridge.js',
  'sound.js',
  'utils.js', 'dom.js', 'render.js', 'beatsnap.js', 'audio.js', 'chart.js',
  'zip.js', 'almacen.js', 'export.js', 'video.js', 'mp4.js', 'mobile.js', 'biblioteca.js', 'transferencia.js',
  'bpm.js', 'energia.js', 'autoenergia.js', 'stats.js', 'sesiones.js', 'avisos.js',
  'templates.js', 'pantalla.js', 'yield-ui.js',
  'historial.js', 'clases-ui.js', 'video-ui.js', 'ui.js', 'main.js',
];

/** Quita sentencias import/export para poder inlinear el módulo en un IIFE. */
function inlineModule(src) {
  return src
    .replace(/import\s+[^;]*?from\s*['"][^'"]+['"];?/gs, '')
    .replace(/^export\s*\{[^}]*\}\s*;?\s*$/gm, '')
    .replace(/^export\s+(const|let|var|function|class|async\s+function)\b/gm, '$1')
    .replace(/^export\s+default\s+/gm, 'const __default = ')
    .trim();
}

/**
 * Nombres declarados en el ámbito superior de un módulo.
 * Nota: en una lista de declaradores (`const a = 1, b = 2`) solo se recoge el
 * primero; suficiente, porque los imports de este proyecto son de un solo nombre.
 */
function topLevelNames(src) {
  const names = new Set();
  const add = (n) => { if (n) names.add(n); };
  for (const m of src.matchAll(/^(?:export\s+)?(?:const|let|var)\s+([^;=]+)/gm)) {
    for (const part of m[1].split(',')) {
      const id = part.trim().match(/^([A-Za-z_$][\w$]*)/);
      if (id) add(id[1]);
    }
  }
  for (const m of src.matchAll(/^(?:export\s+)?(?:async\s+)?(?:function\*?|class)\s+([A-Za-z_$][\w$]*)/gm)) add(m[1]);
  for (const m of src.matchAll(/^export\s*\{([^}]*)\}/gm)) {
    for (const part of m[1].split(',')) {
      const id = part.trim().match(/^(?:([A-Za-z_$][\w$]*)\s+as\s+)?([A-Za-z_$][\w$]*)/);
      if (id) add(id[2]);
    }
  }
  return names;
}

/** Nombres que un módulo importa de otro local (`./x.js`). */
function localImports(src) {
  const out = [];
  for (const m of src.matchAll(/import\s+([^;]*?)\s*from\s*['"]\.\/([^'"]+)['"]/gs)) {
    const names = [];
    const braced = m[1].match(/\{([^}]*)\}/);
    if (braced) {
      for (const part of braced[1].split(',')) {
        const id = part.trim().match(/^(?:([A-Za-z_$][\w$]*)\s+as\s+)?([A-Za-z_$][\w$]*)/);
        if (id) names.push(id[2]);
      }
    }
    out.push({ names, from: m[2] });
  }
  return out;
}

/**
 * Nombres que un módulo EXPORTA (no los que declara: un `const` sin export
 * no se puede importar).
 *
 * Esto es lo que faltaba: el bundle concatena todos los módulos en un solo
 * ámbito, así que un `import { fmt } from './utils.js'` funcionaba aunque
 * utils.js no exportara `fmt` (lo declaraba otro módulo). En el bundle no se
 * nota, pero la página de desarrollo —que carga los módulos sueltos— no
 * arrancaba. El fallo se vio con `fmt`: pantalla.js lo importaba de
 * utils.js y estaba definido en main.js.
 */
function exportedNames(src) {
  const names = new Set();
  for (const m of src.matchAll(/^export\s+(?:async\s+)?(?:function\*?|class)\s+([A-Za-z_$][\w$]*)/gm)) names.add(m[1]);
  for (const m of src.matchAll(/^export\s+(?:const|let|var)\s+([A-Za-z_$][\w$]*)/gm)) names.add(m[1]);
  for (const m of src.matchAll(/^export\s*\{([^}]*)\}/gm)) {
    for (const part of m[1].split(',')) {
      const id = part.trim().match(/^(?:([A-Za-z_$][\w$]*)\s+as\s+)?([A-Za-z_$][\w$]*)/);
      if (id) names.add(id[2]);
    }
  }
  if (/^export\s+default\b/m.test(src)) names.add('default');
  return names;
}

function section(name) {
  const bar = '='.repeat(4);
  const fill = Math.max(3, 62 - name.length);
  return `\n/* ${bar} ${name} ${'='.repeat(fill)} */\n`;
}

const sources = new Map();
for (const name of MODULES) sources.set(name, await readFile(p('src', name), 'utf8'));

// --- check: que el bundle no quede cojo -------------------------------------
// Un módulo que se importa pero no está en MODULES (o que exporta un nombre que
// no existe) solo falla en runtime, con un ReferenceError que nadie ve hasta que
// se pulsa el botón afectado. Aquí se falla en el build, que es donde se nota.
const errors = [];
const declared = new Set();
const exported = new Map();
for (const [name, src] of sources) {
  for (const n of topLevelNames(src)) declared.add(n);
  exported.set(name, exportedNames(src));
}

for (const [name, src] of sources) {
  for (const imp of localImports(src)) {
    if (!sources.has(imp.from)) {
      errors.push(`${name} importa de './${imp.from}', que no está en MODULES`);
      continue;
    }
    for (const n of imp.names) {
      if (!declared.has(n)) {
        errors.push(`${name} importa '${n}' de './${imp.from}', pero nadie lo declara`);
      } else if (!exported.get(imp.from).has(n)) {
        // Lo declara otro módulo: en el bundle funciona (comparten ámbito),
        // pero la página de desarrollo no. Aquí se para.
        const dueno = [...sources].find(([otro, s]) => otro !== imp.from && topLevelNames(s).has(n));
        errors.push(
          `${name} importa '${n}' de './${imp.from}', pero ese módulo no lo exporta` +
            (dueno ? ` (lo declara ${dueno})` : '')
        );
      }
    }
  }
}

// Choque de nombres: los módulos se concatenan en un solo ámbito (el IIFE del
// bundle), así que dos módulos con el mismo nombre de nivel superior se pisan en
// silencio: el último gana y el que importaba el nombre recibe la versión
// ajena. Ya pasó con snapTime, que utils.js y beatsnap.js definían con firmas
// distintas. Ahora se para el build.
const owner = new Map();
for (const [name, src] of sources) {
  for (const n of topLevelNames(src)) {
    if (owner.has(n) && owner.get(n) !== name) {
      errors.push(`'${n}' está declarado en ${owner.get(n)} y en ${name}: al concatenarlos solo gana el último`);
    } else if (!owner.has(n)) {
      owner.set(n, name);
    }
  }
}

const inlined = [...sources].map(([name, src]) => {
  const code = inlineModule(src);
  const leftover = code.match(/^\s*(?:import|export)\b.*$/m);
  if (leftover) errors.push(`${name}: queda un import/export sin inlinear → ${leftover[0].trim()}`);
  return { name, code };
});

for (const f of (await readdir(p('src'))).filter((f) => f.endsWith('.js')).sort()) {
  if (!sources.has(f)) console.warn(`aviso: src/${f} no está en MODULES (módulo muerto o sin cablear)`);
}

/**
 * La paleta de zonas vive en dos sitios porque el CSS y los canvas necesitan un
 * color plano: `ZONES` en src/utils.js y los tokens `--z1..--z5` en styles.css.
 * Cuando dejaron de coincidir (4315539 los puso verdes en CSS, 84b8d1d los
 * restauró azul→rojo en JS) la app pintó la barra de arriba en verde y la
 * gráfica en azul-rojo, sin que nada fallara. Aquí se para el build.
 *
 * También avisa de tokens declarados en dos `:root` distintos, que es la causa
 * raíz: con dos bloques, el siguiente cambio de tema se aplica a medias.
 */
function checkPaleta(css) {
  const zonas = sources.get('utils.js').match(/color:\s*'(#[0-9a-f]{3,8})'/gi) || [];
  const hexJs = [...zonas].map((m) => m.match(/'(#[0-9a-f]{3,8})'/i)[1].toLowerCase());
  for (let i = 0; i < 5; i++) {
    const token = new RegExp(`--z${i + 1}\\s*:\\s*(#[0-9a-f]{3,8})`, 'i');
    const enCss = css.match(token);
    if (!hexJs[i]) errors.push(`no se encuentra el color de la zona ${i + 1} en src/utils.js`);
    else if (!enCss) errors.push(`falta el token --z${i + 1} en styles.css`);
    else if (enCss[1].toLowerCase() !== hexJs[i]) {
      errors.push(`la zona ${i + 1} no cuadra: utils.js dice ${hexJs[i]}, styles.css dice ${enCss[1]}`);
    }
  }
  // Un token no puede estar definido en dos sitios: el segundo :root gana en
  // silencio y el próximo cambio de tema se aplica a medias.
  // Solo cuentan declaraciones de verdad (`--x: valor;`), no los `--x` que
  // aparecen citados dentro de un comentario.
  const raices = [...css.matchAll(/(^|\})\s*:root\s*\{/gm)];
  if (raices.length > 1) {
    const vistos = new Map();
    const sinComentarios = css.replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of sinComentarios.matchAll(/(--[\w-]+)\s*:\s*([^;}]+)/g)) {
      const prev = vistos.get(m[1]);
      if (prev !== undefined && prev !== m[2].trim()) {
        errors.push(`el token ${m[1]} está declarado dos veces con valores distintos (${prev} / ${m[2].trim()})`);
      }
      vistos.set(m[1], m[2].trim());
    }
  }
}

const fontsPath = p('src', 'fonts', 'fonts.css');
let fontsCss = '';
try { fontsCss = (await readFile(fontsPath, 'utf8')).trim(); } catch { /* sin fuentes locales */ }
const rawCss = (await readFile(p('src', 'styles.css'), 'utf8')).trim();
checkPaleta(rawCss);
const css = fontsCss ? `${fontsCss}\n\n${rawCss}` : rawCss;

// --- check: los módulos que reciben un ctx ----------------------------------
// Un módulo que pide en `ctx` un nombre que declara él mismo rompe el bundle
// ("Identifier has already been declared").
{
  const conCtx = MODULES.filter((m) => /=\s*ctx;/.test(sources.get(m)));
  const { chequeaCtx } = await import('../check/chequea-ctx.mjs');
  for (const p of await chequeaCtx(conCtx)) errors.push(p);
}

// --- check: los tipos documentados cuadran con el código --------------------
// Los tipos de los datos que se guardan y se exportan (Punto, Proyecto) están
// documentados con JSDoc. Si se añade un campo y no se documenta (o al
// revés), el build para: es la forma barata de cazar eso antes que el smoke.
{
  const { chequeaTipos } = await import('../check/chequea-tipos.mjs');
  for (const p of await chequeaTipos()) errors.push(p);
}

// El uso de un nombre sin tener de dónde sacarlo no se ve en el bundle (todo
// comparte ámbito) pero rompe la página de desarrollo, que carga los módulos
// sueltos. La herramienta que lo lista es tools/check/faltantes.mjs; la red de
// seguridad de verdad es el smoke en modo desarrollo (npm run smoke:dev).

if (errors.length) {
  console.error('build-single: el bundle no cuadra\n' + errors.map((e) => '  · ' + e).join('\n'));
  process.exit(1);
}
// --- fin del check ----------------------------------------------------------

const template = await readFile(p('src', 'index.template.html'), 'utf8');

const script = `(function () {\n'use strict';\n${inlined.map(({ name, code }) => section(name) + code).join('\n')}\n})();\n`;

const html = template
  .replace('/*{{CSS}}*/', () => css)
  .replace('//{{JS}}', () => script)
  .replace(
    '<!--{{GENERATED}}-->',
    '<!-- Generado por tools/build/build-single.mjs · edita src/ y ejecuta: npm run build -->'
  );

await writeFile(p('index.html'), html, 'utf8');
console.log(
  `index.html generado: ${(html.length / 1024).toFixed(1)} kB ` +
    `(${inlined.length} módulos + styles.css)`
);

// www/index.html: la misma página para la app móvil (Capacitor). Es una copia
// literal —la app móvil y la de escritorio tienen que ser el mismo producto—,
// pero se escribe aquí para que no haya dos pasos que se puedan olvidar.
await mkdir(p('www'), { recursive: true });
await writeFile(p('www', 'index.html'), html, 'utf8');
console.log('www/index.html generado (para Android/iOS)');

// src/dev.html: la misma página pero con los módulos sueltos (<script type="module">),
// para depurar sin recompilar. Se genera aquí a propósito: escrito a mano se quedó
// desfasado del template y por eso se convertía en una segunda fuente de verdad.
const devTags = MODULES.map((m) => `    <script type="module" src="${m}"></script>`).join('\n');
const devHtml = template
  .replace('/*{{CSS}}*/', () => css)
  // el bundle va dentro de un <script> classic; los módulos sueltos, no
  .replace(/<script>\s*\/\/\{\{JS\}\}\s*<\/script>/, () => devTags)
  .replace(
    '<!--{{GENERATED}}-->',
    '<!-- Generado por tools/build/build-single.mjs · edita src/index.template.html y ejecuta: npm run build -->'
  );
await writeFile(p('src', 'dev.html'), devHtml, 'utf8');
console.log(`src/dev.html generado (${MODULES.length} módulos sin compilar)`);