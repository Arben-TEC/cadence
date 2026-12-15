// tools/check/verify-firma.mjs — comprueba si el instalador y el portable van firmados.
//
// Sin firma, Windows muestra «Editor desconocido» al abrir el .exe y muchos
// clientes no se atreven a continuar. Este script no firma nada: dice si lo que
// hay en dist/ está firmado y por quién, para no tener que comprobarlo a mano.
//
//   node tools/check/verify-firma.mjs            # informa y sale con 0 siempre
//   node tools/check/verify-firma.mjs --exigir   # sale con 1 si algo va sin firmar
//
// Para firmar hace falta un certificado de firma de código (ver README, sección
// «Publicar»): con CSC_LINK y CSC_KEY_PASSWORD en el entorno, electron-builder
// firma solo al compilar.
import { readdirSync, existsSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIST = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'dist');
const exigir = process.argv.includes('--exigir');

/** El instalador que hay que publicar: los .exe de primer nivel de dist/. */
function instaladores() {
  if (!existsSync(DIST)) return [];
  return readdirSync(DIST)
    .filter((n) => n.toLowerCase().endsWith('.exe'))
    .filter((n) => !n.includes('uninstaller'))
    .map((n) => join(DIST, n));
}

/** Lo que Windows dice de la firma de un fichero. */
function firma(ruta) {
  const ps = `$s = Get-AuthenticodeSignature -LiteralPath '${ruta.replace(/'/g, "''")}'; ` +
    `[pscustomobject]@{ Estado = $s.Status.ToString(); Firmante = $s.SignerCertificate.Subject; ` +
    `Emisor = $s.SignerCertificate.Issuer; Valido = $s.SignerCertificate.NotAfter } | ConvertTo-Json`;
  try {
    const salida = execFileSync('powershell', ['-NoProfile', '-Command', ps], { encoding: 'utf8' });
    return JSON.parse(salida);
  } catch (err) {
    return { Estado: 'ERROR', Firmante: (err?.message || '').slice(0, 80) };
  }
}

const ficheros = instaladores();
if (!ficheros.length) {
  console.log('verify-firma: no hay ningún .exe en dist/. Compila antes con `npm run dist`.');
  process.exit(exigir ? 1 : 0);
}

console.log('verify-firma: firma de los ficheros de dist/\n');
let sinFirmar = 0;
for (const ruta of ficheros) {
  const mb = (statSync(ruta).size / 1048576).toFixed(1);
  const f = firma(ruta);
  const nombre = ruta.split(/[\\/]/).pop();
  const firmado = f.Estado === 'Valid' || f.Estado === 'Válido';
  if (!firmado) sinFirmar++;
  console.log(`  ${firmado ? 'ok  ' : 'FALTA'} ${nombre} (${mb} MB) → ${f.Estado}`);
  if (f.Firmante) {
    console.log(`         firmante: ${f.Firmante}`);
    console.log(`         emisor:   ${f.Emisor}`);
    console.log(`         caduca:   ${f.Valido ? new Date(f.Valido).toLocaleDateString('es-ES') : '?'}`);
  }
}

console.log('');
if (sinFirmar) {
  console.log(`${sinFirmar} de ${ficheros.length} sin firmar.`);
  console.log('Windows mostrará «Editor desconocido» y algunos clientes no instalarán.');
  console.log('Firmar: compra un certificado de firma de código y compila con');
  console.log('  set CSC_LINK=C:\\ruta\\certificado.pfx');
  console.log('  set CSC_KEY_PASSWORD=****');
  console.log('  npm run dist');
  console.log('Los detalles están en el README, sección «Publicar».');
} else {
  console.log(`Los ${ficheros.length} ficheros están firmados.`);
}
process.exit(exigir && sinFirmar ? 1 : 0);