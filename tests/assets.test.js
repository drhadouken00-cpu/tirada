import { describe, it, expect } from 'vitest';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { GAMES, getGame } from '../src/data/games.js';

const PUB = join(__dirname, '..', 'public');
const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
/** Todas las rutas de assets que usan los juegos (logos, texturas, símbolos, caras PNG). */
function usedPaths() {
  const out = new Set();
  for (const g of GAMES) {
    if (g.logo) out.add(g.logo);
    for (const c of g.colors) if (c.bodyImage) out.add(c.bodyImage);
    const fs = g.faceSymbols;
    if (fs) for (const m of [fs.images || {}, ...Object.values(fs.imagesByColor || {})]) Object.values(m).forEach((p) => out.add(p));
    if (g.faceImages) for (let v = 1; v <= (g.faceImages.types.includes('d20') ? 20 : 10); v++) out.add(g.faceImages.pattern.replace('{v}', v));
  }
  return [...out];
}

describe('limpieza de assets', () => {
  it('ningún juego tiene símbolos recibidos pendientes de asignar', () => {
    expect(GAMES.some((g) => g.symbolAssets)).toBe(false);
  });
  it('V20, V5 y Réquiem siguen siendo juegos distintos con sus dados', () => {
    expect(['v20', 'v5', 'requiem'].map((id) => getGame(id).id)).toEqual(['v20', 'v5', 'requiem']);
    expect(getGame('requiem').colors.map((c) => c.id)).toEqual(['negro', 'rojo']);
  });
  it('todo lo que usan los dados y logos existe en public/', () => {
    const missing = usedPaths().filter((p) => !existsSync(join(PUB, p)));
    expect(missing).toEqual([]);
  });
  it('no se publican assets sin asignar ni alternativos antiguos', () => {
    const files = walk(join(PUB, 'assets')).map((f) => f.slice(PUB.length + 1));
    const bad = files.filter((f) => /logo-anterior|sin-asignar|calavera-blanco|requiem\/symbols|hl\/symbols\/(src\/|critico\.png|exito-real|exito\.jpg|pifia\.png)|dientez|Skull|cazador\/symbols\/exito\.jpg|logo-banner|logo-alt|logo-tall|requiem\/logo\.jpg/.test(f));
    expect(bad).toEqual([]);
  });
  it('assets integrados en WebP (APK ligero) y rutas antiguas .png/.jpg redirigidas', async () => {
    const files = walk(join(PUB, 'assets')).map((f) => f.slice(PUB.length + 1)).filter((f) => !f.endsWith('.json'));
    expect(files.filter((f) => !f.endsWith('.webp'))).toEqual([]);
    const { builtinPath } = await import('../src/assets.js');
    expect(builtinPath('assets/dnd/faces/7.png')).toBe('assets/dnd/faces/7.webp');
    expect(builtinPath('assets/v5/body-negro.jpg')).toBe('assets/v5/body-negro.webp');
    expect(builtinPath('idb:abc')).toBe('idb:abc');
    expect(builtinPath('data:image/png;base64,xx')).toBe('data:image/png;base64,xx');
  });
});

