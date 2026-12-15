# DESIGN.md — Cadence (Arben-Tec)

Sistema de diseño, arquitectura de pantallas, movimiento y sonido de interfaz para **Cadence**, herramienta de escritorio y móvil para el diseño y proyección de clases de ciclo indoor.

---

## 1. Auditoría de partida (problemas resueltos)

1. **Conflictos cromáticos**: coexistían el verde terminal (`#33ff66`) en logo, cursor de reproducción, onda de energía y texto de tooltip con el naranja de marca en botones y acentos.
2. **Portada**: el isotipo rotaba sin fin con halo difuso (`drop-shadow`), el título tenía reflejo especular (`::after` invertido con degradado), un rótulo de estilo terminal (`Arben-Tec//Project Cadence`) y cuatro botones sin jerarquía visual clara.
3. **Editor y barra de herramientas**: ~25 controles repartidos sin jerarquía, cuatro botones con relleno de acento compitiendo entre sí (`Cargar MP3`, `Pantalla completa`, `Exportar PNG`, `Exportar MP4`), etiquetas en monoespaciada minúscula tipo consola, acción destructiva (`Vaciar`) mezclada con controles normales, y campos del punto (`Nota` y `Cadencia`) incrustados en la barra en lugar de vivir en un inspector contextual.
4. **Gráfica**: franjas de zona demasiado oscuras (`alpha: 0.05`) para leerse de un vistazo, líneas discontinuas en ambos ejes, ausencia de regla superior `mm:ss`, cursor verde en lugar de blanco hueso, bloque rojo sólido en la tira de silencio (`_drawEnergia`), y falta de los tres puntos de referencia en reproducción (*tú*, *destino*, *fin de bloque*).
5. **Mis clases**: dos `</div>` huérfanos en `index.template.html` rompían el contenedor; doble icono de lupa (`#bibBuscar` + `#bibBuscaRow`); sin selector de vista ni acciones rápidas por tarjeta; estado vacío desplazado al final.
6. **Tipografía y emojis**: uso de `Segoe UI` / `system-ui` y caracteres Unicode/emojis (`▶`, `⏮`, `⏭`, `↶`, `↷`, `♫`, `⋯`) en lugar de un set SVG único y tipografía editorial deportiva incrustada en local.

---

## 2. Tokens de diseño

### 2.1 Paleta (tema oscuro mate por defecto; tokens preparados para `[data-theme="light"]`)

| Token | Oscuro (defecto) | Uso |
|---|---|---|
| `--color-bg` | `#131211` | Lienzo base y fondos hundidos |
| `--color-surface` | `#1B1A18` | Cabecera, barras, tarjetas, inspector |
| `--color-surface-hover` | `#232220` | Hover de controles e ítems |
| `--color-surface-raised` | `#2C2A27` | Diálogos, menús desplegables, popovers |
| `--color-border` | `rgba(255, 255, 255, 0.08)` | Bordes estructurales de 1 px |
| `--color-border-strong` | `rgba(255, 255, 255, 0.16)` | Bordes activos y separadores de énfasis |
| `--color-text` | `#ECE8E1` | Texto principal |
| `--color-text-dim` | `#9C968C` | Texto secundario y etiquetas |
| `--color-text-faint` | `#6D6860` | Metadatos terciarios y ayudas |
| `--color-accent` | `#33C46E` | **Único acento**: acción principal por pantalla, foco y selección |
| `--color-accent-on` | `#131211` | Texto sobre `--color-accent` (contraste > 7:1) |
| `--color-playhead` | `#ECE8E1` | Cursor de reproducción (blanco hueso) |

### 2.2 Zonas de intensidad (solo para datos: gráfica, leyenda, miniaturas, vídeo)

Definidas en paralelo en `src/utils.js` (`ZONES`) y `src/styles.css` (`--z1`..`--z5`), validadas por `build-single.mjs`:

| Zona | Rango | Color | Descripción |
|---|---|---|---|
| `Z1` Calor | `0–20 %` | `#4C7FB8` | Azul medio apagado (calentamiento / vuelta a la calma) |
| `Z2` Fácil | `20–40 %` | `#4F9F6D` | Verde apagado (rodaje suave) |
| `Z3` Ritmo | `40–60 %` | `#D4A93C` | Amarillo ocre (ritmo sostenido) |
| `Z4` Intenso | `60–80 %` | `#E0652A` | Naranja rojizo (distinto del verde `#33C46E` de marca) |
| `Z5` Máximo | `80–100 %` | `#C23B32` | Rojo carmesí apagado (esfuerzo máximo) |

### 2.3 Tipografía (OFL, incrustada en `src/fonts/fonts.css` en base64 woff2, cero CDN)

- **Display / Títulos / Cifras grandes / Zonas**: `Barlow Condensed` (600, 700, 800).
- **Interfaz**: `IBM Plex Sans` (400, 500, 600, 700).
- **Cifras tabulares**: `font-variant-numeric: tabular-nums` en relojes, BPM, %, cadencia, estadísticas y ejes.

### 2.4 Geometría y espaciado

- Rejilla base de **4 / 8 px**.
- Radios consistentes de **4 px** (`--radius: 4px`, `--radius-sm: 4px`, `--radius-lg: 6px`).
- Bordes planos de **1 px**; sombras reservadas exclusivamente a menús flotantes y `<dialog>`.
- Alturas uniformes: cabecera `48px`, barra de edición `40px`, controles estándar `32px`, botones de portada/modal `36px`.

---

## 3. Marca e iconografía

- **Isotipo Arben-Tec / Cadence**: bicicleta de trazo grueso (dos ruedas, cuadro, sillín y manillar), SVG plano monocromo (`currentColor` / `#33C46E`) sin resplandor, rotación continua ni reflejo.
- **Set de iconos SVG único**: `viewBox="0 0 24 24"`, `fill="none"`, `stroke="currentColor"`, `stroke-width="1.8"`, `stroke-linecap="round"`, `stroke-linejoin="round"`. Cero emojis en controles o cabeceras.

---

## 4. Mapa de pantallas

1. **Portada (`#introOverlay`)**:
   - Perfil fino animado (trazo de montaña que se dibuja una sola vez al abrir en ≤1,2 s; saltable con cualquier tecla).
   - Marca + palabra `CADENCE` con degradado sutil (hueso → verde) y halo radial de marca muy tenue en el fondo.
   - **Acción principal única**: si hay clase en curso, tarjeta «Continuar» con miniatura SVG/canvas del perfil, nombre, duración y última edición; si no hay clase previa, «Nueva gráfica» es la acción principal.
   - Acciones secundarias debajo: `Nueva gráfica` (si hay «Continuar»), `Cargar gráfica`, `Mis clases`.
   - Pie sobrio: `Arben-Tec · v1.1.0 · Local sin nube`.
2. **Editor**:
   - **Cabecera (`48px`)**: volver a portada, marca pequeña, nombre de clase editable, estado (`✓ Guardado` / `Sin guardar`), chip de canción (`título · duración · BPM`), botón `Mis clases`, **un único botón principal `Exportar`** (menú desplegable: PNG, MP4, JSON, `.cadence`) y botón `Más` (Resumen, Historial, Preferencias, Abrir clase).
   - **Barra de edición (`40px`)**: segmentados `Montaña | Bloques` y `Añadir | Navegar`, selector de `Ajuste` con icono de imán + selector de compás, Deshacer/Rehacer, `Suavizar`, `Borrar punto`, menú `Música y plantillas` (`Cargar MP3`, `Ejemplo`, `Perfil auto`, `Plantillas`), menú destructivo (`Vaciar gráfica` con confirmación) y zoom (`-`, `Ajustar`, `+`). Cuando el lienzo está vacío sin audio, un botón grande centrado `Cargar MP3` invita a empezar.
   - **Gráfica**:
     - Columna izquierda: nombre de zona + rango `%` y escala Y (`0..100`).
     - Regla de tiempo `mm:ss` en el borde superior (con marcas de compás cuando hay ajuste musical).
     - Franjas de zona planas y legibles (`alpha: 0.10–0.14`) con líneas de frontera sutiles continuas.
     - Línea de perfil nítida de `2.5 px` coloreada por zona.
     - Nodos pequeños que crecen al pasar el ratón y se rellenan al seleccionarse.
     - Cursor de reproducción blanco hueso (`#ECE8E1`) con tooltip `mm:ss · %`.
     - Durante reproducción / inspección: tres puntos de referencia — **verde (`#33C46E`)** = posición actual («tú»), **azul (`#4C7FB8`)** = próximo cambio («destino»), **negro (`#131211` con aro `#ECE8E1`)** = fin de bloque/sesión.
   - **Bajo la gráfica**: carril de energía del audio en gris cálido neutro (sin bloques rojos opacos; huecos de silencio señalados de forma sutil) + minimapa con ventana arrastrable.
   - **Inspector derecho colapsable (`280px`)**:
     - Con punto seleccionado: tiempo, intensidad `%`, zona automática, cadencia (`rpm`), resistencia (`Baja`, `Media-baja`, `Media`, `Media-alta`, `Alta`), nota y botón `Borrar punto`.
     - Sin selección: resumen en vivo de la clase (duración, intensidad media, puntos y tiempo por zona en barras).
   - **Barra de transporte inferior**: anterior `-10s` / reproducir-pausa / siguiente `+10s`, lectura `actual / total`, BPM en vivo + ajuste manual y acceso rápido a `Pantalla completa`.
3. **Pantalla completa / Modo instructor (`#instr`)**:
   - Contraste máximo para proyección a 10 m, gráfica a pantalla completa sin cromo, cursor oculto tras 3 s sin mover el ratón.
   - Barra superior de datos: `ZONA (%)`, `CADENCIA (rpm)`, `RESISTENCIA`, `CAMBIO` (cuenta atrás al próximo cambio de método) y `DESCANSO` (cuenta atrás al siguiente descanso o fin de bloque).
   - Tiempos abajo: transcurrido a la izquierda y total a la derecha.
4. **Mis clases (`#bibScreen`)**:
   - Cabecera integrada con buscador único, selector de orden (`Recientes`, `A-Z`, `Duración`), botón `Elegir carpeta…` y conmutador de vista (`Cuadrícula | Lista`).
   - Tarjetas con miniatura de la montaña en colores de zona, nombre, canción, duración, fecha y acciones rápidas al pasar el ratón o enfocar (`Abrir`, `Duplicar`, `Exportar`, `Borrar` con confirmación).
   - Estado vacío centrado con ilustración de perfil y botón principal `Nueva gráfica`.

---

## 5. Movimiento y sonido

### 5.1 Movimiento (solo `transform` y `opacity`, respeta `prefers-reduced-motion` y preferencia de usuario)
- Apertura de portada: trazo del perfil en `≤1,2 s` una sola vez al arrancar; cualquier tecla lo completa.
- Cambio de pantalla: `200–240 ms` (`opacity` + `translateY(8px)`).
- Gráfica: nuevo punto `scale(0 → 1)` en `140 ms`, asentamiento al soltar en `120 ms`, resaltado de zona al cruzar umbral, marca magnética en ajuste a compás.

### 5.2 Sonido de interfaz (Web Audio API puro, bus separado con ducking, < −20 dBFS, timbre seno/triángulo filtrado)
- Conmutadores (`clic` breve `45 ms`), añadir punto (`tic` `60 ms`), ajuste a pulso (`80 ms`) y compás (`110 ms` más grave), arrastre de punto (tono suave limitado a ≤1 cada `65 ms`), borrar (`130 ms` descendente), guardar (2 notas ascendentes `180 ms`), exportación terminada (arpegio de 3 notas `420 ms`), error (2 notas graves descendentes `220 ms`).
- Nunca entra en la mezcla de exportación MP4 ni en el análisis de BPM.
- Mientras suena el audio de la clase solo suenan guardar, exportación y error (atenuados), nunca los tics de arrastre.
- Preferencias configurables: sonidos ON/OFF, volumen, reducir movimiento y metrónomo (OFF por defecto).
