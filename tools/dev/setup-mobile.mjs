// tools/dev/setup-mobile.mjs — deja el equipo listo para compilar el APK.
//
//   uso: node tools/dev/setup-mobile.mjs
//
// En esta máquina no hay ni JDK ni SDK de Android, y son unos 2,5 GB. Este
// script los descarga y los deja en .tooling/, dentro del proyecto, para que
// otro equipo只要 con Node ejecute lo mismo y getting lo mismo.
//
// Qué instala:
//   · JDK 21 (Temurin)  — lo exige Capacitor 7 / Android Gradle Plugin
//   · command line tools del SDK de Android, más las plataformas que usa el
//     proyecto: build-tools y platform-tools
//
// No compila nada: eso es `npm run android:apk`. Si falta algo, el error de
// Gradle dice exactamente qué falta y se vuelve a ejecutar este script.

import { mkdir, rm, writeFile, chmod, readdir, access } from 'node:fs/promises';
import { constants } from 'node:fs';
import { execFile, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const tooling = join(root, '.tooling');
const jdkDir = join(tooling, 'jdk');
const sdkDir = join(tooling, 'android-sdk');

/** Versiones que se usan. El JDK se resuelve contra la API de Adoptium. */
const JDK_MAJOR = '21';
const CMDLINE_TOOLS_VERSION = '11076708';
/** Paquetes del SDK que hacen falta para compilar y firmar un APK. */
const SDK_PACKAGES = ['platform-tools', 'platforms;android-36', 'build-tools;36.0.0'];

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
    const pct = total ? Math.floor((recibido / total) * 100) : 0;
    if (pct >= ultimo + 10) {
      ultimo = pct - (pct % 10);
      console.log(`    ${pct} % (${(recibido / 1048576).toFixed(0)} MB)`);
    }
  }
  await writeFile(destino, Buffer.concat(trozos));
  return destino;
}

/* ------------------------------------------------------------------ */
/* JDK                                                                 */
/* ------------------------------------------------------------------ */

async function instalarJDK() {
  if (await existe(join(jdkDir, 'bin', 'java.exe'))) {
    console.log('JDK: ya instalado');
    return jdkDir;
  }
  console.log(`JDK ${JDK_MAJOR} (Temurin)`);
  // La URL se resuelve contra la API en vez de fijarla a mano: escribir un
  // número de versión que no existe fue justo el fallo que motivó este cambio.
  const api = `https://api.adoptium.net/v3/assets/latest/${JDK_MAJOR}/hotspot`
    + '?architecture=x64&image_type=jdk&os=windows&vendor=eclipse';
  const lista = await (await fetch(api)).json();
  if (!lista.length) throw new Error('Adoptium no devuelve ninguna build para el JDK ' + JDK_MAJOR);
  const pkg = lista[0].binary.package;
  console.log(`  versión resuelta: ${lista[0].version.semver}`);
  const zip = join(tooling, 'jdk.zip');
  await mkdir(tooling, { recursive: true });
  await bajar(pkg.link, zip, 'JDK');
  // El zip trae un directorio con el número de versión: se renombra a jdk/ para
  // que el path no dependa de la versión concreta.
  await rm(jdkDir, { recursive: true, force: true });
  await run('powershell', [
    '-NoProfile', '-Command',
    `Expand-Archive -LiteralPath '${zip}' -DestinationPath '${tooling}\\jdk-tmp' -Force`,
  ], { maxBuffer: 1024 * 1024 * 32 });
  const [primero] = await readdir(join(tooling, 'jdk-tmp'));
  await run('powershell', [
    '-NoProfile', '-Command',
    `Move-Item -LiteralPath '${join(tooling, 'jdk-tmp', primero)}' -Destination '${jdkDir}'`,
  ]);
  await rm(join(tooling, 'jdk-tmp'), { recursive: true, force: true });
  await rm(zip, { force: true });
  console.log(`JDK instalado en ${jdkDir}`);
  return jdkDir;
}

/* ------------------------------------------------------------------ */
/* SDK de Android                                                       */
/* ------------------------------------------------------------------ */

async function instalarSDK(java) {
  const sdkmanager = join(sdkDir, 'cmdline-tools', 'latest', 'bin', 'sdkmanager.bat');
  if (await existe(sdkmanager)) {
    console.log('SDK de Android: ya instalado');
  } else {
    console.log('SDK de Android (command line tools)');
    const zip = join(tooling, 'cmdline-tools.zip');
    await mkdir(tooling, { recursive: true });
    await bajar(
      `https://dl.google.com/android/repository/commandlinetools-win-${CMDLINE_TOOLS_VERSION}_latest.zip`,
      zip,
      'command line tools'
    );
    // El SDK exige la ruta exacta <sdk>/cmdline-tools/latest. El zip trae un
    // directorio cmdline-tools: se descomprime en <sdk>/cmdline-tools y ese
    // interior se renombra a latest. Si `latest` ya existe, el resultado queda
    // anidado (latest/cmdline-tools) y sdkmanager no aparece donde se espera.
    const raiz = join(sdkDir, 'cmdline-tools');
    await rm(raiz, { recursive: true, force: true });
    await mkdir(raiz, { recursive: true });
    await run('powershell', [
      '-NoProfile', '-Command',
      `Expand-Archive -LiteralPath '${zip}' -DestinationPath '${raiz}' -Force; ` +
      `Move-Item -LiteralPath '${raiz}\\cmdline-tools' -Destination '${join(raiz, 'latest')}'`,
    ], { maxBuffer: 1024 * 1024 * 32 });
    await rm(zip, { force: true });
    if (!(await existe(sdkmanager))) {
      throw new Error('sdkmanager no está donde debe: ' + sdkmanager);
    }
    console.log('command line tools instalados');
  }

  console.log('Paquetes del SDK');
  const entorno = {
    ...process.env,
    JAVA_HOME: java,
    ANDROID_HOME: sdkDir,
    ANDROID_SDK_ROOT: sdkDir,
    PATH: `${java}\\bin;${sdkDir}\\cmdline-tools\\latest\\bin;${process.env.PATH}`,
  };

  /**
   * Lanza sdkmanager. Se usa spawn y no execFile porque hay que poder escribir
   * en su entrada estándar: `sdkmanager --licenses` pregunta "¿aceptas? [y/N]"
   * por cada licencia y, sin respuesta, se queda esperando para siempre.
   *
   * @param {string[]} args
   * @param {boolean} answering si es true, contesta "y" a lo que pregunte
   * @param {number} ms tiempo máximo antes de darlo por colgado
   */
  function correrSdkmanager(args, answering = false, ms = 30 * 60 * 1000) {
    return new Promise((resolve, reject) => {
      const hijo = spawn(sdkmanager, args, {
        env: entorno,
        shell: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      let salida = '';
      const timer = setTimeout(() => {
        hijo.kill();
        reject(new Error('sdkmanager se ha quedado colgado: ' + args.join(' ')));
      }, ms);
      const acumular = (b) => { salida += b; };
      hijo.stdout.on('data', acumular);
      hijo.stderr.on('data', acumular);
      if (answering) hijo.stdin.write('y\n'.repeat(200));
      hijo.on('error', (e) => { clearTimeout(timer); reject(e); });
      hijo.on('close', (code) => {
        clearTimeout(timer);
        if (code === 0) resolve(salida);
        else reject(new Error(`sdkmanager terminó con código ${code}\n${salida.slice(-1500)}`));
      });
    });
  }

  // Las licencias de Google se aceptan aquí, una vez, por escrito. Sin este paso
  // la instalación de paquetes falla con "You have not accepted the license".
  await correrSdkmanager(['--sdk_root=' + sdkDir, '--licenses'], true, 5 * 60 * 1000)
    .then(() => console.log('  licencias aceptadas'))
    .catch((e) => console.log('  (licencias: ' + e.message.split('\n')[0] + ')'));

  for (const pkg of SDK_PACKAGES) {
    console.log(`  · ${pkg}`);
    await correrSdkmanager(['--sdk_root=' + sdkDir, pkg]);
  }
  return sdkDir;
}

/* ------------------------------------------------------------------ */

const java = await instalarJDK();
const sdk = await instalarSDK(java);

// Se escribe un .env para que Gradle encuentre el SDK sin configurar variables
// a mano en el equipo.
await writeFile(
  join(root, 'android', 'local.properties'),
  `sdk.dir=${sdkDir.replace(/\\/g, '\\\\')}\n`,
  'utf8'
).catch(() => console.log('aún no existe android/ (se crea con `npm run android:add`)'));

console.log(`
Equipo listo.

  JAVA_HOME=${java}
  ANDROID_HOME=${sdk}

Para compilar el APK:  npm run android:apk
`);