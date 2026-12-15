// electron/transfer.cjs — pasar las clases del PC al móvil sin cables ni archivos.
//
// El móvil no puede leer la biblioteca del ordenador: en Android cada app vive
// encerrada en su carpeta. La única forma de que las clases viajen solas es que
// el PC las ofrezca por la red local y el móvil las pida.
//
// Aquí se montan dos servidores pequeños:
//
//   · UDP en el puerto 47811. El móvil manda "CADENCE_DISCOVER" a la red y
//     este servidor contesta con el puerto HTTP y un token de la sesión. Así no
//     hay que teclear ninguna dirección IP: los dos aparatos se encuentran.
//
//   · HTTP en el puerto 47812. Sirve la lista de clases y los .cadence. El
//     token viaja en la URL y cambia cada vez que arranca Cadence, para que no
//     pueda leer las clases cualquier otra app de la wifi.
//
// Los archivos se copian a una carpeta temporal (no se sirven desde OPFS porque
// el proceso principal no puede leer OPFS). La página decide cuándo publicar:
// al arrancar y cada vez que se guarda una clase nueva.

const dgram = require('node:dgram');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const PUERTO_DESCUBRIR = 47811;
const PUERTO_HTTP = 47812;
const EXT = '.cadence';

/** @type {{ip:string, puerto:number, token:string, equipo:string, activo:boolean}} */
let estado = { ip: '127.0.0.1', puerto: PUERTO_HTTP, token: '', equipo: os.hostname(), activo: false };
let httpServer = null;
let udpServer = null;
let carpeta = null;
/** Serializa las escrituras del índice para que dos peticiones no se pisen. */
let colaIndice = Promise.resolve();

/** La primera IPv4 de la red local, la que tiene que marcar el móvil. */
function ipLocal() {
  const redes = os.networkInterfaces();
  const candidatas = [];
  for (const lista of Object.values(redes)) {
    for (const red of lista || []) {
      if (red.family !== 'IPv4' || red.internal) continue;
      candidatas.push(red.address);
    }
  }
  // 192.168.x.x y 10.x.x.x son las típicas de casa; se prefieren si existen.
  return candidatas.find((ip) => ip.startsWith('192.168.')) ||
    candidatas.find((ip) => ip.startsWith('10.')) ||
    candidatas.find((ip) => /^172\.(1[6-9]|2\d|3[01])\./.test(ip)) ||
    candidatas[0] || '127.0.0.1';
}

/** Un nombre de archivo sin carpetas y con la extensión que toca. */
function archivoSeguro(nombre) {
  const base = path.basename(String(nombre || '')).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-');
  return base.toLowerCase().endsWith(EXT) ? base : '';
}

/** Deja solo lo que la página tiene permitido publicar. */
function entradaSegura(e) {
  const archivo = archivoSeguro(e?.archivo);
  if (!archivo) return null;
  return {
    archivo,
    id: String(e?.id || ('f' + archivo.replace(/[^a-z0-9]+/gi, '-').toLowerCase())).slice(0, 120),
    nombre: String(e?.nombre || archivo.replace(/\.cadence$/i, '')).slice(0, 120),
    cancion: String(e?.cancion || '').slice(0, 200),
    duracion: Number(e?.duracion) || 0,
    puntos: Number(e?.puntos) || 0,
    fecha: Number(e?.fecha) || 0,
    tamano: Number(e?.tamano) || 0,
    conAudio: !!e?.conAudio,
  };
}

async function leerIndice() {
  try {
    const texto = await fs.promises.readFile(path.join(carpeta, 'indice.json'), 'utf8');
    const datos = JSON.parse(texto);
    return Array.isArray(datos?.entradas) ? datos.entradas : [];
  } catch {
    return [];
  }
}

async function escribirIndice(entradas) {
  const destino = path.join(carpeta, 'indice.json');
  const temporal = destino + '.tmp';
  const datos = {
    app: 'cadence',
    equipo: estado.equipo,
    actualizado: Date.now(),
    entradas,
  };
  await fs.promises.writeFile(temporal, JSON.stringify(datos), 'utf8');
  await fs.promises.rename(temporal, destino);
}

/**
 * Publica la lista de clases del PC.
 * @param {Array} entradas
 * @returns {Promise<{ok:boolean, necesita:string[]}>} archivos que faltan por copiar
 */
async function publicarIndice(entradas) {
  if (!carpeta) return { ok: false, necesita: [] };
  const limpias = (Array.isArray(entradas) ? entradas : []).map(entradaSegura).filter(Boolean);
  // Las que ya no están en el índice no se sirven y tampoco tienen por qué
  // quedarse ocupando espacio en la carpeta temporal.
  const nombres = new Set(limpias.map((e) => e.archivo));
  try {
    for (const f of await fs.promises.readdir(carpeta)) {
      if (!f.toLowerCase().endsWith(EXT) || nombres.has(f)) continue;
      await fs.promises.unlink(path.join(carpeta, f)).catch(() => {});
    }
  } catch { /* la carpeta se crea al arrancar */ }

  colaIndice = colaIndice.then(() => escribirIndice(limpias)).catch(() => {});
  await colaIndice;

  const necesita = [];
  for (const e of limpias) {
    try {
      const st = await fs.promises.stat(path.join(carpeta, e.archivo));
      if (!e.tamano || st.size !== e.tamano) necesita.push(e.archivo);
    } catch {
      necesita.push(e.archivo);
    }
  }
  return { ok: true, necesita };
}

/** Copia un .cadence a la carpeta temporal que sirve el HTTP. */
async function publicarArchivo(nombre, bytes) {
  if (!carpeta) return false;
  const archivo = archivoSeguro(nombre);
  if (!archivo || !bytes) return false;
  const buf = Buffer.isBuffer(bytes)
    ? bytes
    : Buffer.from(bytes.buffer, bytes.byteOffset || 0, bytes.byteLength);
  try {
    await fs.promises.writeFile(path.join(carpeta, archivo), buf);
    return true;
  } catch {
    return false;
  }
}

/** Cabeceras comunes: el móvil viene de otro origen (https://localhost). */
function cabeceras(res, tipo, extra = {}) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', tipo);
  for (const [k, v] of Object.entries(extra)) res.setHeader(k, v);
}

function montarHttp() {
  httpServer = http.createServer(async (req, res) => {
    if (req.method === 'OPTIONS') {
      cabeceras(res, 'text/plain; charset=utf-8');
      res.writeHead(204);
      res.end();
      return;
    }
    if (req.method !== 'GET') {
      cabeceras(res, 'text/plain; charset=utf-8');
      res.writeHead(405);
      res.end('Método no permitido');
      return;
    }
    let url;
    try {
      url = new URL(req.url, `http://${estado.ip}:${PUERTO_HTTP}`);
    } catch {
      res.writeHead(400);
      res.end();
      return;
    }
    // /ping no pide token: devuelve lo mismo que el anuncio UDP. Sirve para
    // cuando el móvil no puede descubrir por UDP (firewall/red) pero sí llega
    // por TCP si el usuario escribe la IP del PC.
    if (url.pathname === '/ping') {
      cabeceras(res, 'application/json; charset=utf-8');
      res.writeHead(200);
      res.end(JSON.stringify({
        app: 'cadence',
        puerto: PUERTO_HTTP,
        token: estado.token,
        equipo: estado.equipo,
      }));
      return;
    }

    if (url.searchParams.get('token') !== estado.token) {
      cabeceras(res, 'text/plain; charset=utf-8');
      res.writeHead(403);
      res.end('Cadence: token incorrecto');
      return;
    }

    if (url.pathname === '/lista') {
      const entradas = await leerIndice();
      cabeceras(res, 'application/json; charset=utf-8');
      res.writeHead(200);
      res.end(JSON.stringify({
        app: 'cadence',
        equipo: estado.equipo,
        version: 1,
        clases: entradas,
      }));
      return;
    }

    if (url.pathname.startsWith('/clase/')) {
      const pedido = decodeURIComponent(url.pathname.slice('/clase/'.length));
      const archivo = archivoSeguro(pedido);
      const entradas = await leerIndice();
      const entrada = entradas.find((e) => e.archivo === archivo);
      if (!entrada) {
        cabeceras(res, 'text/plain; charset=utf-8');
        res.writeHead(404);
        res.end('Esa clase ya no está en el PC');
        return;
      }
      const ruta = path.join(carpeta, archivo);
      let st;
      try {
        st = await fs.promises.stat(ruta);
      } catch {
        cabeceras(res, 'text/plain; charset=utf-8');
        res.writeHead(404);
        res.end('Falta el archivo de la clase');
        return;
      }
      cabeceras(res, 'application/octet-stream', {
        'Content-Length': String(st.size),
        'Content-Disposition': `attachment; filename="${archivo.replace(/"/g, '')}"`,
      });
      res.writeHead(200);
      const flujo = fs.createReadStream(ruta);
      flujo.on('error', () => { try { res.destroy(); } catch { /* ya cerrado */ } });
      flujo.pipe(res);
      return;
    }

    cabeceras(res, 'text/plain; charset=utf-8');
    res.writeHead(404);
    res.end('Cadence');
  });
  httpServer.on('error', (err) => {
    // Lo normal es que el puerto esté ocupado por otra copia de Cadence. No es
    // motivo para impedir que la app arranque: simplemente no se comparte.
    console.warn('Cadence: no se pudo abrir el puerto de compartir:', err.message);
    estado.activo = false;
  });
  httpServer.listen(PUERTO_HTTP, '0.0.0.0', () => {
    console.log(`Cadence: compartiendo clases en http://${estado.ip}:${PUERTO_HTTP} (descubrimiento UDP ${PUERTO_DESCUBRIR})`);
  });
}

function montarUdp() {
  udpServer = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  udpServer.on('message', (msg, rinfo) => {
    if (!/CADENCE_DISCOVER/i.test(msg.toString('utf8'))) return;
    const respuesta = Buffer.from(JSON.stringify({
      app: 'cadence',
      puerto: PUERTO_HTTP,
      token: estado.token,
      equipo: estado.equipo,
    }), 'utf8');
    udpServer.send(respuesta, rinfo.port, rinfo.address, () => {});
  });
  udpServer.on('error', (err) => {
    console.warn('Cadence: no se pudo escuchar en la red local:', err.message);
  });
  udpServer.bind(PUERTO_DESCUBRIR, '0.0.0.0', () => {
    console.log(`Cadence: escuchando descubrimiento UDP en ${PUERTO_DESCUBRIR}`);
  });
}

/**
 * Arranca el servidor de compartición. Se puede llamar una sola vez.
 * @param {string} baseDir carpeta temporal donde copiar los .cadence
 */
async function arrancar(baseDir) {
  if (httpServer) return estado;
  carpeta = path.join(baseDir, 'cadence-compartir');
  await fs.promises.mkdir(carpeta, { recursive: true });
  estado = {
    ip: ipLocal(),
    puerto: PUERTO_HTTP,
    token: crypto.randomBytes(4).toString('hex').toUpperCase(),
    equipo: os.hostname(),
    activo: true,
  };
  montarHttp();
  montarUdp();
  return estado;
}

/** Lo que hay que enseñarle al usuario si pregunta cómo va la compartición. */
function estadoActual() {
  return { ...estado };
}

module.exports = {
  arrancar,
  publicarIndice,
  publicarArchivo,
  estadoActual,
  PUERTO_DESCUBRIR,
  PUERTO_HTTP,
};
