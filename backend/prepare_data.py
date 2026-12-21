"""
prepare_data.py — Olah GeoTIFF Global Solar Atlas (Indonesia) menjadi data statis dashboard.

Pakai:
    python backend/prepare_data.py <folder_GSA_terekstrak> [frontend/data/indonesia.geojson]

Butuh: pip install -r backend/requirements.txt

Keluaran (frontend/data/):
    provinsi.json       statistik zonal per provinsi (GHI, DNI, DIF, GTI, PVOUT, TEMP, OPTA, PVOUT bulanan)
    overlay_<layer>.png heatmap per layer (proyeksi Web Mercator, siap dipakai L.imageOverlay)
    grid.json           metadata grid lookup titik (resolusi 0,05°) + rentang warna
    grid.bin            nilai grid lookup (uint16 untuk tahunan, uint8 untuk bulanan/suhu/OPTA)
"""
import sys, json, math, warnings, numpy as np, rasterio
warnings.filterwarnings('ignore', category=RuntimeWarning)
from rasterio.mask import mask
from rasterio.enums import Resampling
from shapely.geometry import shape, mapping
from PIL import Image

D = sys.argv[1].rstrip('/') + '/'
GEOJSON = sys.argv[2] if len(sys.argv) > 2 else 'frontend/data/indonesia.geojson'
OUT = 'frontend/data/'

W, S, E, N = 94.0, -12.0, 142.0, 7.0          # cakupan raster Global Solar Atlas Indonesia
LAYERS = {                                      # key: (file, satuan, aktif sebagai overlay)
    'pvout': ('PVOUT.tif', 'kWh/kWp/tahun'),
    'ghi':   ('GHI.tif',   'kWh/m²/tahun'),
    'dni':   ('DNI.tif',   'kWh/m²/tahun'),
    'gti':   ('GTI.tif',   'kWh/m²/tahun'),
    'dif':   ('DIF.tif',   'kWh/m²/tahun'),
    'temp':  ('TEMP.tif',  '°C'),
}
STOPS = np.array([[255,255,204],[254,217,118],[253,141,60],[227,26,28],[128,0,38]], float)

def valid(a, key):
    a = a.astype('float64')
    if key == 'temp':
        a[~np.isfinite(a) | (a < -40)] = np.nan
    elif key == 'opta':
        a[a < 0] = np.nan
    else:
        a[~np.isfinite(a) | (a < 1)] = np.nan
    return a

def block_mean(path, key, f, rows_chunk=40):
    """Rata-rata blok f×f dengan mengabaikan nodata, dibaca per strip agar hemat memori."""
    with rasterio.open(path) as r:
        H, Wd = r.height // f, r.width // f
        out = np.full((H, Wd), np.nan)
        step = rows_chunk
        for y0 in range(0, H, step):
            y1 = min(H, y0 + step)
            a = r.read(1, window=((y0*f, y1*f), (0, Wd*f)))
            a = valid(a, key).reshape(y1-y0, f, Wd, f)
            with np.errstate(all='ignore'):
                out[y0:y1] = np.nanmean(a, axis=(1, 3))
    return out

def coarsen2(a):
    h, w = a.shape
    b = a.reshape(h//2, 2, w//2, 2)
    with np.errstate(all='ignore'):
        return np.nanmean(b, axis=(1, 3))

def colorize(a, lo, hi):
    t = np.nan_to_num(np.clip((a - lo) / (hi - lo), 0, 1), nan=0.0) * (len(STOPS) - 1)
    i = np.minimum(t.astype(int), len(STOPS) - 2)
    fr = (t - i)[..., None]
    rgb = np.nan_to_num(STOPS[i] + fr * (STOPS[i+1] - STOPS[i]))
    al = np.where(np.isnan(a), 0, 215)[..., None]
    return np.concatenate([rgb, al], -1).astype('uint8')

def to_mercator_rows(img, lat_top, lat_bot):
    """Resample baris dari grid lintang-linear ke grid Mercator-linear (agar pas dengan peta Leaflet)."""
    h = img.shape[0]
    my = lambda lat: math.log(math.tan(math.pi/4 + math.radians(lat)/2))
    inv = lambda y: math.degrees(2*math.atan(math.exp(y)) - math.pi/2)
    y_top, y_bot = my(lat_top), my(lat_bot)
    lats = np.array([inv(y_top + (y_bot - y_top) * (i + .5) / h) for i in range(h)])
    src = np.clip(((lat_top - lats) / (lat_top - lat_bot) * h).astype(int), 0, h - 1)
    return img[src]

# ---------------------------------------------------------------- 1. Grid 0,025° (overlay) & 0,05° (lookup)
print('Mengagregasi raster ...')
g025 = {}
for k, (fn, _) in LAYERS.items():
    with rasterio.open(D + fn) as r: f = round(0.025 / r.res[0])
    g025[k] = block_mean(D + fn, k, f); print(' ', k, g025[k].shape)
mon025 = []
for m in range(1, 13):
    mon025.append(block_mean(D + f'monthly/PVOUT_{m:02d}.tif', 'pvout', 3)); print('  bulan', m)

# rentang warna: persentil 2–98 dari seluruh sel darat Indonesia
RANGE = {k: [float(np.round(np.nanpercentile(g025[k], 2), 0 if k != 'temp' else 1)),
             float(np.round(np.nanpercentile(g025[k], 98), 0 if k != 'temp' else 1))] for k in g025}
print('Rentang warna:', RANGE)

for k in ['pvout', 'ghi', 'dni', 'gti', 'dif']:
    rgba = to_mercator_rows(colorize(g025[k], *RANGE[k]), N, S)
    Image.fromarray(rgba, 'RGBA').save(f'{OUT}overlay_{k}.png', optimize=True)

g05 = {k: coarsen2(v) for k, v in g025.items()}
m05 = [coarsen2(v) for v in mon025]
with rasterio.open(D + 'OPTA.tif') as r:
    opta = r.read(1, out_shape=(380, 960), resampling=Resampling.nearest)
opta = valid(opta, 'opta')

def u16(a): return np.nan_to_num(np.round(a), nan=0).clip(0, 65535).astype('<u2')
def u8(a, s=1): return np.nan_to_num(np.round(a * s), nan=0).clip(0, 255).astype('u1')
chunks, layout, off = [], [], 0
def add(name, arr, scale):
    global off
    b = arr.tobytes(); chunks.append(b)
    layout.append({'k': name, 'dtype': 'u16' if arr.dtype.itemsize == 2 else 'u8', 'scale': scale, 'off': off})
    off += len(b)
for k in ['pvout', 'ghi', 'dni', 'gti', 'dif']: add(k, u16(g05[k]), 1)
add('temp', u8(g05['temp'], 5), 5)          # 0,2 °C
add('opta', u8(opta, 1), 1)                  # derajat
for i, a in enumerate(m05, 1): add(f'm{i}', u8(a, 1), 1)   # kWh/kWp per bulan
open(OUT + 'grid.bin', 'wb').write(b''.join(chunks))
json.dump({'bounds': [W, S, E, N], 'w': 960, 'h': 380, 'layers': layout, 'range': RANGE,
           'units': {k: v[1] for k, v in LAYERS.items()}},
          open(OUT + 'grid.json', 'w'), separators=(',', ':'))

# ---------------------------------------------------------------- 2. Statistik zonal per provinsi
print('Statistik provinsi ...')
NAME_MAP = {'DI. ACEH': 'Aceh', 'NUSATENGGARA BARAT': 'Nusa Tenggara Barat',
            'DAERAH ISTIMEWA YOGYAKARTA': 'D.I. Yogyakarta', 'DKI JAKARTA': 'DKI Jakarta'}
src = {k: rasterio.open(D + fn) for k, (fn, _) in LAYERS.items()}
src['opta'] = rasterio.open(D + 'OPTA.tif')
for m in range(1, 13): src[f'm{m}'] = rasterio.open(D + f'monthly/PVOUT_{m:02d}.tif')

gj = json.load(open(GEOJSON)); rows = []
for f in gj['features']:
    raw = f['properties']['Propinsi']
    nm = NAME_MAP.get(raw.upper().strip(), raw.title())
    geom = shape(f['geometry'])
    if not geom.is_valid: geom = geom.buffer(0)
    p = {'provinsi': nm}
    for k, r in src.items():
        try:
            v = mask(r, [mapping(geom)], crop=True, all_touched=True, filled=False)[0][0].compressed()
        except ValueError:
            v = np.array([])
        v = valid(v, 'temp' if k == 'temp' else ('opta' if k == 'opta' else 'x'))
        v = v[~np.isnan(v)]
        p[k] = round(float(v.mean()), 1) if len(v) else None
        if k == 'pvout' and len(v):
            p['pvout_min'], p['pvout_max'] = round(float(v.min()), 1), round(float(v.max()), 1)
            p['pvout_std'] = round(float(v.std()), 1)
    p['pvout_bulanan'] = [p.pop(f'm{m}') for m in range(1, 13)]
    rows.append(p); print(' ', nm, p['pvout'], p['ghi'])
rows.sort(key=lambda d: d['provinsi'])
json.dump(rows, open(OUT + 'provinsi.json', 'w'), ensure_ascii=False, separators=(',', ':'))
print('selesai:', len(rows), 'provinsi')
