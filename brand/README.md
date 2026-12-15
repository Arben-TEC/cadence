# Arben-Tec

Marca de Arben. Herramientas web pequeñas para trabajos grandes.

- **Nombre:** Arben-Tec
- **Dominio:** `arben-tec.com` (libre a fecha de creación)
- **Estructura:** una casa, muchos proyectos. Cada herramienta lleva codename.
- **Categoría:** *Ingeniería de herramientas*

## Por qué este nombre

Corta la palabra "técnica" y suena a rótulo de fábrica: cercano a *Vault-Tec* sin
copiar su marca. Es corto, se dicta igual, funciona en un dominio y no ata la casa a
un solo producto. La temática la pone la identidad visual, no el nombre, así que
dentro de cinco años el rollo atómico puede venirse abajo sin toca el nombre.

## Estructura de codenames

```
ARBEN-TEC // PROJECT CADENCE
```

El proyecto público (este, la gráfica de indoor) es **Cadence**. Los internos y los
que no lleguen a salir se numeran: `ARBEN-TEC // VAULT-01`.

Reservados: Omega · Isotope · Titan · Eclipse · Meridian · Cipher · Basalt · Ember ·
Vector · Argus · Kestrel · Sentinel · Delta

Un codename se usa una vez y no se reutiliza, aunque el proyecto muera.

## Identidad visual

**Isotipo:** tuerca hexagonal con taladro circular y marca de índice arriba. Es
hardware (tuerca), es una rueda de bóveda y es un gauge. Se lee a 16 px porque son
contornos cerrados y trazos gruesos.

| Fichero | Uso |
|---|---|
| `favicon.svg` | Pestaña y favicon. Versión **maciza** con agujero: a 16 px un contorno de 1 px se emborrona. |
| `icon.svg` | Isotipo a partir de 24 px. Versión de línea, con la marca de índice. |
| `logo.svg` | Lockup horizontal: isotipo + logotipo + descriptor. |
| `landing.html` | Página de marca, un solo fichero, sin dependencias. |

### Paleta

| Nombre | Hex | Uso |
|---|---|---|
| Terminal | `#33FF66` | Color de marca. Texto de énfasis, iconos, bordes. |
| Void | `#0B0F0C` | Fondo. Casi negro con un punto verde. |
| Alerta | `#FFB000` | Un solo uso por pantalla: lo que requiere atención. |
| Acero | `#8A8F88` | Texto secundario, metadatos, rótulos. |
| Papel | `#E8F5EC` | Texto principal. Blanco con un punto verde. |

Cuatro tonos. Si necesitas un quinto, probablemente estás decorando en vez de
informando.

### Tipografía

- **Display — [VT323](https://fonts.google.com/specimen/VT323):** títulos, rótulos,
  cifras grandes. Es una fuente determinal, deliberadamente.
- **Texto — [IBM Plex Mono](https://fonts.google.com/specimen/IBM+Plex+Mono):** todo
  lo que se lee de verdad. Tablas, datos, puntos de intensidad.

Las dos son open source (OFL) y autoalojables. Nada de tipografías decorativas: si no
es monoespaciada, no es Arben-Tec.

### Tono

- Mayúsculas con `letter-spacing` amplio para rótulos; minúsculas para texto.
- Snippets de terminal: `// comentario`, `— dato`.
- Sin emojis en la marca. Sin degradados. Sin sombras. Todo plano y rotulado.
- Se habla en español, y se dice "tú".

## Legal

**No usar:** Fallout, Vault-Tec, Pip-Boy, Brotherhood of Steel, Nuka-Cola,
Roentgenium, Institute, Railroad. Son marcas de Bethesda y esto es una marca
destinada a vender.

**Sí usar:** era atómica, retro-futurismo, terminal verde, bóveda, cinta de peligro,
contador Geiger, rótulo técnico. Son fórmulas visuales de la época, libres de
titularidad.

Antes de imprimir o registrar nada: comprobar el historial del dominio en la ICANN
(`https://lookup.icann.org`) y la EUIPO (marca de la UE) para "Arben" y "Arben-Tec".
Aquí no se ha hecho esa búsqueda.

## Si añades un proyecto

1. Copia la identidad: fondo Void, verde Terminal, IBM Plex Mono, scanlines suaves.
2. Ponle codename: `ARBEN-TEC // PROJECT <CODEWORD>`.
3. Enlaza desde `landing.html`, en la tarjeta de proyectos.
4. No cambies el isotipo ni la paleta. Si hace falta algo más, se añade.
