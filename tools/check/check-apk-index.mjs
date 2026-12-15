// Comprueba que el APK lleva el mismo index.html que el del escritorio. El
// APK no se puede abrir aquí, pero su assets/public/index.html es lo que carga
// el WebView, y ese fichero es el que hay que comparar.
import { readFileSync } from 'node:fs';

const apkIndex = readFileSync('android/app/src/main/assets/public/index.html', 'utf8');
const distIndex = readFileSync('index.html', 'utf8');
const wwwIndex = readFileSync('www/index.html', 'utf8');

const iguales = apkIndex === distIndex && distIndex === wwwIndex;
console.log('index.html del APK = index.html del escritorio = www/index.html:', iguales);
console.log('  apk  :', apkIndex.length, 'bytes');
console.log('  dist :', distIndex.length, 'bytes');
for (const marca of ['id="insSiguiente"', 'insSiguientePunto', 'onGuardado']) {
  console.log('  ' + marca + ':', apkIndex.includes(marca));
}
process.exit(iguales ? 0 : 1);
