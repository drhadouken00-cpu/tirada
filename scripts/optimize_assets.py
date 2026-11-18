#!/usr/bin/env python3
"""
Convierte public/assets a WebP (para que el APK quepa en un adjunto de correo, < 9,5 MB).

- PNG/JPG → WebP con pérdida y alfa SIN pérdida (alpha_quality=100), method=6. La calidad se elige
  por archivo: la mínima de 90/93/96/98 que da ≥ 38 dB de PSNR (compuesto sobre gris y sobre negro,
  sólo píxeles visibles) frente al original — sin diferencia visible en las caras.
- Fuente: asset-originals/assets (copia de los PNG/JPG importados); se puede volver a ejecutar.
- Texturas de cuerpo: se limita el lado corto a 864 px. faceTextures recorta un cuadrado del 60 %
  del lado corto y lo pinta en un lienzo de 512 px (384 en móvil): 0,6 × 864 ≈ 518 px ≥ 512, así que
  no se pierde nada de lo que se ve en pantalla.
- Logos: ancho máx. 600 px (la ficha del selector mide 188 px CSS → 564 px a DPR 3).
- Se eliminan assets no usados (dnd/digits: «composición futura», sin referencias en el código).
Los originales quedan en asset-originals/ (fuera de public/, no se empaquetan).
"""
import glob, os, shutil, sys, io
from PIL import Image, ImageChops, ImageStat
import math

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..', 'public', 'assets')
SRC = os.path.join(HERE, '..', 'asset-originals', 'assets')
if not os.path.isdir(SRC):
    shutil.copytree(ROOT, SRC)
UNUSED = ['dnd/digits']
for u in UNUSED:
    shutil.rmtree(os.path.join(ROOT, u), ignore_errors=True)

def _comp(im, bg):
    im = im.convert('RGBA'); b = Image.new('RGBA', im.size, bg); b.alpha_composite(im); return b.convert('RGB')

def psnr(a, b):
    worst = 99
    for bg in ((128, 128, 128, 255), (0, 0, 0, 255)):
        d = ImageChops.difference(_comp(a, bg), _comp(b, bg))
        mse = sum(v * v for v in ImageStat.Stat(d).rms) / 3
        worst = min(worst, 99 if mse == 0 else 20 * math.log10(255 / math.sqrt(mse)))
    return worst

before = after = 0
for f in sorted(glob.glob(os.path.join(SRC, '**', '*.*'), recursive=True)):
    ext = os.path.splitext(f)[1].lower()
    if ext not in ('.png', '.jpg', '.jpeg'):
        continue
    if any(os.path.relpath(f, SRC).startswith(u + '/') for u in UNUSED):
        continue
    im = Image.open(f); im.load()
    rel = os.path.relpath(f, SRC)
    name = os.path.basename(f)
    if name.startswith('body-') and min(im.size) > 864:
        k = 864 / min(im.size)
        im = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
    elif name == 'logo.png' and im.width > 600:
        k = 600 / im.width
        im = im.resize((600, round(im.height * k)), Image.LANCZOS)
    out = os.path.join(ROOT, os.path.splitext(rel)[0] + '.webp')
    os.makedirs(os.path.dirname(out), exist_ok=True)
    # Cuerpos (texturas fotográficas con grano, se ven a ~60 % de escala): q90 fijo — el grano oculta
    # cualquier diferencia y a más calidad el WebP supera al JPG original.
    for q in ((90,) if name.startswith('body-') else (90, 93, 96, 98)):
        im.save(out, 'WEBP', quality=q, method=6, alpha_quality=100, exact=False)
        p = psnr(im, Image.open(out))
        if p >= 38:
            break
    if p < 37 and not name.startswith('body-'):
        # Imágenes con bordes rojos finos (submuestreo de color de WebP con pérdida): WebP SIN pérdida
        im.save(out, 'WEBP', lossless=True, quality=100, method=6, exact=False)
        p = psnr(im, Image.open(out)); q = 'LL'
    b0, b1 = os.path.getsize(f), os.path.getsize(out)
    before += b0; after += b1
    print(f'{rel:45s} {b0/1024:8.0f} KB → {b1/1024:6.0f} KB  {im.size[0]}x{im.size[1]}  q{q}  PSNR {p:.1f} dB')
    old = os.path.join(ROOT, rel)
    if os.path.exists(old):
        os.remove(old)

# manifest: rutas de destino actualizadas
mf = os.path.join(ROOT, 'manifest.json')
if os.path.exists(os.path.join(SRC, 'manifest.json')):
    shutil.copy(os.path.join(SRC, 'manifest.json'), mf)
if os.path.exists(mf):
    import json, re
    m = json.load(open(mf))
    for e in m:
        e['dst'] = re.sub(r'\.(png|jpe?g)$', '.webp', e['dst'])
    m = [e for e in m if not any(e['dst'].startswith(f'assets/{u}/') for u in UNUSED)]
    json.dump(m, open(mf, 'w'), indent=1, ensure_ascii=False)
print(f'TOTAL {before/1048576:.2f} MB → {after/1048576:.2f} MB')
