# Changelog

## 1.1.0

- Corregida la cadencia sugerida al editar puntos cuando hay BPM detectado.
- El reloj de pantalla completa sigue el audio hasta el final y libera el wake lock.
- La descripciÃ³n de la clase viaja en JSON y `.cadence`, y se restaura al abrir.
- Si el localStorage tiene JSON corrupto, se recupera la copia de IndexedDB.
- Electron: CSP con hash del script, rutas de vÃ­deo autorizadas y errores visibles al arrancar.
- El deshacer/rehacer se guarda y vuelve a estar disponible al recargar.
- CI en GitHub Actions: tests, build, smoke en Chrome (con cachÃ©) y comparaciÃ³n visual.
- Arreglado el bloqueo de los botones en el ejecutable: el hash CSP se calculaba con CRLF y Chrome lo rechazaba; ahora se normaliza como hace el navegador. El CI verifica ya el `.exe` empaquetado.
- Portable actualizable (carpeta configurable, por defecto `<Escritorio>\Cadence-Portable` mediante `CADENCE_PORTABLE`): se abre sin instalador, guarda sus datos en `datos\` y se actualiza con `Actualizar.cmd` o `npm run portable:update`.
- Las herramientas de `tools/` se agrupan en `android/`, `build/`, `check/` y `dev/`; los comandos de npm no cambian.
- `.editorconfig`, `npm run check` y limpieza de BOM dentro del build.
- Smoke test ajustado a los textos reales de la portada y de la cadencia, y pruebas de la descripciÃ³n en el `.cadence` y del historial tras recargar.

## 1.0.0

- Primera versiÃ³n: editor de intensidad, exportaciÃ³n PNG/MP4, biblioteca de clases y apps de escritorio y Android.

