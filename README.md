# Cadence
> **BETA** — Diseña la montaña de intensidad de tus clases de spinning sobre tu propia música. Alternativa local y sin suscripciones a Best Cycling: 100% offline, tu música, tus clases.

![Cadence — editor de montaña de intensidad](docs/screenshot.png)
**Arben-Tec // Project Cadence.** AplicaciÃ³n web (un solo `index.html`, sin backend
ni dependencias) para diseÃ±ar la "montaÃ±a" de intensidad de una clase de spinning
sobre una canciÃ³n/mix de ~45 minutos. Funciona **abriendo `index.html` con doble
clic** (file://) o desde un servidor local.

**No necesita internet para nada.** EstÃ¡ comprobado sobre el fichero construido:
la Ãºnica URL que aparece es el *namespace* de SVG (que no es una peticiÃ³n) y no
hay ni un `fetch`, ni CDN, ni fuentes web. Todo es local: el audio sale del
fichero que elige el usuario y la clase se mueve en un `.cadence` (ver
[mÃ¡s abajo](#la-clase-en-un-solo-fichero-cadence)). Se puede preparar una clase en
el aviÃ³n y darla sin cobertura.

## Novedades de la 1.1

Lo que se ha aÃ±adido en esta versiÃ³n, para saber por dÃ³nde empezar:

- **Perfil automÃ¡tico desde la mÃºsica** (botÃ³n **Auto**): la montaÃ±a se genera
  analizando el MP3 que ya has cargado. Donde entra el drop, sube; donde se
  calma, baja; los huecos de silencio se ponen a nivel bajo. Es la clase
  diseÃ±ada **encima del mix**, no sobre un lienzo en blanco.
- **Historial de clases** (botÃ³n **Historial**): la carga de trabajo del
  instructor. Al terminar la mÃºsica, la clase se apunta sola; el panel enseÃ±a
  minutos, TSS, calorÃ­as, la racha de dÃ­as y las Ãºltimas 8 semanas.
- **Intervalos a medida**: plantillas de trabajo/recuperaciÃ³n con los segundos,
  las repeticiones y la intensidad que se elijan. La duraciÃ³n se calcula sola.
- **El FTP en el resumen**: con tu FTP en vatios, la intensidad se lee como
  porcentaje del FTP ("esta clase es el 62 % de mi FTP"), con sus KPIs y sus
  watios medios.
- **Avisos flotantes**: lo importante ya no se esconde en la lÃ­nea del pie. Y los
  errores que se escapaban en silencio ahora se ven.
- **MÃ¡s sÃ³lido**: el proyecto se guarda en dos sitios (localStorage e IndexedDB),
  las cargas de MP3 que se pisan ya no se mezclan, la ventana del programa
  avisa si se cuelga, el APK pide mÃ¡s memoria para exportar vÃ­deos largos y el
  `.cadence` se abre con doble clic desde el Explorador de archivos.
- **EstÃ©tica**: una capa de diseÃ±o nueva (escala de radios y sombras, superficies
  con relieve, movimiento suave, foco visible en todo lo pulsable y respeto por
  Â«reducir movimientoÂ»), mÃ¡s los paneles nuevos de historial y de perfil
  automÃ¡tico.

La marca estÃ¡ en `brand/`: isotipo, paleta, tipografÃ­as y reglas de codename. La
portada (`#introOverlay`) usa la identidad Arben-Tec; el resto de la app mantiene el
tema "velÃ³dromo" para que la grÃ¡fica se lea igual de bien. **Solo se aceptan MP3**
(ver mÃ¡s abajo).

## EjecuciÃ³n

### 0. Preparar el equipo (si no hay Node)

Todo lo que hace falta estÃ¡ **dentro del proyecto**, en `.tooling/`, que no se
versiona. En una mÃ¡quina sin Node se instala con:

```bash
npm run setup:node      # Node LTS en .tooling/node
npm run setup:browser   # el Chrome de puppeteer en .tooling/puppeteer
```

Con el PATH puesto (`call .tooling\node-env.cmd` en Windows) ya vale con
`npm install`, `npm test` y `npm run build`. El JDK y el SDK de Android siguen
el mismo patrÃ³n (`npm run mobile:setup`, en `.tooling/jdk` y
`.tooling/android-sdk`).

> Nada de esto sale del proyecto: ni Node, ni el JDK, ni el SDK, ni el Chrome, ni
> los temporales de las pruebas (van a `.tmp-work/`). La carpeta temporal del
> sistema estÃ¡ en otro disco, asÃ­ que no se usa.

### 1. Directo (recomendado)

Abre `index.html` en cualquier navegador moderno (Chrome/Edge/Firefox/Safari).

- Sin instalar nada.
- Arrastra y suelta tu MP3 (o pulsa **Cargar MP3**), o pulsa **Ejemplo** para
  usar un perfil de 45 min sin audio.
- El proyecto se guarda solo en el `localStorage` del navegador (nombre + puntos,
  nunca el audio).

### 2. Opcional: servidor local (sin dependencias, solo Node)

```bash
npm run dev     # http://localhost:5173
```

### 3. Desarrollar sobre los mÃ³dulos fuente

El cÃ³digo vive en mÃ³dulos en `src/` y se compila a un Ãºnico `index.html`:

```bash
npm run build   # regenera index.html y src/dev.html a partir de src/*.js + src/styles.css
npm test        # 151 pruebas de lÃ³gica (node --test, sin DOM)
```

`src/dev.html` es la misma pÃ¡gina con los mÃ³dulos cargados por separado
(`<script type="module">`), para depurar sin recompilar. **Se genera tambiÃ©n**:
no lo edites a mano, se quedarÃ­a desfasado del template.

> `npm run build` no necesita `npm install` (usa solo Node).

## Control de versiones

Todo el proyecto estÃ¡ en un repositorio de git. Antes de tocar nada:

```bash
git status          # quÃ© hay cambiado
git add -A && git commit -m "quÃ© se ha cambiado y por quÃ©"
git log --oneline   # historial
git diff            # ver el detalle de los cambios sin confirmar
```

Un commit por cambio con sentido (un arreglo, una funciÃ³n nueva), no uno al final
de una tarde entera: asÃ­ `git diff` de dos dÃ­as mÃ¡s tarde sigue siendo legible.

Si la mÃ¡quina no tiene Git, el portable estÃ¡ en el proyecto y la configuraciÃ³n
tambiÃ©n (para no tocar el `.gitconfig` del usuario):

```bash
set GIT_CONFIG_GLOBAL=%CD%\.tooling\gitconfig
.tooling\git\cmd\git.exe status
```

No se versiona lo que se regenera solo: `dist/`, `android/`, `www/`,
`node_modules/` y el SDK de Android (`.tooling/`). Todo eso se vuelve a crear con
`npm run build` y `npm run android:add`.

## Uso

| AcciÃ³n | CÃ³mo |
| --- | --- |
| Tipo de perfil | Selector **MontaÃ±a / Bloques**, junto al modo de interacciÃ³n. **MontaÃ±a** (por defecto): la intensidad interpola entre puntos, asÃ­ que las subidas y bajadas son rampas. **Bloques**: cada punto es un bloque de resistencia constante hasta el siguiente, y el nivel cae en los bordes de zona (0 Â· 20 Â· 40 Â· 60 Â· 80 Â· 100). En modo bloques se puede **crear un bloque arrastrando**: se sujeta el ratÃ³n en la grÃ¡fica y se tira en horizontal; al soltar, aparecen los dos extremos (inicio y fin) al nivel de zona mÃ¡s cercano, ya ajustados a la rejilla, y un bloque con su relleno y su borde mientras se arrastra. Cambiar de un modo a otro **no toca los datos**: es otra forma de leerlos y de ajustarlos. El PNG y el vÃ­deo salen en el modo que estÃ© activo, y el modo se guarda con el proyecto. |
| Cargar MP3 | Arrastrar sobre la ventana o botÃ³n **Cargar MP3**. **Solo se aceptan MP3** (se comprueba por contenido, no por extensiÃ³n). Archivos largos (45 min â‰ˆ 60â€“100 MB) se procesan de forma asÃ­ncrona sin bloquear la UI. |
| AÃ±adir punto | Clic en la grÃ¡fica (modo **AÃ±adir**). |
| Mover punto | Arrastrarlo (X e Y). No puede cruzarse con sus vecinos. |
| Borrar punto | Doble clic, clic derecho o seleccionarlo y **Supr**. |
| Zoom / scroll | Rueda del ratÃ³n (zoom en el cursor), â‡§+rueda (desplazar), trackpad horizontal, o el **minimapa** inferior (arrastrar la ventana azul). Botones **+ âˆ’ Ajustar**. |
| Ajuste de tiempo | **Un solo selector**: Libre / 1 s / 2 s / 5 s / 10 s / Beat / Â½ Beat / 2 Beats / CompÃ¡s. Los puntos caen en esa rejilla. Al elegir un valor musical aparece el selector de **CompÃ¡s** (4/4, 3/4, 6/8, 2/4). El BPM se consulta por tramo, asÃ­ que en una mÃºsica que acelera la rejilla se mueve con ella; si no hay BPM (sin MP3, o cargando) el HUD lo avisa y la rejilla musical no se aplica. Se guarda con el proyecto. |
| **Colocar el punto donde hiciste clic** | Con un ajuste activo, el punto cae en la lÃ­nea de la rejilla, no exactamente donde se pincha: con 10 s puede jumping hasta 5 s, y con el zoom se nota mucho. Por eso: (a) hay pasos finos de **1 s y 2 s**; (b) la **rejilla se ve** en la grÃ¡fica (lÃ­neas verticales donde caerÃ¡n los puntos, cuando hay sitio para distinguirlas); (c) con **MayÃºs** el punto se queda **justo donde hiciste clic**, sin ajustarse; y (d) cuando el punto no cae donde se pinchÃ³, se marca **dÃ³nde se hizo clic** con un cÃ­rculo y una lÃ­nea, y el pie avisa de que se ha ajustado. En modo **Bloques** la intensidad siempre cae en un nivel de zona (es lo que significa ese modo), pero el tiempo sÃ­ se puede dejar exacto con MayÃºs. |
| GuÃ­a inferior (cursor) | El **minimapa** de abajo actÃºa de *cursor*: tocar o arrastrar sobre Ã©l mueve el playhead por toda la canciÃ³n (y la cÃ¡mara lo sigue). Ideal para explorar el mix. |
| Notas de punto | Selecciona un punto y escribe en el campo **Nota** (ej.: "escalada de pie", "llaneo", "bajada"). Se dibuja en pequeÃ±o junto al punto, se guarda en el proyecto y el badge superior indica **"ahora: â€¦"** segÃºn el segmento que toca el cursor. |
| **Cadencia objetivo (rpm)** | La intensidad (0-100) es un abstracto; el instructor piensa en revoluciones por minuto. Cada punto puede llevar la suya: se escribe en el campo **Cadencia** de la barra, o con `Alt`+`â†‘`/`â†“` (de uno en uno, y de cinco en cinco con `â‡§`). Si el punto no lleva ninguna, se usa la que corresponde a su intensidad (70 rpm en Calor, 80 en FÃ¡cil, 88 en Ritmo, 96 en Intenso, 104 en MÃ¡ximo) y el campo lo deja vacÃ­o diciendo cuÃ¡l serÃ­a. La cadencia se mantiene hasta el punto siguiente, como la intensidad, y se ve en la pantalla de reproducciÃ³n (el recuadro "Cadencia" son ahora los rpm que se piden, no el BPM de la canciÃ³n), en el grÃ¡fico (arriba a la izquierda, en verde si la has puesto a mano) y en el resumen. Viaja con la clase en el JSON y en el `.cadence`. |
| Editar con teclado | Selecciona un punto y usa las flechas: â†/â†’ mueven el **tiempo** un ajuste, â†‘/â†“ la **intensidad**. Con `â‡§` el paso es Ã—5. En modo **Bloques**, â†‘/â†“ saltan de nivel de zona en nivel de zona en vez de punto en punto. Los tiempos respetan la rejilla activa (ajuste en segundos o rejilla musical) y el punto nunca puede cruzarse con sus vecinos. |
| Suavizar la montaÃ±a | BotÃ³n **Suavizar** (o tecla `M`): promedia cada punto con sus vecinos manteniendo el orden y el tiempo, y conserva extremos y comentarios. RepÃ­telo para suavizar mÃ¡s; `Ctrl+Z` deshace. |
| Plantillas | BotÃ³n **Plantillas**: genera la montaÃ±a a partir de un perfil tipo (Power Building, Tabata, Endurance, Fartlek, Pyramid, Hills, **Intervalos**, Recovery, Custom). Elige la duraciÃ³n en minutos y, opcionalmente, el BPM para que los tiempos caigan en la rejilla de compÃ¡s. Sustituye los puntos actuales y se deshace con `Ctrl+Z`. Sin MP3 cargado, la duraciÃ³n la fija la propia plantilla. En modo **Bloques** el perfil se lleva a los niveles de zona. |
| **Perfil automÃ¡tico desde la mÃºsica** | BotÃ³n **Auto**: la montaÃ±a se genera **analizando el MP3 que ya has cargado**. Cadence mide la energÃ­a real de la canciÃ³n (la misma tira que sale bajo la grÃ¡fica) y propone un perfil que la sigue: donde entra el drop, sube; donde se calma, baja; y **los huecos de silencio se ponen a nivel bajo**, que es donde cabe un descanso. Se puede ajustar el mÃ­nimo y el mÃ¡ximo de intensidad, la precisiÃ³n (cada cuÃ¡ntos segundos se mira), el suavizado y el contraste (cuÃ¡nto se destacan los picos). El resultado son pocos puntos (solo los cambios que importan) y se ajusta a mano despuÃ©s. Si el audio se estÃ¡ analysing todavÃ­a, el botÃ³n espera a que termine en vez de decir que no hay mÃºsica. Es la diferencia frente a las herramientas que solo ofrecen plantillas fijas: la clase se diseÃ±a **encima del mix**. |
| **Intervalos a medida** | Dentro de **Plantillas â†’ Intervalos** se eligen los segundos de trabajo, los de recuperaciÃ³n, cuÃ¡ntas repeticiones y la intensidad de cada una. La duraciÃ³n de la clase se calcula sola (5 min de calentamiento + las repeticiones + 5 min de vuelta a la calma) y los puntos se llaman solos ("Trabajo 3", "RecuperaciÃ³n"). |
| Resumen de la clase | BotÃ³n **Resumen**: tiempo exacto en cada zona, intensidad **media**, **mediana** y **variaciÃ³n**, **dificultad** (Suave / Moderada / Dura / Extrema), pico, TSS aproximado y calorÃ­as estimadas a partir del peso (se recuerda entre sesiones). El reparto por zonas sigue al perfil activo: en bloques, un tramo de 40 s a 60 cuenta entero en Intenso, mientras que en la misma clase leÃ­da como rampa se repartirÃ­a entre cuatro zonas. Si quedan puntos fuera del audio (pasa al cargar un mix mÃ¡s corto que la montaÃ±a) se avisa y no cuentan en el mÃ¡ximo ni en el recuento. |
| **FTP (% del FTP)** | En el resumen hay un campo **FTP (W)**. Con Ã©l, la intensidad abstracta se lee como lo que el instructor dice en la sala: "esta clase es de media el 62 % de mi FTP". Salen tres KPIs nuevos (**% del FTP**, **TSS con FTP** y **watios medios**) y una nota que lo explica. El FTP se recuerda entre sesiones y viaja con la clase en el JSON y en el `.cadence`. |
| Mis clases | BotÃ³n **Mis clases**: guarda varias clases en el navegador y permite abrirlas, duplicarlas o borrarlas. Cada una conserva sus puntos, notas, ajuste y nombre del MP3 (el audio hay que volver a cargarlo). |
| **Historial de clases** | BotÃ³n **Historial**: el registro de la **carga de trabajo** del instructor. Cuando termina la mÃºsica, la clase se apunta sola (duraciÃ³n, intensidad media, TSS y calorÃ­as); tambiÃ©n se puede apuntar a mano con **Registrar esta clase**. El panel enseÃ±a las clases de esta semana, los minutos hechos, el TSS, las calorÃ­as, la **racha** de dÃ­as seguidos y las **Ãºltimas 8 semanas** en barras. Es lo que guardan las herramientas grandes de indoor y lo que nadie mÃ¡s guarda aquÃ­. Cada entrada se puede borrar, y el historial sobrevive a recargar la pÃ¡gina. |
| Detectar BPM | AutomÃ¡tico al cargar el audio (Web Audio). Se mide **alrededor de cada punto** de la montaÃ±a, no en tramos fijos: un punto se pone justo donde cambia el ritmo o el esfuerzo, asÃ­ que es donde la rejilla tiene que ser correcta, y entre dos puntos no hay nada que colocar. El tempo de cada punto se mantiene hasta el siguiente (el Ãºltimo, hasta el final de la clase) y antes del primer punto no se mide nada. El tempo global de la canciÃ³n se sigue calculando, pero **solo como referencia**: una entrada suave o un minuto de percusiÃ³n sin pulso ya no impiden detectar el tempo de los puntos, y la bÃºsqueda alrededor de cada punto no se va a una octava. Un punto que cae fuera del audio no se mide (no hay nada que medir ahÃ­) y no se cuenta como "sin pulso". El HUD muestra los **BPM del tramo actual** y tambiÃ©n aparecen en el readout del instructor. `__spinning.bpmAt(s)` / `bpmTrack()` dan el valor en cualquier segundo. El detector vive en `src/bpm.js` (`detectarBpm`) y tiene pruebas propias (`tests/bpm.test.mjs`). |
| **Mapa de energÃ­a** | Con un MP3 cargado, bajo la montaÃ±a aparece una tira con la energÃ­a del audio: dÃ³nde suena fuerte y dÃ³nde se calma. Sale de las mismas muestras que usa el detector de BPM, asÃ­ que no cuesta nada mÃ¡s. Los **huecos** (donde no suena nada, o muy flojo) van marcados en rojo: es donde cabe un descanso o un cambio de tema, y donde no hay mÃºsica que sostenga el esfuerzo. Sirve para diseÃ±ar la clase encima del mix en vez de sobre un lienzo en blanco. |
| Monitor arriba | En el vÃ­deo exportado, la opciÃ³n **Monitor arriba** superpone tres tarjetas: **AHORA** (intensidad, zona, BPM y flecha al cambiar), **PRÃ“XIMO CAMBIO EN** (cuenta atrÃ¡s que se pone Ã¡mbar a 10 s y roja parpadeante a 3 s) y **NOTA** (la nota actual y la siguiente). |
| Pantalla completa | BotÃ³n **Pantalla completa** (o `I`): la montaÃ±a a pantalla completa con el audio sonando, en modo "seguir cursor". Arriba hay **cuatro recuadros** como el panel de una bici de indoor: *Intensidad* y *Cadencia*, cada uno con su barra de nivel; *Esfuerzo* (la zona) y *Quedan* (lo que falta de clase). Debajo, una **franja ancha** teÃ±ida con el color de la zona, con la nota del tramo (o Â«PrÃ³ximo cambioÂ»), el nivel siguiente y la **cuenta atrÃ¡s**, que late los Ãºltimos 10 s. Debajo de todo, la montaÃ±a. Los recuadros se ven siempre; los **botones** solo al tocar la pantalla: **volver** (â†, arriba a la izquierda), **saltar al siguiente punto** y **girar** (arriba a la derecha). Se toca la pantalla para pausar o reanudar. En horizontal y en el PC los recuadros pasan a una columna a la izquierda. Usa *wake lock* para que la pantalla no se apague, y en Android pone la actividad en **modo inmersivo**, que es lo Ãºnico que quita de verdad el reloj y la barra de navegaciÃ³n. Atajos: `Espacio`, `â†`/`â†’` (Â±10 s), `N` (siguiente punto), `V` (vista cercana o clase completa), `I` (enseÃ±ar la informaciÃ³n), `Esc` (volver). |
| Girar la pantalla | Solo en el mÃ³vil, con el botÃ³n de la pantalla de reproducciÃ³n (en el navegador no hay nada que girar, asÃ­ que no se muestra). Cicla entre **que manda el mÃ³vil**, **horizontal** y **vertical**, y al salir de la pantalla vuelve a "que manda el mÃ³vil". Es una llamada nativa, porque dentro de una WebView el navegador no puede fijarla. Si el bloqueo de rotaciÃ³n del sistema estÃ¡ activado, Android lo ignora y la pantalla se queda como estÃ©. |
| Guardar clase (`.cadence`) | BotÃ³n **Guardar clase**: mete la montaÃ±a, las notas, la rejilla y el **MP3 tal cual** en un Ãºnico fichero `.cadence` (un ZIP con `proyecto.json` y `audio.mp3`). Es el formato para llevarse la clase a otro sitio. Al abrirlo, la clase se carga y **empieza a sonar sola** a pantalla completa, sin exportar nada y sin internet. Si el ZIP no trae audio, se aplica solo la grÃ¡fica. |
| Saltar | Modo **Navegar** (tecla `B`): clic = ir a ese momento. El minimapa tambiÃ©n salta. |
| ReproducciÃ³n | **â–¶** (Espacio), â†/â†’ (5 s, â‡§ = 30 s). El cursor recorre la grÃ¡fica en sincronÃ­a y el pie muestra la intensidad interpolada. |
| Marcador del cursor | Una **bicicleta pequeÃ±a** avanza rodando sobre la montaÃ±a (con las ruedas girando). Se dibuja tambiÃ©n en el PNG y en los vÃ­deos exportados. |
| Nueva clase | BotÃ³n **Nueva grÃ¡fica** en la portada, o **Mis clases â†’ + Nueva clase**. |
| Exportar PNG | 1920Ã—1080 con tÃ­tulo, duraciÃ³n, marcas cada 5 min y leyenda de zonas. |
| Exportar MP4 | BotÃ³n **Exportar MP4**: el mÃ©todo **RÃ¡pido** (por defecto) codifica con WebCodeces y monta el MP4 con el MP3 original incrustado byte a byte, asÃ­ que una clase de 45 min se exporta en mucho menos que 45 min. El mÃ©todo **Tiempo real** es el respaldo: graba la grÃ¡fica animada con los puntos + la mÃºsica en directo (1 min de clase â‰ˆ 1 min de grabaciÃ³n). Eliges resoluciÃ³n (720p/1080p), fps (30/60) y cÃ¡mara (clase completa o seguir el cursor). Se produce **MP4** (H.264 o VP9 segÃºn el navegador; Opus en el rÃ¡pido de Chrome/Edge) o **WEBM** si no hay codificador de MP4. |
| Exportar / Importar JSON | Proyecto completo (puntos + nombre + ajuste + rejilla) para retomarlo. Sin audio: es la versiÃ³n ligera. |
| Abrir clase | BotÃ³n **Abrir clase**: acepta un `.cadence` (grÃ¡fica + audio, se reproduce solo) o un `.json` (solo la grÃ¡fica). El formato se detecta por los **bytes**, no por la extensiÃ³n, asÃ­ que un fichero con el nombre mal puesto abre igual. |
| Deshacer / Rehacer | Ctrl+Z / Ctrl+Y. |
| Guardado automÃ¡tico | En `localStorage` (clave `spinning.designer.v1`), al editar y antes de cerrar. AdemÃ¡s se guarda una **copia en IndexedDB**: si el navegador bloquea el almacenamiento (modo privado, WebView con cookies bloqueadas, perfil de empresa) o el usuario lo limpia, la clase sigue ahÃ­. Si el almacenamiento estÃ¡ bloqueado del todo, la app lo avisa en vez de perder el trabajo en silencio. |
| Avisos flotantes | Lo importante ya no se esconde en la lÃ­nea del pie (que se pisa con cualquier otra cosa): hay **avisos** arriba a la derecha, con color por tipo (informaciÃ³n, correcto, aviso, error), que se apilan y se van solos. Los errores que se escapean sin aviso (una excepciÃ³n en un manejador) salen tambiÃ©n como aviso, con el detalle en la consola. |

Atajos: `Espacio` play Â· `B` aÃ±adir/navegar Â· `Supr` borrar Â· `â† â†’ â†‘ â†“` editar el punto
seleccionado (`â‡§` = Ã—5) Â· `[` `]` punto anterior/siguiente Â· `M` suavizar Â· `I` modo
instructor Â· `0` vista completa Â· `+ âˆ’` zoom Â· `F` seguimiento del cursor Â·
`Ctrl+Z`/`Ctrl+Y` deshacer/rehacer Â· `Ctrl+S` exportar PNG.

> En modo **Navegar** las flechas siguen moviendo el cursor del audio; la ediciÃ³n con
> teclado solo actsÃºa en modo **AÃ±adir**.

## Arquitectura

```
index.html            â†’ app autocontenida (generada)
src/
  index.template.html â†’ esqueleto con marcadores {{CSS}} y {{JS}}
  dev.html            â†’ la misma pÃ¡gina con los mÃ³dulos sueltos (generada)
  styles.css          â†’ tema oscuro y responsive
  dom.js              â†’ $ y $x
  utils.js            â†’ zonas, tiempo, snap, interpolaciÃ³n (rampa o escalÃ³n), niveles de bloque, picos, suavizado y resumen (puro)
  beatsnap.js         â†’ rejilla musical: intervalo por compÃ¡s y redondeo (puro)
  bpm.js              â†’ estado del detector de BPM y consulta por tiempo (puro)
  energia.js          â†’ la envolvente de energÃ­a del audio y sus huecos (puro)
  autoenergia.js      â†’ perfil automÃ¡tico: la montaÃ±a generada desde la energÃ­a del audio (puro)
  stats.js            â†’ resumen ampliado: mediana, variaciÃ³n, dificultad y FTP (puro)
  sesiones.js         â†’ historial de clases: carga, reparto por semana y racha (puro)
  templates.js        â†’ perfiles tipo de clase y generadores (puro)
  almacen.js          â†’ almacenamiento que no se rompe: localStorage + IndexedDB
  avisos.js           â†’ avisos flotantes y guardiÃ¡n de errores
  render.js           â†’ dibujado compartido (perfil + PNG/vÃ­deo de export)
  audio.js            â†’ AudioEngine: duraciÃ³n por metadatos (<audio>) + <audio>
  chart.js            â†’ canvas interactivo (puntos, zoom, minimapa-cursor, notas, dblclickâ€¦)
  export.js           â†’ PNG 1920Ã—1080, JSON, clase .cadence, localStorage
  video.js            â†’ fotogramas de vÃ­deo, cÃ¡mara de seguimiento, BPM, cÃ³decs
  mp4.js              â†’ parser de MP3 y montador de MP4 (render rÃ¡pido)
  zip.js              â†’ el ZIP sin compresiÃ³n del .cadence: CRC32 por trozos, escritura y lectura (puro)
  biblioteca.js       â†’ "Mis clases": dÃ³nde se guardan las clases y cÃ³mo se listan, en cada plataforma
  pantalla.js         â†’ la pantalla de reproducciÃ³n a pantalla completa (recuadros, giro, atajos)
  mobile.js           â†’ lo que solo existe dentro de la APK: compartir, pantalla completa, atrÃ¡s, girar
  yield-ui.js         â†’ ceder el hilo principal al navegador (trabajo largo)
  historial.js        â†’ deshacer/rehacer y autoguardado
  clases-ui.js        â†’ "Mis clases": la biblioteca, sus miniaturas y su diÃ¡logo
  video-ui.js         â†’ la exportaciÃ³n de vÃ­deo (rÃ¡pida y en tiempo real)
  ui.js               â†’ el cableado de la interfaz: botones, atajos, arrastrar y soltar
  main.js             â†’ arranque: carga de MP3, transporte, portada, plantillas, auto, historial, exportaciÃ³n
electron/
  main.cjs            â†’ proceso principal: ventana, menÃºs, diÃ¡logos y app:// con CSP
  preload.cjs         â†’ puente window.cadence (lo Ãºnico que la pÃ¡gina ve del sistema)
  icon.png            â†’ icono de la ventana
tools/
  android/            â†’ compilaciÃ³n del APK, firma, R8, tema, manifiesto e iconos
  build/              â†’ bundle, iconos, empaquetado de Windows y limpieza de BOM
    actualiza-portable.mjs -> recompila y deja al dia la carpeta portable (por defecto <Escritorio>\Cadence-Portable; configurable con CADENCE_PORTABLE)
    make-portable.mjs   â†’ el .zip portable (otra forma de llevar la app sin instalar)
  check/              â†’ comprobaciones del build, mÃ©tricas, verificaciÃ³n y capturas
    visual.mjs          â†’ compara capturas con tests/visual/baseline/
  dev/                â†’ servidor, MP3 de prueba, setup de herramientas y temporales
  smoke/              â†’ las secciones del smoke, cada una con su navegador
  smoke.mjs           â†’ el corredor del smoke
> Los scripts se lanzan siempre desde `package.json`, asÃ­ que al moverlos de
> carpeta no cambia ningÃºn comando.
electron-builder.yml   â†’ cÃ³mo se empaqueta para Windows (instalador y portable)
tests/
  logic.test.mjs      â†’ pruebas de lÃ³gica pura: npm test
  video.test.mjs      â†’ pruebas de la exportaciÃ³n de vÃ­deo
  mp4.test.mjs        â†’ pruebas del montador de MP4 y del parser de MP3
  zip.test.mjs        â†’ pruebas del contenedor .cadence (escritura y lectura)
  bike.test.mjs       â†’ pruebas del marcador de bicicleta
  templates.test.mjs  â†’ pruebas de las plantillas
  intervalos.test.mjs â†’ pruebas de la plantilla de intervalos a medida
  beatsnap.test.mjs   â†’ pruebas de la rejilla musical
  stats.test.mjs      â†’ pruebas del resumen ampliado (con FTP)
  autoenergia.test.mjs â†’ pruebas del perfil automÃ¡tico desde la mÃºsica
  sesiones.test.mjs   â†’ pruebas del historial de clases
  fixtures/tono.mp3   â†’ MP3 corto y real, para probar la carga de audio a mano
```

> Los mÃ³dulos se concatenan en un Ãºnico Ã¡mbito (el IIFE del bundle), asÃ­ que dos
> mÃ³dulos no pueden declarar el mismo nombre de nivel superior: `npm run build`
> lo comprueba y falla si lo hacen. Y cada mÃ³dulo que recibe un `ctx` (los que
> se montan con una fÃ¡brica) no puede pedir en el `ctx` un nombre que declara
> Ã©l mismo: `npm run build` lo comprueba tambiÃ©n.
>
> Los datos que se guardan y se exportan tienen su tipo documentado con JSDoc
> (`Punto` en `src/utils.js`, `Proyecto` en `src/export.js`), y el build
> comprueba que lo documentado y lo que el cÃ³digo devuelve de verdad sean lo
> mismo: si se aÃ±ade un campo al punto y no se documenta, o al revÃ©s, para el
> build.
>
> Un mÃ³dulo que usa un nombre sin tener de dÃ³nde sacarlo **no se ve en el
> bundle** (allÃ­ todo comparte Ã¡mbito) pero rompe la pÃ¡gina de desarrollo, que
> carga los mÃ³dulos sueltos. Por eso estÃ¡ `npm run smoke:dev`, que la prueba
> con los mÃ³dulos sin concatenar.

### CÃ³mo se dibuja la web (Web Audio API)

- Ya **no** se decodifica el PCM ni se dibuja waveform: la **duraciÃ³n** se lee de
  los metadatos del `<audio>`, asÃ­ que cargar un mix de 45 min es casi instantÃ¡neo
  y no ocupa memoria extra.
- Cada punto puede llevar una **nota** (campo "Nota" en la barra). La nota se
  dibuja en pequeÃ±o junto al punto, viaja en el JSON/localStorage/PNG/vÃ­deo, y el
  badge superior muestra **"ahora: â€¦"**: el segmento en el que estÃ¡ el cursor.
- El **marcador del cursor** es una bicicleta vectorial (`drawBike` en
  `render.js`): ruedas con radios y bielas que giran con `wheelRot(t)`, apoyada
  sobre la lÃ­nea de intensidad.
- La **reproducciÃ³n** usa un `<audio>` + `MediaElementAudioSourceNode` (streaming,
  sin copiar el archivo en memoria, con seek/pausa nativos).
- El **minimapa inferior** hace de cursor de navegaciÃ³n: tocarlo/arrastrarlo mueve
  el playhead por toda la canciÃ³n y la cÃ¡mara lo sigue.
- El **BPM** se estima con Web Audio (autocorrelaciÃ³n sobre la envolvente) al cargar
  el audio; con Ã©l se dibujan las guardias de tiempo en el HUD y se puede consultar
  el tempo en cualquier segundo (`__spinning.bpmAt(s)`). Se mide **alrededor de
  cada punto** de la montaÃ±a (`medirPorAnclas` en `bpm.js`): el tempo de un punto
  vale hasta el siguiente, y el tempo global de la canciÃ³n solo se usa como
  referencia para que la medida no se vaya a una octava. Al mover o aÃ±adir un
  punto se vuelve a medir (`reprogramarBpm` en `main.js`), ya sobre las muestras
  que estÃ¡n en memoria.
- La **rejilla musical** (`beatsnap.js`) traduce el BPM y el compÃ¡s en un intervalo
  de segundos. `chart._snap()` aplica ese intervalo â€”en vez del ajuste en segundosâ€”
  al aÃ±adir un punto, al arrastrarlo y al moverlo con el teclado. El BPM se consulta
  por tramo, asÃ­ que en una mÃºsica que acelera la rejilla se mueve con ella.
- Los **dos perfiles** (montaÃ±a y bloques) son la misma lista de puntos leÃ­da de dos
  maneras, no dos formatos de datos. Lo que cambia es `intensityAt(points, t, {step})`:
  con `step` el valor no cambia hasta el punto siguiente. Esa misma bandera la usan
  el cursor, el minimapa, el HUD, el modo instructor, las tarjetas del vÃ­deo, el
  reparto por zonas del resumen y el reparto del PNG, para que **lo que se ve sea
  lo que se mide**. En bloques, ademÃ¡s, el arrastre y las flechas mueven la
  intensidad de nivel de zona en nivel de zona (`toBlockLevel` / `stepBlockLevel`),
  y las plantillas aplicadas se cuantizan a esos niveles.

### Notas de memoria

Al no decodificar el archivo, la carga no ocupa mÃ¡s RAM que la del navegador.
El `<audio>` reproduce por streaming (el mix no se copia en memoria), asÃ­ que un
mix de 45 min funciona igual de bien en tablet que en un PC.

## ExportaciÃ³n de vÃ­deo (MP4)

El botÃ³n **Exportar MP4** escribe la grÃ¡fica animada (los puntos, las zonas y el
cursor recorriendo la montaÃ±a) junto con el audio. Hay dos mÃ©todos:

### RÃ¡pido (por defecto)

Codifica con **WebCodecs** y monta el MP4 con `mp4.js`, sin capturar pantalla:

- Los **fotogramas** salen de `VideoEncoder` (`H.264` o `VP9` segÃºn el navegador),
  no de un `captureStream`.
- El **audio** se incrusta **byte a byte**: es el MP3 que has cargado, sin recodificar
  y sin pÃ©rdida. `spoolMux()` escribe el fichero por segundos (`ftyp`/`mdat` primero,
  Ã­ndice `moov` al final), asÃ­ que una clase de 45 min no necesita ~2 GB de RAM; con
  `muxMp4()` se monta entero en memoria, que es lo cÃ³modo para clases cortas.
- Una clase de 45 min tarda **mucho menos** que 45 min. Si el render rÃ¡pido no puede
  con el caso (no hay cÃ³dec, o el navegador no soporta OPFS ni el selector de
  ficheros), **avisa** y pasa a tiempo real: nunca degrada en silencio.

### Tiempo real

Graba con `MediaRecorder`:

- La **grÃ¡fica** se dibuja por fotograma en un canvas oculto y se captura con
  `canvas.captureStream(0)` + `requestFrame()`.
- El **audio** se captura enviando el `<audio>` a un `MediaStreamDestination`
  (`getStreamDestStream()` en `audio.js`), lo que garantiza sincronÃ­a exacta.
- **1 minuto de clase â‰ˆ 1 minuto de grabaciÃ³n**. Puedes minimizar la ventana
  mientras graba; al terminar se descarga solo.

### ComÃºn a los dos

- Antes de grabar en tiempo real, la app comprueba que el grafo de Web Audio da
  muestras de verdad: si el contexto quedÃ³ suspendido, la pista saldrÃ­a muda y
  serÃ­a mejor fallar en 2 s que invertir 45 min en un vÃ­deo sin sonido.
- Opciones: resoluciÃ³n **1080p/720p**, **30/60 fps**, cÃ¡mara (clase completa o
  **seguir el cursor** â€” una ventana de 2:30 que mira hacia delante) y **Monitor arriba**
  (las tres tarjetas de aviso, ver tabla de uso).
- El diÃ¡logo indica quÃ© cÃ³dec generarÃ¡ tu navegador:
  - **MP4 (H.264) + MP3**: el render rÃ¡pido. Se abre en cualquier reproductor,
    incluido iPhone/QuickTime, porque el audio es el MP3 original tal cual.
  - **MP4 (VP9) + MP3**: si el navegador solo ofrece VP9 para vÃ­deo. Abre en
    VLC, navegadores y Windows moderno; iPhone/QuickTime puede rechazarlo (por VP9).
  - **MP4 (H.264 + AAC)**: Safari, en tiempo real (el navegador no codifica MP3).
  - **WEBM**: Ãºltimo recurso (sistemas sin codificador MP4).
  - Firefox registrÃ³ MP4 nuevo (2025): si antes solo exportaba WEBM, ahora ya
    emite `.mp4`. Si algÃºn navegador anuncia un cÃ³dec y falla al grabarlo, la
    app prueba el siguiente formato automÃ¡ticamente.
  - Recuerda: el **audio** no se mezcla al archivo final si no has cargado un MP3.

### Por quÃ© solo se admiten MP3 (no lo toques sin leer esto)

El render rÃ¡pido **no recodifica el audio**: copia el MP3 original byte a byte dentro
del MP4. Es lo que lo hace instantÃ¡neo y sin pÃ©rdida.

Como el navegador **no sabe codificar MP3 ni AAC** (`AudioEncoder` solo ofrece Opus
en Chrome), cualquier otro formato exigirÃ­a recodificar, y aquÃ­ es donde se fue el
problema real: la app aceptaba `.m4a`/`.wav`/`.ogg`/`.flac`, el render rÃ¡pido se
rendÃ­a **sin avisar** y la clase se grababa en tiempo real, con lo que tras
45 minutos salÃ­a un MP4 larguÃ­simo **sin sonido**. El usuario perdiÃ³ 45 minutos por eso.

Por tanto la app **rechaza en la carga** todo lo que no sea MP3, decidido por
contenido con `isMp3File()` (que delega en `parseMp3()`), y no por extensiÃ³n: al
arrastrar o pegar un fichero se salta el `accept` del input, y un `.wav` renombrado
a `.mp3` colarÃ­a igual. Si algÃºn dÃ­a se quiere admitir mÃ¡s formatos, hay que aÃ±adir
antes la recodificaciÃ³n a Opus/AAC con su aviso de compatibilidad (iPhone/QuickTime no
leen Opus), y nunca dejar que el render rÃ¡pido degrade en silencio a tiempo real.

## Tests

```bash
npm test     # lÃ³gica pura (Node, sin navegador)
npm run check  # tests + regenerar el bundle (lo que hace el CI)
npm run smoke  # end-to-end en Chrome (el bundle)
npm run smoke:dev  # lo mismo contra src/dev.html (los mÃ³dulos sueltos)
npm run visual  # compara capturas con tests/visual/baseline/
npm run visual:update  # reescribe esas capturas cuando el cambio es a propÃ³sito
npm run verify:pkg  # el .exe ya empaquetado, no el index.html
npm run verify:apk  # el APK ya compilado
```

Y las que necesitan un **mÃ³vil conectado** (con la depuraciÃ³n USB aceptada),
que no se pueden lanzar en un equipo sin Ã©l:

```bash
npm run test:device:install # instala el APK en el mÃ³vil y lo prueba
npm run test:horizontal    # mide el diseÃ±o girado
```

`npm run test:actualizacion` (instala el programa dos veces seguidas, que es lo
que hace un cliente al actualizar) y `npm run verify:save` (el diÃ¡logo de
Â«guardar comoÂ» de Windows) **instalan y tocan el equipo**: el primero deja la
app instalada y el segundo la deja abierta con un diÃ¡logo. Los dos avisan de
que tocan el equipo, y el primero empieza desinstalando lo que haya.

El smoke estÃ¡ **partido en secciones** (`tools/smoke/*.mjs`), cada una con su
propia pÃ¡gina de Chrome, de modo que se lanzan **en paralelo** y tardan menos
de la mitad que antes. Y se puede correr solo la que se ha tocado:
```bash
node tools/smoke.mjs --solo editor   # el editor: puntos, teclado, bloques
node tools/smoke.mjs --solo botones  # TODOS los botones, uno por uno
node tools/smoke.mjs --solo clase    # el resumen, el audio, el BPM, la rejilla
node tools/smoke.mjs --solo exportar  # el PNG, el JSON, la clase y el vÃ­deo
node tools/smoke.mjs --solo entrega  # importar, guardar y la pantalla
node tools/smoke.mjs --solo auto     # el perfil automÃ¡tico, el historial y el FTP
npm run smoke:secuencial             # una detrÃ¡s de otra (para depurar)
```

La secciÃ³n de **botones** pulsa todos los botones de la interfaz y comprueba
que hacen lo que dicen (incluidos los que piden un fichero). Con ella se
encontraron tres fallos que no se veÃ­an de otra manera: los botones del
diÃ¡logo de Â«clases en diseÃ±oÂ» no estaban cableados, la lista de la biblioteca
se quedaba en blanco al abrirla en `file://` (el primer acceso al OPFS tarda
varios segundos) y el aviso de la grÃ¡fica vacÃ­a reventaba al plegarse el
lienzo.

Las dependencias de desarrollo (Electron, electron-builder, puppeteer, lamejs) estÃ¡n
declaradas en `package.json`: un `npm install` lo trae todo y no hay pasos extra.

`npm run verify:pkg` hace **una veintena de comprobaciones** sobre el `.exe`. AdemÃ¡s de lo que solo
puede fallar en el paquete (que arranque, que la pÃ¡gina se sirva por `app://`, que el
puente estÃ© cargado, que el origen sea real, que el canvas pinta y que la escritura del
vÃ­deo llega al archivo), hace **dos arranques**: uno normal y otro abriendo un MP3
desde fuera, con espacios y mayÃºsculas en el nombre, que es el camino que se rompiÃ³ al
meter el escritorio. TambiÃ©n comprueba que la pÃ¡gina **no** puede leer un fichero que el
usuario no ha elegido.

El smoke test son **259 comprobaciones** end-to-end sobre Chrome y cubren: carga real
de audio, detecciÃ³n de BPM, mapa de energÃ­a del audio, **perfil automÃ¡tico desde
la mÃºsica**, **historial de clases**, **FTP en el resumen**, **avisos flotantes**,
**plantillas con parÃ¡metros**, cadencia objetivo (el
campo, el atajo y el viaje en el JSON), rejilla de tiempo (un Ãºnico selector para segundos y
compÃ¡s: manda al aÃ±adir, arrastrar y mover con el teclado â€”cada flecha un compÃ¡s,
`â‡§` cincoâ€”, el selector de compÃ¡s solo aparece cuando toca, viaja en el JSON y el HUD
avisa cuando no hay BPM), perfil de bloques (cambiar de montaÃ±a a bloques no toca
los datos, la intensidad se mantiene hasta el punto siguiente, el clic y el arrastre
caen en niveles de zona, las flechas saltan de zona en zona, el reparto por zonas
sigue el modo, el recuento y la nota del resumen hablan de bloques y no de puntos,
el guardado conserva el modo, y se vuelve a la montaÃ±a sin perder nada), aÃ±adir/
arrastrar/borrar puntos, ediciÃ³n por teclado (flechas, `â‡§`, lÃ­mites y deshacer en
una sola rÃ¡faga), suavizado (aplana, conserva extremos y notas, y se deshace), resumen
de la clase (zonas, media, mediana, variaciÃ³n, dificultad, pico, TSS, kcal y el aviso
de puntos que quedan fuera del audio), la pantalla de reproducciÃ³n a pantalla
completa (que no tenga barra ni botones, que tocar dÃ© el aviso y saque la
informaciÃ³n, que la informaciÃ³n se esconda sola, que no dibuje su propia cabecera
con el nombre y el reloj, y que en vertical estrecho los tres bloques de
informaciÃ³n quepan sin salirse), el botÃ³n de **Guardar clase** pulsado de verdad
(que es donde se esconden los errores: su manejador solo corre al pulsar, y ahÃ­
vivÃ­a un `const audio = audio.file` que era un ReferenceError), el viaje de una
clase `.cadence` completa (empaquetar con el MP3 dentro, escribir el fichero,
volver a abrirlo y comprobar que la montaÃ±a, las notas y la duraciÃ³n vuelven y que
**suena sola**), zoom/scroll, modo navegar,
cursor sincronizado, exportaciÃ³n PNG/JSON, grabaciÃ³n de vÃ­deo (arranque, fotogramas,
miniatura en vivo y cancelaciÃ³n), autoguardado/recarga y adaptaciÃ³n a
escritorio/tablet/tÃ¡ctil sin desbordamiento horizontal.

Notas: `lamejs` solo se usa para **generar los fixtures de audio** del smoke
(`tools/dev/mp3-fixture.mjs`) y para el MP3 de referencia del proyecto
(`tools/dev/make-test-mp3.mjs`), nunca en la app. El MP3 del smoke es un tono a 128 BPM
de 3 min, para que sirva a la vez de caso bueno (que el navegador lo acepte, la app
lo reconozca como MP3 por contenido y el detector encuentre el tempo) y de prueba de
que el vÃ­deo exportado lleva sonido de verdad. El WAV equivalente es lo que la app
debe rechazar. Los dos van a `.tmp-work/cadence-smoke/` (ver `tools/dev/tmp.mjs`), no a
rutas fijas.

`src/zip.js` tiene 11 pruebas propias, y una de ellas mira **el ZIP por fuera**: el
CRC32 contra los valores del estÃ¡ndar, la firma de la cabecera local, el mÃ©todo
*store*, un audio de 9 MB (que obliga a pasar por tres trozos de CRC), un byte
corrupto (que debe decir "daÃ±ado" y no reventar mÃ¡s abajo) y una entrada que no
existe (que debe decir quÃ© lleva dentro). AdemÃ¡s se comprobÃ³ que un `.cadence`
escrito a mano **lo abre .NET**, que es la prueba de que no es un ZIP solo vÃ¡lido
para nuestro propio lector.

`npm run verify:pkg` es otra cosa: abre **el ejecutable ya empaquetado** (con su
`asar`, no el `index.html`). No lleva cÃ³digo de prueba dentro del paquete: es el mismo
`.exe` que se instala.

## Instalar como programa de escritorio

Cadence es un `index.html` y se puede seguir abriendo con doble clic. Para
distribuirlo como programa hay una capa de Electron (`electron/main.cjs` y
`electron/preload.cjs`) que solo aÃ±ade lo que un navegador no da.

```bash
npm install       # una vez
npm run icons     # regenera los iconos desde brand/icon.svg
npm run dist      # build + tests + instalador + verificaciÃ³n del .exe
npm run pack      # solo la carpeta descomprimida (sin instalador), para probar
npm run start:app  # arranca la app de escritorio sin empaquetar
npm run portable:update  # recompila y actualiza la carpeta portable del escritorio
```

### La portable (sin instalador y actualizable)

Puedes tener una copia portable (sin instalador) en una carpeta como `<Escritorio>\Cadence-Portable` (o la ruta que definas en `CADENCE_PORTABLE`).
Se abre con doble clic en `Cadence.exe`: no instala nada ni escribe en el registro.
Sus clases y ajustes viven en la carpeta `datos\` que hay junto al ejecutable,
asÃ­ que la carpeta entera se puede copiar a un pen o a otro PC.

Para actualizarla, doble clic en `Actualizar.cmd` (dentro de esa carpeta), o
desde el proyecto `npm run portable:update`. Cierra Cadence si estÃ¡ abierta,
recompila desde aquÃ­ y copia los archivos nuevos **sin tocar `datos\`**. Si el
proyecto se mueve, cambia `ORIGEN` en `Actualizar.cmd` o define `CADENCE_SOURCE`.
TambiÃ©n se puede cambiar la carpeta destino con `CADENCE_PORTABLE`.

`npm run dist` deja en `dist/`:

| Fichero | QuÃ© es |
| --- | --- |
| `Cadence-Setup-1.1.0.exe` | El instalador (~106 MB). El cliente lo descarga y lo ejecuta. |
| `Cadence-1.1.0-portable.zip` | La misma app sin instalar: se descomprime donde se quiera (pen drive, carpeta compartida, probar antes de instalar) y se ejecuta `Cadence.exe`. Es un ZIP y no el objetivo `portable` de electron-builder por un motivo medido aquÃ­: aquel es un *stub* de NSIS que extrae 408 MB en `%TEMP%` **en cada arranque** y en este equipo se quedaba en un bucle sin llegar a lanzar la app. La app no tenÃ­a nada (el ejecutable que extrae el stub a mano arranca bien). Lo arma `tools/build/make-portable.mjs`. |

El instalador se instala **por usuario** y no pide permisos de administrador (en un
PC de empresa es la diferencia entre que se pueda instalar o no), crea accesos directos
en el escritorio y en el menÃº de inicio, se registra en Â«Aplicaciones instaladasÂ» y
trae su desinstalador. Al desinstalar no se borra el trabajo del usuario: sus clases
se quedan en `%APPDATA%\Cadence`.

### QuÃ© se instala y quÃ© no

Dentro del programa solo viaja `index.html`, el proceso principal, el preload y el
icono. `electron-builder.yml` lo lista de forma explÃ­cita: **las pruebas, el servidor
de desarrollo, las plantillas de iconos y `node_modules` no se instalan en el PC del
cliente**. Son herramientas de desarrollo, y un instalador que las arrastra pesa lo
mismo pero ademÃ¡s confunde y da puntos de entrada que no hacen falta.

### CÃ³mo se integra con el sistema

La pÃ¡gina se sirve con un protocolo propio `app://` en lugar de `file://`: con
`file://` el origen es opaco y el autoguardado no es fiable, y en un programa
instalado el cliente perderÃ­a su clase al cerrar.

`electron/preload.cjs` expone un puente pequeÃ±o (`window.cadence`) con lo justo:
abrir, guardar, guardar vÃ­deo y recibir los menÃºs. La pÃ¡gina lo comprueba antes de
usarlo, asÃ­ que **el mismo `index.html` sigue funcionando con doble clic en un
navegador**, sin Electron: ahÃ­ usa `<input type="file">` y la descarga por
`<a download>`.

### QuÃ© se ha endurecido (1.1)

- **PolÃ­tica de seguridad de contenido (CSP)** en todo lo que sirve `app://`: la
  app no carga nada de internet, asÃ­ que la puerta se cierra del todo. Si algÃºn
  dÃ­a un fichero importado trajera algo ejecutable, el navegador no lo ejecuta.
- **El HTML se sirve desde memoria**: se lee una vez del disco y se cachea, en
  vez de releerlo en cada peticiÃ³n.
- **Si la ventana se cuelga o se cae**, sale un diÃ¡logo que lo explica y ofrece
  recargar (la clase estÃ¡ en el autoguardado, asÃ­ que no se pierde nada).
- **La ventana no navega** a ningÃºn sitio: los enlaces van al navegador del
  sistema y no pueden llevarnos a otra pÃ¡gina con nuestro origen.
- **Las clases `.cadence` se abren con doble clic** (asociaciÃ³n de archivo), y el
  menÃº tiene **Ctrl+Shift+S** para guardar la clase entera.
- **El proyecto se guarda en dos sitios** (`localStorage` e IndexedDB), asÃ­ que
  sobrevive a que el navegador bloquee o limpie el almacenamiento.
- **Los errores no se tragan**: si algo falla, sale un aviso flotante con lo que
  pasÃ³ y el detalle queda en la consola.

Dos diferencias que se notan en la prÃ¡ctica:

- Las descargas (PNG, JSON, MP4) abren el diÃ¡logo de Â«guardar comoÂ» del sistema en
  vez de caer en silencio en la carpeta de descargas.
- El MP4 se escribe **mientras se graba**, en el archivo que eligiÃ³ el usuario, a
  travÃ©s del proceso principal. En el navegador eso se hace con OPFS y luego hay que
  descargar; aquÃ­ el archivo ya estÃ¡ en su sitio y una exportaciÃ³n cancelada no
  deja un MP4 inservible.

### Actualizar (instalar encima de una versiÃ³n anterior)

> **Aviso, comprobado en este equipo.** Instalar el instalador encima de una
> instalaciÃ³n existente **a veces falla**: el instalador acaba diciendo Â«No se puede
> cerrar Cadence. Por favor cierra la aplicaciÃ³n manualmenteÂ», aunque Cadence no
> estÃ© abierta, y hay que volver a lanzar el instalador.

La causa estÃ¡ dentro de electron-builder, no en Cadence. Al actualizar, el
instalador lanza el desinstalador de la versiÃ³n antigua y **exige que salga con
cÃ³digo 0**. Ese desinstalador borra la instalaciÃ³n moviendo la carpeta entera a un
sitio temporal (`atomicRMDir`) antes de borrarla, para poder deshacer si algo
falla. **Si algÃºn fichero de esa carpeta estÃ¡ bloqueado**, el movimiento falla, el
desinstalador sale con cÃ³digo 2, el instalador reintenta cinco veces y se rinde. El
mensaje que muestra no menciona la causa real.

Se comprobÃ³ aislando cada parte: instalar de cero va bien (cÃ³digo 0) y actualizar
falla; desinstalar a mano va bien; y el desinstalador solo falla cuando se le pasa
el parÃ¡metro `_?=` con el que lo lanza el instalador. Lo que mÃ¡s lo dispara es que
el antivirus tenga bloqueados los ficheros reciÃ©n escritos.

**QuÃ© hacer si falla:**

```bash
npm run test:actualizacion   # instala y actualiza, y dice quÃ© ha pasado
```

- **Cierra Cadence del todo** antes de instalar (no basta con cerrar la ventana) y
  compruÃ©balo con `tasklist /FI "IMAGENAME eq Cadence.exe"`.
- **Vuelve a lanzar el instalador.** El fallo es intermitente: si el origen era un
  fichero bloqueado, al reintentar ya no lo estÃ¡.
- Si se repite siempre, **desinstala y vuelve a instalar**: eso sÃ­ funciona siempre
  y los datos del usuario no se pierden (estÃ¡n en `%APPDATA%\Cadence`).

### Publicar

La lista corta de lo que hay que hacer antes de que un cliente descargue algo:

| | QuÃ© | CÃ³mo |
| --- | --- | --- |
| 1 | Compilar | `npm run dist` (instalador + portable) y `npm run android:apk` (APK firmado) |
| 2 | Firmar | Windows: `CSC_LINK` + `CSC_KEY_PASSWORD` con un certificado de la empresa. Android: la clave de `android/` (ver mÃ¡s abajo) |
| 3 | Comprobar | `npm test`, `npm run smoke`, `npm run verify:pkg`, `npm run verify:apk` |
| 4 | Comprobar la firma | `npm run verify:firma --exigir` (sale con error si algo va sin firmar) |

Lo que **falta** antes de vender, y que no se puede resolver desde el cÃ³digo:

- **Actualizaciones automÃ¡ticas.** Hoy el cliente tiene que reinstalar a mano.
  Es montar `electron-updater` y subir el `latest.yml` que genera el
  instalador; el mecanismo ya estÃ¡ prepared por electron-builder, pero falta
  la parte de "descargar y aplicar" y decidir dÃ³nde se publican las versiones.
- **Textos legales** (aviso de privacidad, licencias, quiÃ©n es Arben-Tec).
- **Decidir el tipo de certificado.** Un OV quita el "Editor desconocido" de
  SmartScreen; un EV lo quita del todo, pero cuesta bastante mÃ¡s.

### Lo que pesa cada paquete

Medido en este equipo con `npm run dist`:

| Paquete | Antes | Ahora | QuÃ© se quitÃ³ |
| --- | --- | --- | --- |
| `Cadence-Setup-1.1.0.exe` | 118 MB | **98 MB** | plugins de Capacitor para Android, 48 idiomas |
| `Cadence-1.1.0-portable.zip` | 173 MB | **140 MB** | lo mismo, mÃ¡s el visor PDF de Chromium |
| `Cadence-1.1.0-release.apk` | 3,19 MB | **1,14 MB** | cÃ³digo muerto (R8) |

Los **48,7 MB** mÃ¡s grandes eran los plugins de Capacitor para Android
(`@capacitor/android`, filesystem, share, status-bar) dentro del instalador de
Windows: 7.354 ficheros, con el `.aar` de Gradle de cada plugin, en un programa
de PC donde no se pueden ejecutar. electron-builder copia el Ã¡rbol de
`node_modules` sin mirar quÃ© usa la app, asÃ­ que ahora `electron-builder.yml` los
excluye con `!node_modules/@capacitor/**`.

Los **48,3 MB** siguientes eran los 52 idiomas de Chromium. La app va en espaÃ±ol y
sus menÃºs y diÃ¡logos son los Ãºnicos que los usan: `electronLanguages` deja es y
en-US y se queda en 1,2 MB.

Queda una decisiÃ³n que **no** se ha tomado sola: `tools/build/prune.mjs` conserva 31 MB
de respaldos de GPU (`vk_swiftshader.dll` y `dxcompiler.dll`). Electron los lleva
para cuando el equipo no tiene aceleraciÃ³n por hardware, y quitarlos deja la
ventana en negro en un portÃ¡til antiguo o en una mÃ¡quina virtual. Se pueden quitar
con `node tools/build/prune.mjs --agresivo`, y el instalador pasa a unos 67 MB. Que se
quiten es una decisiÃ³n sobre quÃ© equipos soportan, no sobre cuÃ¡nto pesa.

Tampoco se toca `LICENSES.chromium.html` (19,5 MB). Chromium va bajo licencias
BSD/MIT que obligan a acompaÃ±ar el binario del aviso de copyright: borrarlo es
adelgazar el instalador perdiendo el derecho a distribuir el programa.

Ahora mismo el instalador **no va firmado**. Windows SmartScreen y Chrome muestran el
Â«Editor desconocidoÂ» al cliente la primera vez, y en una tienda o una descarga
pÃºblica eso se traduce en muchos clientes que no llegan a instalar.

Para comprobar el estado de la firma sin mirar el icono del fichero:

```bash
npm run verify:firma          # informa de quÃ© estÃ¡ firmado y por quiÃ©n
npm run verify:firma --exigir  # sale con error si algo va sin firmar
```

**Firmar de verdad** requiere comprar un certificado de firma de cÃ³digo. No es
gratis y hay que emitirlo a nombre de la empresa (Arben-Tec), con los datos
fiscales y el DNI del firmante:

```bash
set CSC_LINK=C:\ruta\certificado.pfx
set CSC_KEY_PASSWORD=****
npm run dist
```

Con esas dos variables, electron-builder firma el `.exe` y el portable al
compilarlos; no hay ningÃºn paso mÃ¡s. Los proveedores habituales son DigiCert,
Sectigo y GlobalSign.

Dos cosas que conviene saber antes de contratarlo:

- **OV (organizaciÃ³n verificada) es suficiente** para quitar el aviso de
  Â«Editor desconocidoÂ», pero SmartScreen sigue mostrando la advertencia de
  Â«Windows protegio su PCÂ» hasta que el instalador tenga reputaciÃ³n
  (unas descargasinstallaciones reales). **EV (validaciÃ³n extendida)** quita el
  aviso de inmediato porque comprueba la identidad de la empresa, y cuesta bastante
  mÃ¡s.
- **La clave hay que guardarla**, igual que la del mÃ³vil (`android/cadence-release.keystore`).
  Sin ella no se puede volver a firmar una versiÃ³n ya publicada.

Sin certificado, electron-builder firma con un certificado de prueba y el resultado
sirve para pruebas internas, no para publicar. Faltan tambiÃ©n, antes de vender:
actualizaciones automÃ¡ticas (`electron-updater`, que genera el `latest.yml` que el
`.exe` consulta al arrancar) y los textos legales.

### Decisiones que conviene no deshacer

- **Un solo perfil de datos.** Electron guarda el estado en `%APPDATA%\Cadence`; el
  smoke y `verify:pkg` usan perfiles aparte para no tocarlo.
- **Sin `nodeIntegration`.** La pÃ¡gina es la misma web que se abre en el navegador;
  no se le da superficie de Node.
- **`app-file://` no existe.** Los ficheros del disco llegan por IPC, no por una URL:
  una ruta de Windows dentro de una URL se parsea mal y, ademÃ¡s, un esquema propio es
  otro origen, asÃ­ que el `fetch` desde la pÃ¡gina lo bloquea por CORS. El proceso
  principal solo sirve lo que el usuario ha autorizado, y el renderer no puede leer
  nada mÃ¡s.

## Mï¿½ï¿½vil (Android)

La app es la misma en los dos sitios: `npm run build` genera un Ãºnico
`index.html`, y de ahÃ­ sale el escritorio (Electron) y el mÃ³vil (Capacitor).
**No hay una app para mÃ³vil y otra para escritorio**: hay un producto y dos
maneras de abrirlo.

```bash
npm run mobile:setup    # una vez: JDK 21 + SDK de Android (~2,5 GB en .tooling/)
npm run mobile:sign     # genera la clave de firma y la cablea en Gradle
npm run android:add     # crea el proyecto Android (no hay que repetirlo)
npm run android:icons   # iconos de Android desde brand/icon.svg
npm run android:apk     # compila el APK firmado
```

El APK sale en `dist/movil/Cadence-1.1.0-release.apk` (**1,1 MB**), firmado y
listo para instalarse en un telÃ©fono. Para subirlo a Play Store, el mismo APK
vale: Android 7 o superior, sin permisos raros.

**Por quÃ© 1,1 MB y no 3,2 MB.** `cap add android` deja `minifyEnabled false`, y
eso mete en el APK el dex entero: 7 MB sin comprimir de Capacitor, sus cuatro
plugins y la librerÃ­a de Kotlin con los mÃ©todos que nadie llama. R8 lo borra y
deja 1,1 MB. El riesgo es que R8 no sabe que el puente de JavaScript busca los
plugins por anotaciÃ³n, asÃ­ que `tools/android/android-minify.mjs` escribe en cada
compilaciÃ³n las reglas de proguard que los conservan, y `verify:apk` comprueba en
el dex que las nueve clases que se buscan por reflexiÃ³n siguen ahÃ­ con su nombre
entero. Ese es el fallo que duele: la app arranca con normalidad y el plugin
deja de responder, sin ningÃºn error visible.

`android/` no se versiona, asÃ­ que esa configuraciÃ³n vive en el script y no en
el proyecto: `npm run android:apk` la aplica siempre.

```bash
npm run verify:apk   # 23 comprobaciones sobre el APK ya compilado
```

`verify:apk` comprueba lo estÃ¡tico: que la firma es vÃ¡lida y es la nuestra, que el
paquete y el nombre visible son los correctos, que lleva la app dentro, que el icono
(incluido el adaptativo) estÃ¡ y que no se ha colado cÃ³digo de desarrollo. Las cinco
Ãºltimas comprueban que **el recorte de funciones y el panel son solo de la APK**:
que ningÃºn botÃ³n se oculta fuera de `es-apk`, que la marca la pone `main.js` al
detectar la plataforma, que el botÃ³n â‹¯ estÃ¡ oculto en el navegador, que la pantalla
de reproducciÃ³n **sÃ­** estÃ¡ en el mÃ³vil y que dentro van la clase `.cadence` y la
pantalla. Es la forma de que el recorte no se escape al ordenador sin que nadie se
dÃ© cuenta, y de que nadie vuelva a esconder por error la pantalla de la clase.

**Lo que no comprueba, y es lo importante: que la app arranque.** Eso solo se ve en
un telÃ©fono de verdad. En un equipo sin virtualizaciÃ³n por hardware tampoco hay
emulador posible, asÃ­ que para eso estÃ¡ `npm run test:device` (con el mÃ³vil
conectado y la depuraciÃ³n USB aceptada):

```bash
npm run test:device:install   # instala el APK y lo prueba en el mÃ³vil
npm run test:device           # prueba el APK ya instalado
```

Instala, arranca, lee el logcat buscando errores de JavaScript y choques, y guarda
una captura en `dist/movil/pantalla-*.png`. Los choques se cuentan solo si son de
Cadence: el logcat de un mÃ³vil real mezcla lo que hacen otras apps.

**Guarda la clave de firma.** `android/cadence-release.keystore` y
`android/keystore.properties` son la identidad de la app. Sin ellos no hay forma de
publicar una 1.0.1 que un mÃ³vil reconozca como actualizaciÃ³n de esta 1.0: habrÃ­a que
cambiar el `applicationId` y los usuarios tendrÃ­an que instalar otra app. CÃ³pialos
fuera del proyecto.

### QuÃ© se ha ajustado en el manifiesto

`tools/android/android-manifiesto.mjs` deja el `AndroidManifest.xml` como debe (se ejecuta
en cada compilaciÃ³n, porque `cap add android` regenera el proyecto):

| Atributo | Por quÃ© |
| --- | --- |
| `android:largeHeap="true"` | La exportaciÃ³n de vÃ­deo montada en memoria (una clase de 45 min son cientos de MB) mata la app en un mÃ³vil normal sin un poco mÃ¡s de espacio. |
| `android:hardwareAccelerated="true"` | El canvas de la grÃ¡fica y la pantalla de reproducciÃ³n a pantalla completa van por la GPU. |
| `android:allowBackup="false"` | La app no tiene nube ni cuentas: las clases del usuario no tienen que viajar en la copia de seguridad de Google ni en el cambio de telÃ©fono. |
| `android:supportsRtl="true"` | La interfaz se lee bien en los idiomas que se escriben de derecha a izquierda. |

### QuÃ© se guarda en `android/`

No se versionan: `android/` se regenera con `npx cap add android`,
y lo que no se puede regenerar (la clave de firma) se regenera con su script. Lo
que sÃ­ se versiona es `capacitor.config.json` y `src/mobile.js`.

### CÃ³mo cambia la app en un mÃ³vil

Una WebView no es un navegador, y hay dos cosas que no existen en ella. EstÃ¡ todo
aislado en `src/mobile.js`:

| | Navegador / Electron | MÃ³vil |
| --- | --- | --- |
| Guardar un archivo | `<a download>` (en Electron, diÃ¡logo del sistema) | Se escribe en el almacenamiento y se abre la **hoja de compartir** (galerÃ­a, Archivos, correo) |
| MP4 en una clase larga | Se escribe en el archivo mientras se graba | Se escribe **por trozos** en el archivo del usuario |

Lo segundo funciona en mÃ³vil tambiÃ©n, y no es una casualidad: el plugin de
archivos solo puede aÃ±adir al final, asÃ­ que el MP4 se escribe a lotes de 2 MB en
vez de acumularse entero en memoria (una clase de 45 min son cientos de MB, y un
telÃ©fono mata la app). Los 16 primeros bytes â€”el `ftyp` y la cabecera de `mdat`,
que el montador parchea al cerrarâ€” se guardan en memoria hasta el final, porque
un archivo que solo crece no admite parches en medio. Solo si ni el almacenamiento
del navegador ni el plugin estÃ¡n disponibles se monta en memoria, y en ese caso la
app **avisa antes** de empezar.

El resto funciona igual: se cargan MP3, se dibuja la montaÃ±a, se editan puntos, el
resumen, el autoguardado (el `localStorage` de la WebView persiste) y los dos
perfiles. Las plantillas y la biblioteca de clases se manejan en el PC (ver
[mÃ¡s abajo](#cÃ³mo-se-ve-en-un-mÃ³vil)): en el mÃ³vil el proyecto entra y sale por
JSON.

### CÃ³mo se ve en un mÃ³vil

La barra de herramientas estÃ¡ pensada para una pantalla ancha: una lÃ­nea con
todos los controles. En un mÃ³vil, esa lÃ­nea se convertÃ­a en trece filas y la
grÃ¡fica â€”que es el productoâ€” se quedaba con 300 px de alto.

En la APK la barra es **una lÃ­nea que se desplaza de lado** y la grÃ¡fica se queda
con el resto. Al final de la lÃ­nea, pegado al borde derecho, hay un botÃ³n **â‹¯**
que abre un **panel con el resto de herramientas**, agrupadas y con tÃ­tulo: *Clase*,
*ReproducciÃ³n*, *Editar la montaÃ±a*, *Nota del punto*, *Perfil y vista* y *Clase y
exportaciÃ³n*. El botÃ³n â‹¯ va anclado con `position: sticky` para que no se vaya con
el desplazamiento: es la Ãºnica puerta al resto, y una puerta que hay que buscar no
es una puerta.

Todo esto es **solo de la APK**, y no va por ancho de ventana: `main.js` marca
`<html class="es-apk">` al detectar que corre dentro de Capacitor, y **todas** las
reglas de mÃ³vil y el recorte de funciones cuelgan de esa marca. Si abres
`index.html` en el PC y estrechas la ventana hasta que no cabe, se sigue viendo
todo y la barra sigue siendo la de siempre. Es automÃ¡tico: `npm run verify:apk`
falla si algÃºn botÃ³n se oculta fuera de `es-apk`.

En la APK ademÃ¡s **no estÃ¡n** tres herramientas: *Plantillas*, *Mis clases* y
*Suavizar*. Es una decisiÃ³n de producto, no una limitaciÃ³n tÃ©cnica: el mÃ³vil es un
taller para cargar el MP3, dibujar la clase, anotar y exportar, y esas tres no
aportan en un telÃ©fono. Se dejan **Pantalla completa** (que es como se da la
clase), *Deshacer* (tocar sin querer es lo normal al dibujar y es la red de
seguridad), *Resumen* y la exportaciÃ³n. **JSON, Abrir clase y Guardar clase se
quedan** porque son lo Ãºnico que mueve una clase entre el mÃ³vil y el PC.

### La clase en un solo fichero (`.cadence`)

Un proyecto JSON solo guarda el **nombre** del MP3, no el audio: si se importara
tal cual en un mÃ³vil, saldrÃ­a la grÃ¡fica en silencio. Por eso existe el
`.cadence`, que es un ZIP con dos entradas:

```
proyecto.json   la montaÃ±a, las notas, la rejilla y el nombre del MP3
audio.mp3       el MP3 original, byte a byte
```

Se eligiÃ³ ZIP porque es un formato que abre cualquiera: si el fichero se corrompe,
el usuario puede abrirlo con el explorador de archivos o con cualquier
herramienta de ZIP y rescatar el MP3. Un formato propio lo dejarÃ­a sin salida. Y se
escribe **sin comprimir** (el mÃ©todo *store* del formato): un MP3 ya estÃ¡
comprimido, asÃ­ que comprimirlo solo gastarÃ­a CPU y no ahorrarÃ­a un byte. A
cambio no hace falta ningÃºn compresor en el cÃ³digo (`src/zip.js`).

Dos detalles que importan en un telÃ©fono, y que estÃ¡n comentados en el cÃ³digo:

- **El CRC se calcula por trozos de 4 MB.** Un MP3 de 50 MB no se copia entero en
  memoria solo para poder firmarlo.
- **El audio entra en el ZIP como `Blob`, no como bytes.** El fichero se monta por
  partes, asÃ­ que el MP3 nunca se duplica. Y al abrirlo, el audio se reproduce
  con `<audio>` en *streaming* (`src/audio.js`), sin decodificarlo: decodificar
  una clase de 45 min serÃ­an unos 190 MB de RAM y matarÃ­a la app.

El viaje completo estÃ¡ probado de punta a punta en el smoke test: el MP3 entra por
su `<input>`, la app empaqueta, el `.cadence` se escribe en disco, se vuelve a
subir por el input de "Abrir clase" y se comprueba que la montaÃ±a, el nombre, las
notas y la duraciÃ³n vuelven intactos, que entra en pantalla completa y que **suena
sola**.

Y de punta a punta tambiÃ©n entre mÃ¡quinas, en un mÃ³vil de verdad: una clase
exportada en el ordenador (2,88 MB) abierta en el OnePlus 10T sonÃ³ sola, con la
duraciÃ³n exacta (3:00), los BPM del MP3 detectados y la informaciÃ³n al dÃ­a.

### Un detalle de Android que hay que conocer

El atributo `accept` del `<input type="file">` **no entiende de extensiones**: en
Android, el WebView lo traduce a filtros de tipo MIME y se queda solo con los
tipos. Una extensiÃ³n propia como `.cadence` no tiene MIME registrado, asÃ­ que el
explorador de archivos del sistema la reportaba como `application/octet-stream` y
la dejaba **en gris**: el usuario exportaba la clase, la pasaba al mÃ³vil y no
podÃ­a abrirla. Comprobado con el mismo fichero en las dos extensiones (la copia
`.zip` salÃ­a seleccionable y la `.cadence` no).

Por eso el `accept` incluye `application/octet-stream`. Que aparezcan mÃ¡s ficheros
de los previstos no importa: la app decide por el **contenido** (los bytes `PK`
de un ZIP, o un JSON) y, si no es una clase, avisa con un mensaje claro. Es ademÃ¡s
lo coherente con el diseÃ±o: el formato se reconoce por lo que lleva dentro, no por
cÃ³mo se llama.

Lo que hizo falta y no se ve en el ordenador:

- **`env(safe-area-inset-*)`** en la cabecera y en la barra inferior. La pÃ¡gina va
  de borde a borde, asÃ­ que sin esto la cabecera se queda debajo del reloj y la
  barra de intensidad debajo del gesto de navegaciÃ³n.
- **La interfaz es siempre oscura**, tambiÃ©n en la barra de estado. El tema de
  Android es `DayNight` por defecto (sigue al sistema) y el estilo de la barra en
  la configuraciÃ³n de Capacitor estÃ¡ invertido: `DARK` significa *texto oscuro*.
  `tools/android/android-theme.mjs` deja el tema escrito a mano, con el fondo de la ventana
  del color de la app, porque Android 15 fuerza el borde a borde e ignora
  `statusBarColor`. La franja del gesto de abajo sigue siendo gris, pero es el
  velo del sistema: la pantalla de inicio del mÃ³vil lo tiene igual.
- **"Toca" en vez de "haz clic"** en pantallas tÃ¡ctiles, y el aviso inicial de la
  grÃ¡fica se parte en dos lÃ­neas cuando no cabe en vertical (si no, se recortaba
  por el borde y se leÃ­a "intensid").

### iOS: fuera de alcance

Cadence se distribuye en Windows y Android. iOS se retirÃ³ del repositorio el
2026-10-09: el proyecto nunca se pudo compilar aquÃ­ (Apple exige Xcode en macOS) y
mantener un `ios/` que nadie puede abrir cuesta un plugin, un script de iconos y
un `Info.plist` que se desactualizan solos.

Si algÃºn dÃ­a hace falta, el camino estÃ¡ en el historial de Git
(`git show <commit>^:ios/` y `git log -- tools/make-ios-icons.mjs`), y hay que
tener en cuenta dos cosas que se Lost al borrarlo: Apple rechaza apps que solo
son una web sin nada nativo aÃ±adido, y el icono **no puede llevar canal alfa**.

## Zonas de intensidad

| Zona | Rango | Color |
| --- | --- | --- |
| Calor | 0â€“20 | azul |
| FÃ¡cil | 20â€“40 | verde |
| Ritmo | 40â€“60 | naranja |
| Intenso | 60â€“80 | rojo |
| MÃ¡ximo | 80â€“100 | rojo oscuro |

El relleno bajo la lÃ­nea toma el color de la zona por la que pasa cada segmento,
tanto en pantalla como en el PNG exportado.

## Dificultad de la clase

`stats.js` resume la clase con mÃ¡s detalle que el promedio, porque en spinning lo que
mata no es la media sino la variaciÃ³n. La nota sale de una puntuaciÃ³n 0-10 que suma
tres cosas:

- la **intensidad media** (Ã·10),
- la **variaciÃ³n** entre muestras (desviaciÃ³n tÃ­pica Ã·20, hasta 3 puntos): una clase
  plana es fÃ¡cil aunque sea larga,
- la **duraciÃ³n** (hasta 0,8 puntos): 45 min pesan algo mÃ¡s que 20.

| PuntuaciÃ³n | Dificultad |
| --- | --- |
| 8,5â€“10 | Extrema |
| 6,5â€“8,5 | Dura |
| 4,5â€“6,5 | Moderada |
| 0â€“4,5 | Suave |

Es orientativa, como el TSS y las kcal del resumen.


