// tools/build/quita-bom.mjs — quita la marca de orden de bytes (BOM) de los ficheros.
//
//   uso: node tools/build/quita-bom.mjs
//
// PowerShell 5.1 escribe con BOM cuando guarda un fichero con -Encoding UTF8.
// En un módulo JavaScript estorba: al concatenar los módulos en el bundle, el
// BOM queda en medio del fichero y rompe el código.

import { readFile, writeFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const dirs = ['src', 'tools', 'tests'];

for (const d of dirs) {
  for (const f of await readdir(join(root, d))) {
    if (!/\.(js|mjs|html|css)$/.test(f)) continue;
    const ruta = join(root, d, f);
    const buf = await readFile(ruta);
    if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
      await writeFile(ruta, buf.subarray(3));
      console.log(`  ${d}/${f}: BOM quitado`);
    }
  }
}
