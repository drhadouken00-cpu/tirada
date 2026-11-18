"""
veritas_tile.py — Extrae UNA cometa completa de la «envoltura» del d10 de Veritas
(«wrapper del dado.png», red desplegada dibujada a mano, irregular) y la endereza a la
cometa de NUESTRO d10 (faceUV de src/dice/geometry.js) con una homografía por 4 esquinas.

La punta larga de cada cometa de la red queda tapada por una pestaña blanca de pegado:
se reconstruye prolongando las bandas del marco plateado en paralelo a cada arista
(inglete en el eje, como la esquina de un marco).
"""
import numpy as np
from PIL import Image
from scipy import ndimage as ndi

# Cometa de nuestro d10 en coordenadas de lienzo (0..1, y hacia abajo): polo arriba
UV_POLE, UV_RIGHT, UV_LEFT, UV_BOTTOM = (0.5, 0.0), (0.802, 0.618), (0.198, 0.618), (0.5, 0.764)

# Esquinas medidas a mano sobre el original 1536×1024 (fila inferior: punta larga hacia abajo).
# L, T, R = esquinas de la cometa; cutL, cutR = donde la pestaña corta la punta.
KITES = {
    'a': {'L': (367, 481), 'T': (569, 427), 'R': (764, 483), 'cutL': (524, 804), 'cutR': (617, 804)},
    'b': {'L': (763, 482), 'T': (963, 424), 'R': (1159, 483), 'cutL': (921, 803), 'cutR': (1012, 803)},
}


def _intersect(p1, p2, p3, p4):
    p1, p2, p3, p4 = map(np.asarray, (p1, p2, p3, p4))
    d1, d2 = p2 - p1, p4 - p3
    cr = lambda a, b: a[0] * b[1] - a[1] * b[0]
    t = cr(p3 - p1, d2) / cr(d1, d2)
    return p1 + t * d1


def homography(src, dst):
    A = []
    for (x, y), (u, v) in zip(src, dst):
        A.append([x, y, 1, 0, 0, 0, -u * x, -u * y, -u])
        A.append([0, 0, 0, x, y, 1, -v * x, -v * y, -v])
    _, _, vt = np.linalg.svd(np.asarray(A, float))
    H = vt[-1].reshape(3, 3)
    return H / H[2, 2]


def complete_tip(rgb, k, margin=4, feather=10):
    """Rellena la punta tapada por la pestaña prolongando las bandas del marco."""
    L, R, cl, cr = (np.asarray(k[n], float) for n in ('L', 'R', 'cutL', 'cutR'))
    tip = _intersect(L, cl, R, cr)
    out = rgb.copy()
    cut_y = min(cl[1], cr[1]) - 5          # justo por encima de la línea oscura de la pestaña
    ys, xs = np.mgrid[int(cut_y - feather):int(np.ceil(tip[1])) + 2, int(min(cl[0], tip[0]) - 4):int(max(cr[0], tip[0]) + 5)]
    P = np.stack([xs, ys], -1).astype(float)

    def side(A, B, inside):
        d = (B - A) / np.linalg.norm(B - A)
        n = np.array([-d[1], d[0]])
        if np.dot(inside - A, n) < 0:
            n = -n
        return d, n
    centre = (L + R + tip) / 3
    dl, nl = side(L, tip, centre)
    dr, nr = side(R, tip, centre)
    depthL = (P - L) @ nl
    depthR = (P - R) @ nr
    inside = (depthL > -1.5) & (depthR > -1.5)
    useL = depthL <= depthR
    # Punto de la arista a «margin» px por encima del corte: misma profundidad → misma banda
    refL = L + dl * ((cut_y - margin - L[1]) / dl[1])
    refR = R + dr * ((cut_y - margin - R[1]) / dr[1])
    S = np.where(useL[..., None], refL + nl * np.maximum(depthL, 0)[..., None], refR + nr * np.maximum(depthR, 0)[..., None])
    for c in range(3):
        vals = ndi.map_coordinates(rgb[..., c].astype(float), [S[..., 1], S[..., 0]], order=1, mode='nearest')
        blk = out[ys, xs, c].astype(float)
        w = np.clip((ys - (cut_y - feather)) / feather, 0, 1)          # fundido suave sobre el corte
        out[ys, xs, c] = np.where(inside, blk * (1 - w) + vals * w, blk).clip(0, 255).astype(np.uint8)
    # Fuera de la cometa (a ambos lados de la punta): fondo neutro oscuro del marco
    outside = ~inside & (ys >= cut_y)
    for c, v in enumerate((40, 40, 44)):
        blk = out[ys, xs, c]
        out[ys, xs, c] = np.where(outside, v, blk)
    return out, tip


def kite_tile(src_path, key, size=1024):
    rgb = np.asarray(Image.open(src_path).convert('RGB'))
    k = KITES[key]
    filled, tip = complete_tip(rgb, k)
    # Giro de 180° (sin espejo): punta (abajo en la red) → polo (arriba en nuestra textura)
    src_pts = [tuple(tip), k['L'], k['T'], k['R']]
    dst_pts = [UV_POLE, UV_RIGHT, UV_BOTTOM, UV_LEFT]
    H = homography([(u * size, v * size) for u, v in dst_pts], src_pts)   # destino → origen
    yy, xx = np.mgrid[0:size, 0:size].astype(float)
    den = H[2, 0] * xx + H[2, 1] * yy + H[2, 2]
    sx = (H[0, 0] * xx + H[0, 1] * yy + H[0, 2]) / den
    sy = (H[1, 0] * xx + H[1, 1] * yy + H[1, 2]) / den
    out = np.stack([ndi.map_coordinates(filled[..., c].astype(float), [sy, sx], order=1, mode='nearest') for c in range(3)], -1)
    return Image.fromarray(out.clip(0, 255).astype(np.uint8)), {'tip': [round(float(t), 1) for t in tip], **k}


def fit_report(key):
    """Proporciones de la cometa de la red frente a la nuestra (para el informe)."""
    k = KITES[key]
    L, T, R = (np.asarray(k[n], float) for n in ('L', 'T', 'R'))
    tip = _intersect(L, np.asarray(k['cutL'], float), R, np.asarray(k['cutR'], float))
    w = np.linalg.norm(R - L)
    mid = (L + R) / 2
    long_ = np.linalg.norm(tip - mid) / w
    chev = np.linalg.norm(T - mid) / w
    cover = (np.asarray(k['cutL'])[1] - mid[1]) / (tip[1] - mid[1])
    ours_w = UV_RIGHT[0] - UV_LEFT[0]
    return {'long/ancho': round(long_, 3), 'long/ancho (d10)': round((UV_RIGHT[1] - UV_POLE[1]) / ours_w, 3),
            'chevron/ancho': round(chev, 3), 'chevron/ancho (d10)': round((UV_BOTTOM[1] - UV_RIGHT[1]) / ours_w, 3),
            'punta visible': round(float(cover), 3)}


if __name__ == '__main__':
    import sys
    src = sys.argv[1] if len(sys.argv) > 1 else 'assets_raw/veritas/wrapper del dado.png'
    for key in KITES:
        im, info = kite_tile(src, key)
        im.save(f'/tmp/kite-{key}.png')
        print(key, info, fit_report(key))
