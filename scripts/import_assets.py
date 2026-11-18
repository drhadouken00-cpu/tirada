#!/usr/bin/env python3
"""
import_assets.py — Copia (sin mover) y normaliza los assets del usuario hacia
public/assets/<juego>/... con rutas ASCII limpias.

Uso:  python3 scripts/import_assets.py "/workspace/uploads/assets_raw/Dice Launcher"
Requiere Pillow (+ pillow-avif-plugin opcional).

Normalización:
  - Recorte al contenido opaco (bbox alfa > 16) + margen uniforme, para que
    el ajuste "contain" en la cara use la proporción real del glifo.
  - Nunca se deforma: sólo se reduce proporcionalmente (lado máx.).
  - Se conserva la transparencia (PNG RGBA).
  - JPG sin transparencia: los símbolos negro-sobre-blanco se convierten a
    PNG con alfa por luminancia (el original se guarda en src/).
"""
import json, shutil, sys
from pathlib import Path
from PIL import Image
try:
    import pillow_avif  # noqa: F401
except Exception:
    pass

SRC = Path(sys.argv[1] if len(sys.argv) > 1 else '/workspace/uploads/assets_raw/Dice Launcher')
OUT = Path(__file__).resolve().parent.parent / 'public' / 'assets'
manifest = []


def crop_alpha(im, pad=0.04, thr=16):
    im = im.convert('RGBA')
    bbox = im.getchannel('A').point(lambda a: 255 if a > thr else 0).getbbox()
    if bbox:
        im = im.crop(bbox)
    p = int(max(im.size) * pad)
    canvas = Image.new('RGBA', (im.width + 2 * p, im.height + 2 * p), (0, 0, 0, 0))
    canvas.paste(im, (p, p))
    return canvas


LOGO_PAD = 0  # logos del selector: recorte ajustado al contenido visible (el margen lo pone la ficha)


def logo_crop(im):
    """Recorta el margen transparente de un logo hasta su contenido visible."""
    return crop_alpha(im, LOGO_PAD, thr=24)


def unpremultiply_black(im):
    """Logo opaco sobre fondo negro → RGBA (alfa = brillo máximo, color des-premultiplicado).
    Compuesto sobre negro reproduce exactamente el original; sobre fondos oscuros, sin rectángulo."""
    im = im.convert('RGB')
    px = list(im.getdata())
    out = []
    for r, g, b in px:
        a = max(r, g, b)
        out.append((0, 0, 0, 0) if a == 0 else (r * 255 // a, g * 255 // a, b * 255 // a, a))
    res = Image.new('RGBA', im.size)
    res.putdata(out)
    return res


def shrink(im, max_side):
    if max(im.size) > max_side:
        im = im.copy()
        im.thumbnail((max_side, max_side), Image.LANCZOS)
    return im


def save(im, rel, src, note=''):
    dst = OUT / rel
    dst.parent.mkdir(parents=True, exist_ok=True)
    if dst.suffix == '.jpg':
        im.convert('RGB').save(dst, quality=88, optimize=True)
    else:
        im.save(dst, optimize=True)
    manifest.append({'src': str(src.relative_to(SRC)), 'dst': f'assets/{rel}', 'size': im.size, 'note': note})


def copy_raw(src, rel):
    dst = OUT / rel
    dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(src, dst)


def luminance_to_alpha(im, ink=(0, 0, 0)):
    """Símbolo oscuro sobre fondo claro → símbolo con alfa (fondo transparente)."""
    g = im.convert('L')
    alpha = g.point(lambda v: max(0, min(255, int((235 - v) * 255 / 175))))
    out = Image.new('RGBA', im.size, ink + (0,))
    out.putalpha(alpha)
    return out


def remove_fake_checker(im):
    """Elimina un fondo de "cuadros de transparencia" incrustado (grises/blancos
    poco saturados conectados con el borde) mediante relleno por inundación."""
    im = im.convert('RGBA')
    corner = im.convert('RGB').crop((0, 0, 40, 40))
    checker = {c for _, c in sorted(corner.getcolors(4096) or [], reverse=True)[:2]}
    px = im.load()
    w, h = im.size
    def bg(c):
        r, g, b, _ = c
        return min(r, g, b) > 185 and max(r, g, b) - min(r, g, b) < 18
    seen = bytearray(w * h)
    stack = [(x, y) for x in range(w) for y in (0, h - 1)] + [(x, y) for y in range(h) for x in (0, w - 1)]
    while stack:
        x, y = stack.pop()
        i = y * w + x
        if seen[i]:
            continue
        seen[i] = 1
        if not bg(px[x, y]):
            continue
        px[x, y] = (0, 0, 0, 0)
        for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if 0 <= nx < w and 0 <= ny < h and not seen[ny * w + nx]:
                stack.append((nx, ny))
    # Zonas encerradas (p. ej. dentro de letras): quitar los 2 colores exactos del damero
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a and (r, g, b) in checker:
                px[x, y] = (0, 0, 0, 0)
    return im


def remove_noisy_checker(im, core_tol=9, min_bg=60):
    """Fondo de «cuadros de transparencia» FALSO remuestreado (cuadros irregulares, grises no
    exactos, halos en las aristas). Fondo = píxeles neutros casi iguales a uno de los dos tonos
    del damero (+ sus transiciones), conectados con el borde o en huecos grandes (dentro de
    letras). Islas pequeñas parecidas al gris del damero dentro del logo se conservan.
    Borde suave (2 px) con color des-mezclado respecto al fondo local."""
    import numpy as np
    from scipy import ndimage as ndi
    rgb = np.asarray(im.convert('RGB')).astype(np.float32)
    h, w, _ = rgb.shape
    L = rgb.mean(axis=2)
    sat = rgb.max(axis=2) - rgb.min(axis=2)
    band = 16
    border = np.zeros((h, w), bool)
    border[:band] = border[-band:] = True
    border[:, :band] = border[:, -band:] = True
    vals = L[border & (sat < 10)]
    hist, _ = np.histogram(vals, bins=256, range=(0, 256))
    hist = ndi.gaussian_filter1d(hist.astype(float), 2)
    peaks = [i for i in range(1, 255) if hist[i] >= hist[i - 1] and hist[i] > hist[i + 1]]
    lo, hi = sorted(sorted(peaks, key=lambda i: -hist[i])[:2])
    dist = np.minimum(np.abs(L - lo), np.abs(L - hi))
    core = (sat < core_tol) & (dist < core_tol)
    between = (sat < 14) & (L > lo - 12) & (L < hi + 12)
    cand = core | (between & ndi.binary_dilation(core, iterations=2))
    lab, n = ndi.label(cand)
    sizes = ndi.sum(np.ones_like(L), lab, index=np.arange(1, n + 1))
    touching = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
    keep = np.zeros(n + 1, bool)
    for i, s in enumerate(sizes, 1):
        keep[i] = (i in touching) or s >= min_bg
    bg = keep[lab]
    # Motas sueltas de primer plano (ruido del damero) en el fondo
    flab, fn = ndi.label(~bg)
    fs = ndi.sum(np.ones_like(L), flab, index=np.arange(1, fn + 1))
    small = np.zeros(fn + 1, bool)
    small[1:] = fs < 30
    bg |= small[flab]
    # Fondo local (para des-mezclar el borde): media de los píxeles de fondo cercanos
    wsum = ndi.gaussian_filter(bg.astype(np.float32), 3)
    Bl = ndi.gaussian_filter(np.where(bg, L, 0).astype(np.float32), 3) / np.maximum(wsum, 1e-3)
    Bl = np.where(wsum > 1e-3, Bl, (lo + hi) / 2)
    # Alfa: 0 en el fondo; rampa de 2 px en el contorno según la distancia al gris local
    near = ndi.binary_dilation(bg, iterations=2) & ~bg
    dev = np.maximum(sat, np.abs(L - Bl))
    alpha = np.ones((h, w), np.float32)
    alpha[bg] = 0
    alpha[near] = np.clip(dev[near] / 40.0, 0.15, 1)
    alpha = np.where(bg, 0, alpha)
    a = np.maximum(alpha, 1e-3)[..., None]
    col = np.clip((rgb - (1 - a) * Bl[..., None]) / a, 0, 255)
    out = np.dstack([np.where(alpha[..., None] > 0, col, 0), alpha * 255]).astype(np.uint8)
    return Image.fromarray(out, 'RGBA')


# Logos nuevos (lote logos_new): sustituyen a los anteriores (que ya no se publican)
# Copia en bruto en assets_raw/logos_new (si no existe, se lee de uploads)
_RAW_LOGOS = Path(__file__).resolve().parent.parent / 'assets_raw' / 'logos_new'
LOGOS_NEW = Path(sys.argv[4] if len(sys.argv) > 4 else (_RAW_LOGOS if _RAW_LOGOS.exists() else '/workspace/uploads/logos_new'))
NEW_LOGOS = {'hl': 'logo_hombrelobo.png', 'cazador': 'logo_cazador.png', 'wraith': 'logo_wraith.png', 'wyrd': 'logo_wyrd.png'}


def has_real_alpha(im):
    """¿PNG con transparencia REAL (borde mayoritariamente transparente)? Entonces no hay damero que quitar."""
    import numpy as np
    if im.mode not in ('RGBA', 'LA', 'PA'):
        return False
    a = np.asarray(im.convert('RGBA'))[..., 3]
    edge = np.concatenate([a[:8].ravel(), a[-8:].ravel(), a[:, :8].ravel(), a[:, -8:].ravel()])
    return (edge < 24).mean() > 0.9


def logo_dst(game):
    """Destino del logo antiguo: None (no se publica) si hay uno nuevo para ese juego."""
    return None if (LOGOS_NEW / NEW_LOGOS.get(game, '-')).exists() else f'{game}/logo.png'


# ---------------------------------------------------------------- D&D
d = SRC / 'Dungeon and dragons'
for v in range(1, 11):
    save(shrink(crop_alpha(Image.open(d / f'{v}.png')), 512), f'dnd/faces/{v}.png', d / f'{v}.png')
for v in range(11, 21):
    save(shrink(crop_alpha(Image.open(d / 'd11_20' / f'{v}.png')), 512), f'dnd/faces/{v}.png', d / 'd11_20' / f'{v}.png')
for v in range(0, 10):  # dígitos sueltos para composiciones futuras (p. ej. d10 0–9, d100)
    save(shrink(crop_alpha(Image.open(d / f'{v}.png')), 512), f'dnd/digits/{v}.png', d / f'{v}.png', 'dígito suelto (composición futura)')
save(shrink(logo_crop(Image.open(d / 'Logo.png')), 640), 'dnd/logo.png', d / 'Logo.png')

# ---------------------------------------------------------------- V20
v = SRC / 'Vampiro la mascarada'
for n in range(1, 11):
    save(shrink(crop_alpha(Image.open(v / f'{n}.png')), 512), f'v20/faces/{n}.png', v / f'{n}.png')
save(shrink(Image.open(v / 'dado.png').convert('RGB'), 1024), 'v20/body-marble.jpg', v / 'dado.png', 'textura de mármol verde (cuerpo)')
save(shrink(logo_crop(Image.open(v / 'mascarada logo.png')), 640), 'v20/logo.png', v / 'mascarada logo.png')

# ---------------------------------------------------------------- Fate
f = SRC / 'Fate'
save(shrink(logo_crop(Image.open(f / 'Fate.png')), 640), 'fate/logo.png', f / 'Fate.png')
# (fate.webp: variante opaca no usada → no se publica)

# ---------------------------------------------------------------- Hombre Lobo · La Caza
h = SRC / 'Hombre lovo Caceria'
if logo_dst('hl'):
    save(shrink(logo_crop(Image.open(h / 'hombre lobo logo.png')), 640), logo_dst('hl'), h / 'hombre lobo logo.png')
# (Símbolos negros antiguos del primer lote: no usados → ya no se publican; los del dado salen de hl_raw)

# ---------------------------------------------------------------- Vampiro: el Réquiem (no está en el PRD)
r = SRC / 'Vampiroel requiem'
# (Símbolos antiguos del Réquiem no usados: sus dados usan los símbolos de V5 → ya no se publican)
save(shrink(logo_crop(unpremultiply_black(Image.open(r / 'requiem logo.png'))), 640), 'requiem/logo.png', r / 'requiem logo.png', 'fondo negro → alfa (des-premultiplicado), recortado')

# ---------------------------------------------------------------- Cazador: la Justicia (no está en el PRD)
c = SRC / 'Cazador justicia'
if logo_dst('cazador'):
    save(shrink(logo_crop(Image.open(c / 'hunter the reckoning.webp')), 640), logo_dst('cazador'), c / 'hunter the reckoning.webp', 'texto negro')
# (Hunter the reckoning.avif: variante fotográfica no usada → no se publica)

# ---------------------------------------------------------------- Wraith · Ruido
w = SRC / 'Wraith Ruido'
if logo_dst('wraith'):
    save(shrink(logo_crop(remove_fake_checker(Image.open(w / 'Wraith Ruido logo.png'))), 640), logo_dst('wraith'), w / 'Wraith Ruido logo.png', 'fondo de cuadros incrustado eliminado')

# ---------------------------------------------------------------- Vampiro 5ª edición (lote 2: /workspace/uploads/v5_raw)
V5 = Path(sys.argv[2] if len(sys.argv) > 2 else '/workspace/uploads/v5_raw')
if V5.exists():
    def v5save(im, rel, src, note=''):
        dst = OUT / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        if dst.suffix == '.jpg':
            im.convert('RGB').save(dst, quality=90, optimize=True)
        else:
            im.save(dst, optimize=True)
        manifest.append({'src': f'v5_raw/{src.name}', 'dst': f'assets/{rel}', 'size': im.size, 'note': note})

    def crop_margin(im, frac):
        w, h = im.size
        m = int(min(w, h) * frac)
        return im.crop((m, m, w - m, h - m))

    # Cuerpo de los dados normales (negro): textura completa, sin bordes
    neg = Image.open(V5 / 'dado negro.jpg').convert('RGB')
    # Aclarado suave (gamma) para que se vea el grano sin dejar de ser negro
    neg = crop_margin(neg, 0.02).point(lambda v: int(255 * (v / 255) ** 0.78 + 6))
    v5save(neg, 'v5/body-negro.jpg', V5 / 'dado negro.jpg', 'textura cuerpo dados normales (aclarada: gamma 0.78 +6)')
    # Cuerpo de Hambre (rojo): se recorta el borde oscuro/viñeta de la imagen
    roj = Image.open(V5 / 'dado rojo.jpg').convert('RGB')
    v5save(crop_margin(roj, 0.08), 'v5/body-rojo.jpg', V5 / 'dado rojo.jpg', 'textura cuerpo Hambre (borde oscuro recortado 8 %)')
    # Logo principal: título oficial ancho (~3:1). Los logos alternativos (alto / contorno) no se publican.
    if (V5 / 'titulo.png').exists():
        v5save(shrink(logo_crop(Image.open(V5 / 'titulo.png')), 900), 'v5/logo.png', V5 / 'titulo.png', 'logo del selector (título oficial ancho)')
    else:
        v5save(shrink(logo_crop(Image.open(V5 / 'vampiro_5ed_transparent.png')), 640), 'v5/logo.png', V5 / 'vampiro_5ed_transparent.png', 'logo del selector')
    # 'mascarada logo.png' de este lote es el mismo archivo que el logo de V20: se ignora

# ---------------------------------------------------------------- V5 · símbolos de caras (lote 3: /workspace/uploads/v5_raw2)
# Los PNG de origen NO tienen transparencia real (cuadros grises «falsos» incrustados o fondo negro):
# se extrae la forma por brillo con una rampa suave (alfa antialiasada) y se limpian motas sueltas.
# v5_raw3 es el conjunto V5 vigente (sustituye a v5_raw2); los logos alternativos siguen en v5_raw.
V5S = Path(sys.argv[3] if len(sys.argv) > 3 else '/workspace/uploads/v5_raw3')


def ramp_lut(lo, hi, invert=False):
    """LUT 0..255 → alfa: 0 por debajo de lo, 255 por encima de hi, lineal entre medias (smoothstep)."""
    out = []
    for v in range(256):
        t = min(1.0, max(0.0, (v - lo) / (hi - lo)))
        t = t * t * (3 - 2 * t)
        out.append(int(round(255 * ((1 - t) if invert else t))))
    return out


def extract_shape(im, lo, hi, dark=False, despeckle=3):
    """Forma clara (o oscura si dark) sobre fondo falso → alfa suave, recortada a su contenido."""
    from PIL import ImageFilter
    im = im.convert('RGB')
    # Blanco: el canal mínimo (lo blanco es blanco en los tres); negro: el canal máximo
    r, g, b = im.split()
    from PIL import ImageChops
    key = ImageChops.lighter(ImageChops.lighter(r, g), b) if dark else ImageChops.darker(ImageChops.darker(r, g), b)
    alpha = key.point(ramp_lut(lo, hi, invert=dark))
    # Limpieza de motas: máscara «abierta» y dilatada; fuera de ella el alfa se anula
    mask = alpha.point(lambda a: 255 if a > 127 else 0)
    # despeckle < 3: sin apertura (PIL no admite filtros de tamaño 1)
    opened = mask.filter(ImageFilter.MinFilter(despeckle)).filter(ImageFilter.MaxFilter(despeckle)) if despeckle >= 3 else mask
    keep = opened.filter(ImageFilter.MaxFilter(9))
    alpha = ImageChops.multiply(alpha, keep)
    bbox = opened.getbbox()
    shape = Image.new('RGBA', im.size, (255, 255, 255, 0))
    shape.putalpha(alpha)
    return shape.crop(bbox) if bbox else shape


def recolor(shape, rgb):
    """Símbolo monocromo: mismo alfa, otro color."""
    out = Image.new('RGBA', shape.size, rgb + (0,))
    out.putalpha(shape.getchannel('A'))
    return out


def pad_square(im, pad=0.03):
    """Lienzo cuadrado transparente (centra la forma; conserva su proporción)."""
    side = int(max(im.size) * (1 + 2 * pad))
    c = Image.new('RGBA', (side, side), (0, 0, 0, 0))
    c.paste(im, ((side - im.width) // 2, (side - im.height) // 2))
    return c


if V5S.exists():
    WHITE, BLACK = (255, 255, 255), (12, 10, 10)

    def symsave(im, rel, src, note):
        im = shrink(pad_square(im), 512)
        dst = OUT / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        im.save(dst, optimize=True)
        manifest.append({'src': f'{V5S.name}/{src}', 'dst': f'assets/{rel}', 'size': im.size, 'note': note})

    # Cuadros falsos: grises 112–208; el símbolo es blanco puro → rampa 212..246 sobre el canal mínimo
    exito = extract_shape(Image.open(V5S / 'Exito.png'), 212, 246)
    critico = extract_shape(Image.open(V5S / 'Critico.png'), 212, 246, despeckle=3)
    # Ankh negro sobre blanco/cuadros claros (≥ 224) → canal máximo, rampa invertida 70..190
    ankh_hambre = extract_shape(Image.open(V5S / 'exito dado rojo.jpg'), 70, 190, dark=True)
    # Hambre 1 y 10: PNG dedicados con transparencia real (negro) → solo recorte al contenido
    crit_hambre = logo_crop(Image.open(V5S / 'Critico Dado rojo.png'))
    pifia_hambre = logo_crop(Image.open(V5S / 'Pifia dado rojo.png'))

    symsave(exito, 'v5/symbols/exito-blanco.png', 'Exito.png', 'éxito (6–9) dado normal negro; cuadros falsos eliminados')
    symsave(recolor(exito, BLACK), 'v5/symbols/exito-negro.png', 'Exito.png', 'éxito recoloreado a negro (dado normal blanco)')
    symsave(critico, 'v5/symbols/critico-blanco.png', 'Critico.png', 'crítico (10) dado normal negro; cuadros falsos eliminados')
    symsave(recolor(critico, BLACK), 'v5/symbols/critico-negro.png', 'Critico.png', 'crítico recoloreado a negro (dado normal blanco)')
    symsave(recolor(ankh_hambre, BLACK), 'v5/symbols/exito-hambre.png', 'exito dado rojo.jpg', 'éxito (6–9) de Hambre: ankh negro, cuadros falsos eliminados')
    symsave(crit_hambre, 'v5/symbols/critico-hambre.png', 'Critico Dado rojo.png', 'crítico (10) de Hambre: fauces negras')
    symsave(pifia_hambre, 'v5/symbols/pifia-hambre.png', 'Pifia dado rojo.png', 'calavera (1) de Hambre: calavera negra goteando')

# ---------------------------------------------------------------- Logos nuevos (logos_new)
# RGB con damero FALSO remuestreado → alfa real; recorte al contenido visible; 640 px como el resto.
for game, fname in NEW_LOGOS.items():
    src = LOGOS_NEW / fname
    if not src.exists():
        continue
    raw = Image.open(src)
    real = has_real_alpha(raw)   # p. ej. Wyrd: ya trae alfa real (sólo recorte + tamaño)
    im = logo_crop(raw.convert('RGBA') if real else remove_noisy_checker(raw))
    dst = OUT / game / 'logo.png'
    dst.parent.mkdir(parents=True, exist_ok=True)
    im = shrink(im, 640)
    im.save(dst, optimize=True)
    manifest.append({'src': f'logos_new/{fname}', 'dst': f'assets/{game}/logo.png', 'size': im.size,
                     'note': 'logo nuevo del selector; ' + ('transparencia real, recortado' if real else 'damero falso eliminado')})

# ---------------------------------------------------------------- Veritas: cometa del d10 (assets_raw/veritas)
# De la red desplegada «wrapper del dado.png» se extraen 2 cometas completas de la fila inferior,
# enderezadas a la cometa de nuestro d10 (homografía por 4 esquinas; punta reconstruida bajo la pestaña).
VER_RAW = Path(__file__).resolve().parent.parent / 'assets_raw' / 'veritas' / 'wrapper del dado.png'
if VER_RAW.exists():
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from veritas_tile import kite_tile, KITES
    for key in KITES:
        tile, info = kite_tile(VER_RAW, key, size=1024)
        tile = tile.resize((768, 768), Image.LANCZOS)
        dst = OUT / 'veritas' / f'kite-{key}.jpg'
        dst.parent.mkdir(parents=True, exist_ok=True)
        tile.save(dst, quality=90, optimize=True)
        manifest.append({'src': 'assets_raw/veritas/wrapper del dado.png', 'dst': f'assets/veritas/kite-{key}.jpg', 'size': tile.size,
                         'note': f'cometa {key} enderezada a la cara del d10 (esquinas {info})'})

# ---------------------------------------------------------------- Réquiem: reutiliza los archivos de V5
# (sin duplicar): textura v5/body-negro.jpg y símbolos v5/symbols/exito-blanco.png / critico-blanco.png
for rel in ['v5/body-negro.jpg', 'v5/symbols/exito-blanco.png', 'v5/symbols/critico-blanco.png']:
    if (OUT / rel).exists():
        manifest.append({'src': f'(compartido) assets/{rel}', 'dst': f'assets/{rel}', 'size': None,
                         'note': 'también usado por Vampiro: el Réquiem (dado negro: 8–9 ankh, 10 crítico)'})

# ---------------------------------------------------------------- Hombre Lobo: Cacería · dado (lote hl_raw)
# Cuerpo de granito + símbolos negros sobre blanco (JPG sin alfa) → alfa real, recoloreados a BLANCO.
HLR = Path(sys.argv[5] if len(sys.argv) > 5 else '/workspace/uploads/hl_raw')
RAW_KEEP = OUT.parent.parent / 'assets_raw'   # copias de los originales (fuera de public/: no se publican)
if HLR.exists():
    import statistics

    def border_median(im, band=12):
        L = im.convert('L')
        w, hh = L.size
        px = [L.getpixel((x, y)) for x in range(0, w, 3) for y in list(range(band)) + list(range(hh - band, hh))]
        px += [L.getpixel((x, y)) for y in range(0, hh, 3) for x in list(range(band)) + list(range(w - band, w))]
        return statistics.median(px)

    def hl_symbol(name):
        im = Image.open(HLR / name).convert('RGB')
        bg = border_median(im)                       # blanco / gris claro del fondo
        ink = sorted(im.convert('L').getdata())[int(im.width * im.height * 0.01)]  # tinta (1.er percentil)
        lo, hi = ink + 0.35 * (bg - ink), bg - 0.12 * (bg - ink)
        shape = extract_shape(im, int(lo), int(hi), dark=True, despeckle=3)
        return recolor(shape, (246, 244, 240))       # blanco cálido muy claro

    def hlsave(im, rel, src, note):
        dst = OUT / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        if dst.suffix == '.jpg':
            im.convert('RGB').save(dst, quality=90, optimize=True)
        else:
            im.save(dst, optimize=True)
        manifest.append({'src': f'hl_raw/{src}', 'dst': f'assets/{rel}', 'size': im.size, 'note': note})

    for name, slug, note in [('exito real.jpg', 'exito-blanco', 'éxito (8–9): cabeza de lobo'),
                             ('critico.jpg', 'critico-blanco', 'crítico (10): lobo de tres cabezas'),
                             ('Pifia.jpg', 'pifia-blanco', 'pifia (1): ojo con púas')]:
        hlsave(shrink(pad_square(hl_symbol(name)), 512), f'hl/symbols/{slug}.png', name, note + '; fondo → alfa, recoloreado a blanco')
    # Granito: oscurecido un poco para que los símbolos blancos contrasten (sin perder el grano)
    gran = Image.open(HLR / 'textura dado.png').convert('RGB')
    m = int(min(gran.size) * 0.02)
    gran = gran.crop((m, m, gran.width - m, gran.height - m)).point(lambda v: int(255 * (v / 255) ** 1.3 * 0.7))
    hlsave(shrink(gran, 1024), 'hl/body-granito.jpg', 'textura dado.png', 'cuerpo del dado (granito oscurecido: gamma 1.3 ×0.7)')
    RAW_KEEP.joinpath('hl').mkdir(parents=True, exist_ok=True)
    for name in ['textura dado.png', 'exito real.jpg', 'critico.jpg', 'Pifia.jpg']:
        shutil.copy2(HLR / name, RAW_KEEP / 'hl' / name)

# ---------------------------------------------------------------- Hombre Lobo: dado de RABIA (lote hl_raw2)
# Piel PREPARADA (no seleccionable): cuerpo de roca con grietas de lava + símbolos blancos.
HLR2 = Path(sys.argv[6] if len(sys.argv) > 6 else '/workspace/uploads/hl_raw2')
from PIL import ImageFilter as _IF  # noqa: E402
def dark_outline(shape, px=None, opacity=0.8, color=(8, 4, 4)):
    """Contorno/sombra oscura sutil bajo el símbolo (legible sobre las grietas rojas brillantes)."""
    px = px or max(3, int(max(shape.size) * 0.008))
    pad = px * 3
    c = Image.new('RGBA', (shape.width + 2 * pad, shape.height + 2 * pad), (0, 0, 0, 0))
    c.paste(shape, (pad, pad), shape)
    a = c.getchannel('A')
    halo = a.filter(_IF.MaxFilter(2 * px + 1)).filter(_IF.GaussianBlur(px * 0.6))
    halo = halo.point(lambda v: int(v * opacity))
    out = Image.new('RGBA', c.size, tuple(color) + (0,))
    out.putalpha(halo)
    out.alpha_composite(c)
    return out


if HLR2.exists():
    from PIL import ImageFilter, ImageChops

    def white_on_black(name):
        """Blanco sobre negro sólido → blanco con alfa suave; sin apertura (conserva rayos finos)."""
        return extract_shape(Image.open(HLR2 / name), 40, 200, despeckle=1)

    def rsave(im, rel, src, note):
        dst = OUT / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        if dst.suffix == '.jpg':
            im.convert('RGB').save(dst, quality=90, optimize=True)
        else:
            im.save(dst, optimize=True)
        manifest.append({'src': f'hl_raw2/{src}', 'dst': f'assets/{rel}', 'size': im.size, 'note': note})

    # Éxito: ya es RGBA (zarpazos blancos con su propio contorno negro) → sólo recorte
    rsave(shrink(pad_square(logo_crop(Image.open(HLR2 / 'Exito Dado Rabia.png'))), 512),
          'hl/symbols/rabia-exito.png', 'Exito Dado Rabia.png', 'Rabia 8–9: zarpazos (contorno propio)')
    for name, rel, note in [('Critico dado rabia.png', 'hl/symbols/rabia-critico.png', 'Rabia 10: sigilo lunar'),
                            ('Pifia dado Rabia.png', 'hl/symbols/rabia-pifia.png', 'Rabia 1: ojo en espiral')]:
        rsave(shrink(pad_square(dark_outline(white_on_black(name))), 512), rel, name, note + '; negro → alfa, contorno oscuro sutil')
    # Lava: un poco más oscura para que los símbolos blancos no compitan con las grietas
    lava = Image.open(HLR2 / 'dado Rabia.png').convert('RGB')
    m = int(min(lava.size) * 0.02)
    lava = lava.crop((m, m, lava.width - m, lava.height - m)).point(lambda v: int(255 * (v / 255) ** 1.12 * 0.85))
    rsave(shrink(lava, 1024), 'hl/body-rabia.jpg', 'dado Rabia.png', 'cuerpo del dado de Rabia (oscurecido: gamma 1.12 ×0.85)')
    (RAW_KEEP / 'hl').mkdir(parents=True, exist_ok=True)
    for name in ['dado Rabia.png', 'Exito Dado Rabia.png', 'Critico dado rabia.png', 'Pifia dado Rabia.png', 'Pifia dado malo.jpg']:
        shutil.copy2(HLR2 / name, RAW_KEEP / 'hl' / name)

# ---------------------------------------------------------------- Wraith: Ruido (lote wr_raw)
# Dado NORMAL (activo): mármol verde/negro + símbolos blancos. Dado de CATARSIS (capa
# sobrenatural): humo negro/blanco + símbolos dorados.
WRR = Path(sys.argv[7] if len(sys.argv) > 7 else '/workspace/uploads/wr_raw')


def clean_alpha(im, floor=24, min_area=12):
    """RGBA con «neblina» de alfa bajo: alfa < floor → 0 (reescalado), motas diminutas fuera."""
    import numpy as np
    from scipy import ndimage as ndi
    arr = np.asarray(im.convert('RGBA')).astype(np.float32)
    a = np.clip((arr[..., 3] - floor) / (255 - floor), 0, 1)
    lab, n = ndi.label(a > 0.25)
    if n:
        sizes = ndi.sum(np.ones_like(a), lab, index=np.arange(1, n + 1))
        small = np.zeros(n + 1, bool)
        small[1:] = sizes < min_area
        # sólo se borran motas que además no tocan otra forma (se mira un entorno dilatado)
        a[small[lab]] = 0
        a[(a <= 0.25) & ~ndi.binary_dilation(a > 0.25, iterations=2)] = 0
    arr[..., 3] = a * 255
    return Image.fromarray(arr.astype(np.uint8), 'RGBA')


def remove_checker_gold(im, opaque_c=70, white_lift=10, min_area=24):
    """Símbolo DORADO sobre damero falso (gris neutro, dos tonos). Para cada píxel se prueba
    cada tono del damero como fondo y se resuelve el alfa con el color dorado local
    (p − F = a·(G − F)); se queda el tono con menor residuo. Así el halo dorado translúcido
    se des-mezcla sin dejar cuadros y los brillos casi blancos siguen opacos."""
    import numpy as np
    from scipy import ndimage as ndi
    rgb = np.asarray(im.convert('RGB')).astype(np.float32)
    L = rgb.mean(axis=2)
    sat = rgb.max(axis=2) - rgb.min(axis=2)
    chroma = rgb[..., 0] - rgb[..., 2]
    band = 16
    border = np.zeros(L.shape, bool)
    border[:band] = border[-band:] = True
    border[:, :band] = border[:, -band:] = True
    vals = L[border & (sat < 10)]
    hist, _ = np.histogram(vals, bins=256, range=(0, 256))
    hist = ndi.gaussian_filter1d(hist.astype(float), 2)
    peaks = [i for i in range(1, 255) if hist[i] >= hist[i - 1] and hist[i] > hist[i + 1]]
    lo, hi = sorted(sorted(peaks, key=lambda i: -hist[i])[:2])
    gold = chroma > opaque_c
    near_gold = ndi.binary_dilation(gold, iterations=6)
    opaque = gold | ((L > hi + white_lift) & (chroma > 4) & near_gold)
    wo = ndi.gaussian_filter(opaque.astype(np.float32), 12)
    G = np.stack([ndi.gaussian_filter(np.where(opaque, rgb[..., k], 0), 12) for k in range(3)], -1)
    G = G / np.maximum(wo, 1e-4)[..., None]
    gmed = np.median(rgb[opaque], axis=0)
    G = np.where((wo > 1e-3)[..., None], G, gmed)
    best_a = None
    for F in (lo, hi):
        d = G - F
        a = ((rgb - F) * d).sum(-1) / np.maximum((d * d).sum(-1), 1.0)
        a = np.clip(a, 0, 1)
        res = np.abs(rgb - F - a[..., None] * d).sum(-1)
        if best_a is None:
            best_a, best_r, best_F = a, res, np.full(L.shape, F, np.float32)
        else:
            m = res < best_r
            best_a = np.where(m, a, best_a); best_r = np.where(m, res, best_r)
            best_F = np.where(m, F, best_F)
    # El damero no tiene croma: el alfa no puede superar lo que explica el croma del píxel
    gch = np.maximum(G[..., 0] - G[..., 2], 40)
    a_ch = np.clip((chroma - 6) / gch * 1.25, 0, 1)
    a = np.where(opaque, 1.0, np.minimum(best_a, a_ch))
    a[~near_gold] = np.minimum(a[~near_gold], a_ch[~near_gold] * (chroma[~near_gold] > 20))
    a = np.clip((a - 0.06) / 0.94, 0, 1)
    lab, n = ndi.label(a > 0.3)
    if n:
        sizes = ndi.sum(np.ones_like(a), lab, index=np.arange(1, n + 1))
        small = np.zeros(n + 1, bool); small[1:] = sizes < min_area
        a[small[lab]] = 0
    # motas débiles sin núcleo
    core = ndi.binary_dilation(a > 0.3, iterations=3)
    a[~core] = 0
    aa = np.maximum(a, 1e-3)[..., None]
    col = np.clip((rgb - (1 - aa) * best_F[..., None]) / aa, 0, 255)
    out = np.dstack([np.where(a[..., None] > 0, col, 0), a * 255]).astype(np.uint8)
    return Image.fromarray(out, 'RGBA')


if WRR.exists():
    def wsave(im, rel, src, note):
        dst = OUT / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        if dst.suffix == '.jpg':
            im.convert('RGB').save(dst, quality=90, optimize=True)
        else:
            im.save(dst, optimize=True)
        manifest.append({'src': f'wr_raw/{src}', 'dst': f'assets/{rel}', 'size': im.size, 'note': note})

    def sym(im, outline=0.7):
        im = logo_crop(im)
        if outline:
            im = dark_outline(im, opacity=outline)
        return shrink(pad_square(im), 512)

    for name, rel, note in [('exito.png', 'wraith/symbols/exito-blanco.png', 'Normal 8–9: marcas de conteo goteando'),
                            ('Critico.png', 'wraith/symbols/critico-blanco.png', 'Normal 10: sigilo circular'),
                            ('Pifia.png', 'wraith/symbols/pifia-blanco.png', 'Normal 1: espiral'),
                            ('exito catarsis.png', 'wraith/symbols/catarsis-exito.png', 'Catarsis 8–9: conteo dorado')]:
        wsave(sym(clean_alpha(Image.open(WRR / name)), 0.7 if 'catarsis' not in name else 0.85), rel, name,
              note + '; neblina de alfa < 24 eliminada, contorno oscuro sutil')
    for name, rel, note in [('critico Catarsis.png', 'wraith/symbols/catarsis-critico.png', 'Catarsis 10: dientes dorados'),
                            ('dado catarsis pifia.png', 'wraith/symbols/catarsis-pifia.png', 'Catarsis 1: espiral dorada')]:
        wsave(sym(remove_checker_gold(Image.open(WRR / name)), 0.85), rel, name,
              note + '; damero falso → alfa real (croma), contorno oscuro sutil')
    for name, rel, g, k, note in [('textura Dado normal.png', 'wraith/body-normal.jpg', 1.0, 0.92, 'cuerpo normal (×0.92)'),
                                  ('dado Catarsis.png', 'wraith/body-catarsis.jpg', 1.25, 0.78, 'cuerpo Catarsis (gamma 1.25 ×0.78: el oro destaca)')]:
        b = Image.open(WRR / name).convert('RGB')
        m = int(min(b.size) * 0.02)
        b = b.crop((m, m, b.width - m, b.height - m)).point(lambda v, g=g, k=k: int(255 * (v / 255) ** g * k))
        wsave(shrink(b, 1024), rel, name, note)
    (RAW_KEEP / 'wraith').mkdir(parents=True, exist_ok=True)
    for name in ['textura Dado normal.png', 'exito.png', 'Critico.png', 'Pifia.png', 'dado Catarsis.png',
                 'exito catarsis.png', 'critico Catarsis.png', 'dado catarsis pifia.png', 'dientez.jpg']:
        shutil.copy2(WRR / name, RAW_KEEP / 'wraith' / name)   # dientez.jpg: SIN ASIGNAR (referencia)

# ---------------------------------------------------------------- Cazador (lote cz_raw)
# Dado NORMAL: granito crema + símbolos dorados (contorno oscuro marcado para el contraste).
# Dado de ESTRÉS (capa sobrenatural): metal amarillo oxidado + símbolos negros.
CZR = Path(sys.argv[8] if len(sys.argv) > 8 else '/workspace/uploads/cz_raw')


def remove_checker_black(im, lift=28, k=18, min_area=24):
    """Símbolo NEGRO sobre damero falso (gris neutro con arrugas). El alfa sale de la oscuridad:
    por encima de (tono oscuro del damero − lift) → 0; negro (≤ k) → 1. Huecos interiores
    (grietas con damero) quedan transparentes. Color des-mezclado con el gris medio del damero."""
    import numpy as np
    from scipy import ndimage as ndi
    rgb = np.asarray(im.convert('RGB')).astype(np.float32)
    L = rgb.mean(axis=2)
    band = 16
    border = np.zeros(L.shape, bool)
    border[:band] = border[-band:] = True
    border[:, :band] = border[:, -band:] = True
    vals = L[border]
    lo, hi = np.percentile(vals, 2), np.percentile(vals, 98)
    top = lo - lift
    a = np.clip((top - L) / max(top - k, 1), 0, 1)
    lab, n = ndi.label(a > 0.3)
    if n:
        sizes = ndi.sum(np.ones_like(a), lab, index=np.arange(1, n + 1))
        small = np.zeros(n + 1, bool); small[1:] = sizes < min_area
        a[small[lab]] = 0
    a[~ndi.binary_dilation(a > 0.3, iterations=2)] = 0
    F = (lo + hi) / 2
    aa = np.maximum(a, 1e-3)[..., None]
    col = np.clip((rgb - (1 - aa) * F) / aa, 0, 255)
    out = np.dstack([np.where(a[..., None] > 0, col, 0), a * 255]).astype(np.uint8)
    return Image.fromarray(out, 'RGBA'), (lo, hi)


if CZR.exists():
    def csave(im, rel, src, note):
        dst = OUT / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        if dst.suffix == '.jpg':
            im.convert('RGB').save(dst, quality=90, optimize=True)
        else:
            im.save(dst, optimize=True)
        manifest.append({'src': f'cz_raw/{src}', 'dst': f'assets/{rel}', 'size': im.size, 'note': note})

    def deepen(im, k=0.9):
        r, g, b, a = im.split()
        r, g, b = (c.point(lambda v: int(v * k)) for c in (r, g, b))
        return Image.merge('RGBA', (r, g, b, a))

    def csym(im, outline=None, light=None):
        im = logo_crop(im)
        if outline:
            im = dark_outline(im, px=max(4, int(max(im.size) * 0.013)), opacity=outline)
        if light:   # borde claro sutil (símbolos negros sobre el óxido del metal amarillo)
            im = dark_outline(im, px=max(3, int(max(im.size) * 0.008)), opacity=light, color=(255, 236, 170))
        return shrink(pad_square(im), 512)

    for name, rel, note in [('Pifia dado normal.png', 'cazador/symbols/pifia-oro.png', 'Normal 1: calavera dorada'),
                            ('Exito dado normal.png', 'cazador/symbols/exito-oro.png', 'Normal 8–9: diana dorada'),
                            ('Critico Dado normal.png', 'cazador/symbols/critico-oro.png', 'Normal 10: diana con impactos')]:
        csave(csym(deepen(remove_checker_gold(Image.open(CZR / name)), 0.9), 0.95), rel, name,
              note + '; damero falso → alfa (croma), oro ×0.9, contorno oscuro marcado')
    for name, rel, note in [('Pifia Dado Stress.png', 'cazador/symbols/estres-pifia.png', 'Estrés 1: exclamación agrietada'),
                            ('Exito dado de stress.png', 'cazador/symbols/estres-exito.png', 'Estrés 8–9: diana agrietada')]:
        csave(csym(remove_checker_black(Image.open(CZR / name))[0], light=0.6), rel, name,
              note + '; damero falso → alfa (oscuridad), borde claro sutil')
    csave(csym(Image.open(CZR / 'Exito critico Dado Stress.png').convert('RGBA'), light=0.6), 'cazador/symbols/estres-critico.png',
          'Exito critico Dado Stress.png', 'Estrés 10: puño (alfa real; grietas transparentes), borde claro sutil')
    # Texturas 1536×1024 → cuadrado central 1024×1024 (recorte, sin estirar)
    for name, rel, g, k, note in [('Dado normal textura.png', 'cazador/body-normal.jpg', 1.2, 0.8, 'granito (gamma 1.2 ×0.8: el oro destaca)'),
                                  ('Dado de stress textura.png', 'cazador/body-estres.jpg', 1.0, 0.95, 'metal amarillo oxidado (×0.95)')]:
        b = Image.open(CZR / name).convert('RGB')
        side = min(b.size)
        x0, y0 = (b.width - side) // 2, (b.height - side) // 2
        b = b.crop((x0, y0, x0 + side, y0 + side)).point(lambda v, g=g, k=k: int(255 * (v / 255) ** g * k))
        csave(shrink(b, 1024), rel, name, note + '; recorte cuadrado central')
    (RAW_KEEP / 'cazador').mkdir(parents=True, exist_ok=True)
    for name in ['Dado normal textura.png', 'Pifia dado normal.png', 'Exito dado normal.png', 'Critico Dado normal.png',
                 'Dado de stress textura.png', 'Pifia Dado Stress.png', 'Exito dado de stress.png', 'Exito critico Dado Stress.png',
                 'exito.jpg', 'Download Skull for free.jpg']:   # los dos .jpg: SIN ASIGNAR (referencias)
        shutil.copy2(CZR / name, RAW_KEEP / 'cazador' / name)

# ---------------------------------------------------------------- Veritas: set «Símbolos» (lote ver_raw2)
# pifia.png / critico.png: alfa real (neblina de alfa limpiada); exito.png: damero FALSO → alfa real.
# Motas sueltas fuera (se conserva todo componente ≥ 0,2 % del mayor: esquirlas de la pifia incluidas).
# Contorno azul-noche sutil para separar el plateado del mármol blanco.
def keep_main(im, frac=0.002):
    import numpy as np
    from scipy import ndimage as ndi
    arr = np.asarray(im.convert('RGBA')).copy()
    a = arr[..., 3]
    lab, n = ndi.label(a > 40)
    if not n:
        return im
    sizes = ndi.sum(np.ones_like(a), lab, index=np.arange(1, n + 1))
    keep = np.zeros(n + 1, bool)
    keep[1:] = sizes >= sizes.max() * frac
    arr[..., 3] = np.where(ndi.binary_dilation(keep[lab], iterations=2), a, 0)
    return Image.fromarray(arr, 'RGBA')


VER_DIR = Path(__file__).resolve().parent.parent / 'assets_raw' / 'veritas'
if (VER_DIR / 'exito.png').exists():
    for name, prep, note in [
        ('pifia.png', lambda im: clean_alpha(im), 'pifia (1): círculo azul roto con marco plateado'),
        ('exito.png', lambda im: remove_noisy_checker(im), 'éxito (8–9): visto en anillo; damero falso eliminado'),
        ('critico.png', lambda im: clean_alpha(im), 'crítico (10): ojo con estrella'),
    ]:
        im = logo_crop(keep_main(prep(Image.open(VER_DIR / name))))
        im = shrink(pad_square(dark_outline(im, opacity=0.55, color=(6, 12, 34))), 512)
        dst = OUT / 'veritas' / 'symbols' / name
        dst.parent.mkdir(parents=True, exist_ok=True)
        im.save(dst, optimize=True)
        manifest.append({'src': f'assets_raw/veritas/{name}', 'dst': f'assets/veritas/symbols/{name}', 'size': im.size,
                         'note': note + '; recortado, centrado, contorno sutil'})

(OUT / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=1))
print(f'{len(manifest)} assets → {OUT}')
