// tools/dev/setup-git.mjs — deja Git dentro del proyecto, en .tooling/.
//
//   uso: node tools/dev/setup-git.mjs
//
// El proyecto se versiona con Git, pero en una máquina limpia no está. Para no
// tocar el equipo (y no dejar nada fuera de la carpeta del proyecto), se
// descarga el Portable de Git for Windows en .tooling/git.
//
// Qué instala:
//   · Git (PortableGit, x64) en .tooling/git
//
// Se usa igual que el de sistema:
//
//   .tooling\git\cmd\git.exe status
//   .tooling\git\cmd\git.exe log --oneline

import { mkdir, rm, writeFile, access } from 'node:fs/promises';
import { constants } from 'node:fs';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const tooling = join(root, '.tooling');
const gitDir = join(tooling, 'git');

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

/** La última versión de Git for Windows (el asset portable de x64). */
async function resolverVersion() {
  const res = await fetch('https://api.github.com/repos/git-for-windows/git/releases/latest', {
    headers: { 'User-Agent': 'cadence-setup-git' },
  });
  if (!res.ok) throw new Error('la API de GitHub no contesta: HTTP ' + res.status);
  const rel = await res.json();
  const asset = rel.assets.find((a) => /^PortableGit-.*-64-bit\.7z\.exe$/i.test(a.name));
  if (!asset) throw new Error('la release ' + rel.tag_name + ' no trae el portable de x64');
  return { tag: rel.tag_name, url: asset.browser_download_url, nombre: asset.name };
}

async function instalarGit() {
  const exe = join(gitDir, 'cmd', 'git.exe');
  if (await existe(exe)) {
    const { stdout } = await run(exe, ['--version']);
    console.log(`Git: ya instalado (${stdout.trim()})`);
    return gitDir;
  }

  const info = await resolverVersion();
  console.log(`Git ${info.tag}`);
  const instalador = join(tooling, 'git-portable.exe');
  await mkdir(tooling, { recursive: true });
  await bajar(info.url, instalador, 'Git (portable)');

  // El portable es un SFX de 7-zip: con -o<carpeta> -y se descomprime solo.
  await rm(gitDir, { recursive: true, force: true });
  await run(instalador, [`-o${gitDir}`, '-y'], { maxBuffer: 1024 * 1024 * 64, timeout: 10 * 60 * 1000 });
  await rm(instalador, { force: true });

  if (!(await existe(exe))) {
    throw new Error('git.exe no está donde debe: ' + exe);
  }
  console.log(`Git instalado en ${gitDir}`);
  return gitDir;
}

/* ------------------------------------------------------------------ */

const git = await instalarGit();
const { stdout: v } = await run(join(git, 'cmd', 'git.exe'), ['--version']);

// La configuración de Git también se queda dentro del proyecto: nada de tocar
// el .gitconfig del usuario. Con GIT_CONFIG_GLOBAL apuntando aquí, Git no se
// queja de "dubious ownership" cuando la carpeta la creó otra cuenta (que es
// justo lo que pasa en un equipo compartido).
const config = join(tooling, 'gitconfig');
await writeFile(
  config,
  ['[safe]', '\tdirectory = *', ''].join('\n'),
  'utf8'
);

console.log(`
Equipo listo.

  git ${v.trim()}
  en  ${git}

Para usarlo:

  set GIT_CONFIG_GLOBAL=%CD%\\.tooling\\gitconfig
  .tooling\\git\\cmd\\git.exe status
  .tooling\\git\\cmd\\git.exe log --oneline
`);
