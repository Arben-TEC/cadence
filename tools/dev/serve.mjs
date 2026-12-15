// tools/dev/serve.mjs — servidor estático mínimo, sin dependencias (opcional).
// Útil si prefieres trabajar con http:// en lugar de abrir el archivo directamente.
//   uso: node tools/dev/serve.mjs [puerto]
//
// También se puede usar como módulo (el smoke lo arranca para probar la
// página de desarrollo, que carga los módulos sueltos y no funciona con
// file:// porque los módulos ES están bloqueados por CORS).
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join, extname, normalize } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

export function createStaticServer() {
  return createServer(async (req, res) => {
    try {
      let rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (rel === '/') rel = '/index.html';
      const file = join(root, normalize(rel).replace(/^(\.\.[/\\])+/, ''));
      if (!file.startsWith(root)) throw new Error('fuera de raíz');
      const s = await stat(file);
      if (s.isDirectory()) throw new Error('directorio');
      const body = await readFile(file);
      res.writeHead(200, {
        'content-type': TYPES[extname(file)] || 'application/octet-stream',
        'content-length': body.length,
        'cache-control': 'no-cache',
      });
      res.end(body);
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('404');
    }
  });
}

/**
 * Arranca el servidor estático.
 * @param {number} [puerto] 0 = uno libre
 * @returns {Promise<{url:string, cerrar:()=>Promise<void>}>}
 */
export function startServer(puerto = 0) {
  const server = createStaticServer();
  return new Promise((resolve) => {
    server.listen(puerto, '127.0.0.1', () => {
      const p = server.address().port;
      resolve({
        url: `http://127.0.0.1:${p}`,
        cerrar: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

// Solo se arranca desde la línea de órdenes: como módulo, quien lo llama decide.
if (process.argv[1] && process.argv[1].endsWith('serve.mjs')) {
  const port = Number(process.argv[2]) || 5173;
  startServer(port).then(({ url }) => {
    console.log(`Cadence · ${url}/  (Ctrl+C para salir)`);
    console.log('Para la versión simple: abre index.html directamente en el navegador.');
  });
}

