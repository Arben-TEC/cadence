// tools/build/tauri-build.mjs — compila el escritorio con Tauri.
//
//   uso: node tools/build/tauri-build.mjs [check|build|run]
//
// Cargo necesita el enlazador de MSVC, que no está en el PATH normal. Aquí se
// busca el `vcvars64.bat` instalado en el equipo y se usa dentro del mismo
// cmd.exe que lanza Cargo, para que herede INCLUDE/LIB/PATH. Así basta con
// `npm run tauri:build` en cualquier terminal.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const accion = process.argv[2] || 'build';
const argsCargo = {
  check: ['check', '--manifest-path', join(root, 'src-tauri', 'Cargo.toml')],
  build: ['build', '--release', '--manifest-path', join(root, 'src-tauri', 'Cargo.toml')],
  run: ['run', '--manifest-path', join(root, 'src-tauri', 'Cargo.toml')],
}[accion];

if (!argsCargo) {
  console.error('Uso: node tools/build/tauri-build.mjs [check|build|run]');
  process.exit(1);
}

function primero(lista) {
  return lista.find((p) => p && existsSync(p)) || null;
}

function buscar(base, nombre, profundidad = 5) {
  if (!base || !existsSync(base) || profundidad < 0) return null;
  for (const entrada of readdirSync(base, { withFileTypes: true })) {
    const ruta = join(base, entrada.name);
    if (entrada.isFile() && entrada.name.toLowerCase() === nombre.toLowerCase()) return ruta;
  }
  for (const entrada of readdirSync(base, { withFileTypes: true })) {
    if (!entrada.isDirectory()) continue;
    const ruta = buscar(join(base, entrada.name), nombre, profundidad - 1);
    if (ruta) return ruta;
  }
  return null;
}

const cargo = primero([
  join(root, '.tooling', 'rust', 'bin', 'cargo.exe'),
  join(root, '.tooling', 'rust', 'rustup', 'toolchains', 'stable-x86_64-pc-windows-msvc', 'bin', 'cargo.exe'),
  'F:\\Workspace\\herramientas\\rust\\rustup\\toolchains\\stable-x86_64-pc-windows-msvc\\bin\\cargo.exe',
  'F:\\Workspace\\proyectos\\Toolchain\\rust\\bin\\cargo.exe',
  join(process.env.USERPROFILE || '', '.cargo', 'bin', 'cargo.exe'),
]);

const vcvars = primero([
  'F:\\Workspace\\herramientas\\msvc\\BuildTools\\VC\\Auxiliary\\Build\\vcvars64.bat',
  'C:\\Program Files (x86)\\Microsoft Visual Studio\\2022\\BuildTools\\VC\\Auxiliary\\Build\\vcvars64.bat',
  'C:\\Program Files\\Microsoft Visual Studio\\2022\\BuildTools\\VC\\Auxiliary\\Build\\vcvars64.bat',
]) || buscar('F:\\Workspace\\herramientas\\msvc', 'vcvars64.bat');

if (!cargo || !vcvars) {
  console.error('No encuentro el toolchain de Tauri (cargo y/o vcvars64.bat).');
  process.exit(1);
}

// El frontend se empaqueta dentro del binario: hay que regenerarlo antes.
for (const paso of ['quita-bom.mjs', 'build-single.mjs']) {
  const r = spawnSync(process.execPath, [join(root, 'tools', 'build', paso)], { cwd: root, stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

const comilla = (s) => `"${String(s).replace(/"/g, '\\"')}"`;
const rustBin = dirname(cargo);
const temporal = join(root, '.tmp-work', 'tauri-build-run.bat');
mkdirSync(dirname(temporal), { recursive: true });
writeFileSync(
  temporal,
  [
    '@echo off',
    `call ${comilla(vcvars)} >nul`,
    'if errorlevel 1 exit /b 1',
    `set ${comilla(`PATH=${rustBin};%PATH%`)}`,
    `set ${comilla('RUSTUP_TOOLCHAIN=stable')}`,
    `${comilla(cargo)} ${argsCargo.map(comilla).join(' ')}`,
    '',
  ].join('\r\n'),
  'utf8'
);

console.log(`Tauri ${accion} (Rust + MSVC locales)\n`);
const r = spawnSync('cmd.exe', ['/d', '/s', '/c', temporal], {
  cwd: root,
  stdio: 'inherit',
  windowsHide: true,
});
rmSync(temporal, { force: true });
if (r.status !== 0) process.exit(r.status ?? 1);

if (accion === 'build') {
  const exe = join(root, 'src-tauri', 'target', 'release', 'cadence.exe');
  console.log(`\nEXE: ${exe}`);
}
