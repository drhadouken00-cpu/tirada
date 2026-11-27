# Tirada — dados 3D para juegos de rol (Hito 1)

Vite + JavaScript (ES modules) + Three.js + cannon-es. Todo en español, todo local (localStorage).

## Ejecutar
```bash
npm install
npm run dev        # desarrollo  → http://localhost:5173/
npm run build      # producción  → dist/
npm run preview    # sirve dist/ → http://localhost:5173/
npm test           # vitest (geometría, RNG, reglas, física, persistencia)
```

## Garantía de equidad
1. `rng.js` (crypto.getRandomValues, muestreo por rechazo) decide los valores **antes** de nada.
2. `rules.js` interpreta esos valores.
3. `physics.js` simula el lanzamiento completo por adelantado (en un Web Worker), detecta el slot superior
   de cada cuerpo en reposo y calcula una **rotación de simetría** del poliedro que se aplica a la malla
   visual respecto al cuerpo: la forma es idéntica y la cara superior pasa a mostrar el valor decidido.
4. `render.js` reproduce la trayectoria; al terminar `main.js` verifica cara visible == valor registrado
   (`window.__tirada.lastCheck`). Calidad, fricción, rebote, etc. no influyen en la probabilidad.

## Estructura
```
src/
  rng.js                RNG justo (crypto)
  roll.js               grupos → dados → valores → interpretación (sin DOM)
  rules.js              motor de reglas: sum, fate, pool (umbral, éxitos, críticos, pifias, combos, por color), pending
  physics.js            simulación cannon-es + offsets de malla + poses de reposo
  physics.worker.js     worker de simulación; physicsClient.js = cliente con respaldo en hilo principal
  render.js             escena Three.js (tapete de fieltro, paredes, luces/sombras, reproducción)
  audio.js              impactos sintetizados con WebAudio
  store.js              preferencias, historial (50), sets personalizados
  assets.js             carga genérica de imágenes + hook de repintado
  appearance.js         paleta → color del juego → PNG por cara del juego → overrides del set (editor futuro)
  dice/types.js         catálogo d4 d6 d8 d10 d12 d20 dF
  dice/geometry.js      poliedros reales (d10 = trapezoedro pentagonal), UV por cara, simetrías
  dice/faces.js         mapeo slot → valor, FaceSpec (modelo para el editor de caras)
  dice/faceTextures.js  textura canvas POR CARA (número/símbolo o PNG con escala/posición/rotación)
  data/games.js         configuración de juegos;  data/colors.js  paleta con nombres
  ui/                   selector de juegos, panel de preparación, resultado, historial, ajustes
public/assets/<juego>/  assets del usuario normalizados (ver scripts/import_assets.py y manifest.json)
tests/                  vitest
```

## Añadir assets
Coloca los PNG en `public/assets/<juego>/...` y apúntalos desde `src/data/games.js`
(`logo`, `faceImages.pattern` con `{v}`, `colors[].bodyImage`, `symbolAssets`). Si una imagen no existe
se usa el contenido generado. `scripts/import_assets.py` regenera los assets desde las fuentes originales.

## Hito 2
- Panel «Sistema» integrado en el tapete (`src/ui/boardPanel.js`, `src/system.js`), declarado por juego en
  `game.system`; valores persistidos por juego (`prefs.systemByGame`) y guardados en el historial.
  - Fate Condensado: Habilidad + bonus + Dificultad (escalera), aumentos y desenlace.
  - D&D: modificador, Normal/Ventaja/Desventaja (ajusta a 2d20), CD opcional, 20/1 naturales.
  - V20: dificultad + interruptores del efecto del 1. Hombre Lobo: Cacería, Réquiem, Wraith: Ruido, Cazador y Veritas usan el sistema de El Réquiem (src/wod.js): la dificultad (0–5) resta dados, 8–10 es un éxito, el 1 no cancela, pifia si no hay éxitos y sale un 1; si la reserva queda en 0 se tira un dado de azar.
  - V5 (reglas oficiales): Reserva, Hambre (≤ reserva, ≤ 5), Dificultad, color de dados normales;
    parejas de 10 = 4 éxitos, crítico sucio, fallo bestial, fallo total, margen; chequeo de Despertar.
- Dados +25 % (`DIE_SCALE`), caras PNG con placa/halo de legibilidad (`legibility` por color).

## Web / PWA
La app es una PWA instalable. En producción se publica en GitHub Pages:

https://drhadouken00-cpu.github.io/tirada/

Tras el primer visitazo puedes instalarla en el móvil o el PC (Añadir a la pantalla de inicio / Instalar aplicación) y usarla sin conexión. El service worker cachea el cascarón y los assets de los juegos.

```bash
npm run build      # genera dist/ con manifest, iconos y precache
npm run preview    # comprueba el build en local
```
