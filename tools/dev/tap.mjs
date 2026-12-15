// Captura la pantalla del móvil y ejecuta un toque. node tools/dev/tap.mjs <x> <y> [nombre]
// Las coordenadas se dan en el ancho real del móvil (1080 en un OnePlus 10T).
import { execFile } from 'node:child_process';
import { writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const ADB = join(root, '.tooling', 'android-sdk', 'platform-tools', 'adb.exe');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const [x, y, nombre = 'tap'] = process.argv.slice(2);
if (x && y) {
  await run(ADB, ['shell', 'input', 'tap', String(x), String(y)]);
  await sleep(2500);
}
const { stdout } = await run(ADB, ['exec-out', 'screencap', '-p'], { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024 });
await mkdir(join(root, 'dist', 'movil'), { recursive: true });
const destino = join(root, 'dist', 'movil', `${nombre}.png`);
await writeFile(destino, stdout);
console.log(destino.replace(root + '\\', ''), stdout.length, 'bytes');