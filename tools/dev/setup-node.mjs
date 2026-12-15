// tools/dev/setup-node.mjs — deja Node.js dentro del proyecto, en .tooling/.
//
//   uso: node tools/dev/setup-node.mjs
//
// Node es lo único que hace falta para casi todo: los tests, el build del
// index.html, el smoke y los scripts de tools/. En una máquina limpia no está,
// y la forma de no ensuciar el equipo es la misma que se usa para el JDK y el
// SDK de Android: descargarlo dentro de .tooling/ (que está en .gitignore).
//
// Qué instala:
//   · Node.js LTS para Windows x64 (con npm) en .tooling/node
//
// No compila nada: eso es `npm run build` y `npm test`.

import { mkdir, rm, writeFile, readdir, access } from 'node:fs/promises';
import { constants } from 'node:fs';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const tooling = join(root, '.tooling');
const nodeDir = join(tooling, 'node');

const existe = async (p) => { try { await access(p, constants.F_OK); return true; } catch { return false; } };

/** Descarga una URL a un fichero, avisa de cada bloque grande. */
async function bajar(url, destino, etiqueta) {
  if (await existe(destino)) { console.log(`  ya está: ${etiqueta}`); return destino; }
  console.log(`  bajando ${etiqueta}…`);
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
  const total = Number(res.headers.get('content-length') || 0);
  const trozos = [];
  let recibido = 0;
  let ultimo = 0;
  for await (const trozo of res.body) {
    trozos.push(trozo);
    recibido += trozo.length;
    const pct = total ? Math.floor((recibido * 100) / total) : 0;
    if (pct >= ultimo + 10) {
      ultimo = pct - (pct % 10);
      console.log(`    ${pct} % (${(recibido / 1048576).toFixed(0)} MB)`);
    }
  }
  await writeFile(destino, Buffer.concat(trozos));
  return destino;
}

/** La versión LTS más reciente que publica nodejs.org para win-x64. */
async function resolverVersion() {
  const lista = await (await fetch('https://nodejs.org/dist/index.json')).json();
  const lts = lista.find((v) => v.lts && v.files.includes('win-x64-zip'));
  if (!lts) throw new Error('nodejs.org no publica ninguna build LTS para win-x64');
  return lts;
}

async function instalarNode() {
  if (await existe(join(nodeDir, 'node.exe'))) {
    const { stdout } = await run(join(nodeDir, 'node.exe'), ['-v']);
    console.log(`Node: ya instalado (${stdout.trim()})`);
    return nodeDir;
  }

  const info = await resolverVersion();
  console.log(`Node ${info.version} (${info.lts})`);
  const zip = join(tooling, 'node.zip');
  await mkdir(tooling, { recursive: true });
  await bajar(`https://nodejs.org/dist/${info.version}/node-${info.version}-win-x64.zip`, zip, 'Node.js');

  // El zip trae un directorio con el número de versión: se renombra a node/ para
  // que el path no dependa de la versión concreta (igual que el JDK).
  await rm(join(tooling, 'node-tmp'), { recursive: true, force: true });
  await run('powershell', [
    '-NoProfile', '-Command',
    `Expand-Archive -LiteralPath '${zip}' -DestinationPath '${tooling}\\node-tmp' -Force`,
  ], { maxBuffer: 1024 * 1024 * 32 });
  const [primero] = await readdir(join(tooling, 'node-tmp'));
  await rm(nodeDir, { recursive: true, force: true });
  await run('powershell', [
    '-NoProfile', '-Command',
    `Move-Item -LiteralPath '${join(tooling, 'node-tmp', primero)}' -Destination '${nodeDir}'`,
  ]);
  await rm(join(tooling, 'node-tmp'), { recursive: true, force: true });
  await rm(zip, { force: true });

  if (!(await existe(join(nodeDir, 'node.exe')))) {
    throw new Error('node.exe no está donde debe: ' + nodeDir);
  }
  console.log(`Node instalado en ${nodeDir}`);
  return nodeDir;
}

/* ------------------------------------------------------------------ */

const node = await instalarNode();

const { stdout: v } = await run(join(node, 'node.exe'), ['-v']);
// npm es un .cmd: en Node 24 hay que lanzarlo a través de cmd o spawn da EINVAL.
const { stdout: n } = await run('cmd', ['/c', join(node, 'npm.cmd'), '-v']);

// Se escribe un cmd con el PATH ya preparado, para no tener que configurarlo a
// mano cada vez que se abre una terminal nueva.
const envPath = join(tooling, 'node-env.cmd');
await writeFile(
  envPath,
  [
    '@echo off',
    'rem PATH con Node del proyecto (.tooling/node). Se usa con:',
    'rem   call .tooling\\node-env.cmd',
    `set "PATH=${node};%PATH%"`,
    `set "NODE_HOME=${node}"`,
    'echo Node en %NODE_HOME%',
    '',
  ].join('\r\n'),
  'utf8'
);

console.log(`
Equipo listo.

  node  ${v.trim()}
  npm   ${n.trim()}
  PATH  ${node}

Para usarlo en esta terminal:

  call .tooling\\node-env.cmd

Con el PATH puesto ya vale con:

  npm install
  npm test
  npm run build
`);
