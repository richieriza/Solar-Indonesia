"""
prepare_data.py — mengolah GeoTIFF Global Solar Atlas menjadi data statis dashboard.

Pakai:  python backend/prepare_data.py <folder_GSA> [file_geojson]
Butuh:  pip install -r backend/requirements.txt

Alur:
    1. Import library        5. Buat overlay heatmap
    2. Konfigurasi           6. Buat grid lookup titik
    3. Fungsi bantu          7. Statistik per provinsi
    4. Load & agregasi data
"""

# ============================================================
# 1. IMPORT LIBRARY
# ============================================================
import json
import math
import sys
import warnings

import numpy as np
import rasterio
from PIL import Image
from rasterio.enums import Resampling
from rasterio.mask import mask
from shapely.geometry import mapping, shape

warnings.filterwarnings('ignore', category=RuntimeWarning)   # sel laut = kosong semua


# ============================================================
# 2. KONFIGURASI
# ============================================================
INPUT_DIR = sys.argv[1].rstrip('/') + '/'
GEOJSON = sys.argv[2] if len(sys.argv) > 2 else 'frontend/data/indonesia.geojson'
OUTPUT_DIR = 'frontend/data/'

WEST, SOUTH, EAST, NORTH = 94.0, -12.0, 142.0, 7.0      # cakupan raster Indonesia
GRID_W, GRID_H = 960, 380                               # ukuran grid lookup (0,05°)

# nama layer: (file, satuan)
LAYERS = {
    'pvout': ('PVOUT.tif', 'kWh/kWp/tahun'),
    'ghi':   ('GHI.tif',   'kWh/m²/tahun'),
    'dni':   ('DNI.tif',   'kWh/m²/tahun'),
    'gti':   ('GTI.tif',   'kWh/m²/tahun'),
    'dif':   ('DIF.tif',   'kWh/m²/tahun'),
    'temp':  ('TEMP.tif',  '°C'),
}
RADIATION_LAYERS = ['pvout', 'ghi', 'dni', 'gti', 'dif']
MONTHS = range(1, 13)

# gradasi warna heatmap: kuning muda -> merah tua
COLORS = np.array([[255, 255, 204], [254, 217, 118], [253, 141, 60],
                   [227, 26, 28], [128, 0, 38]], float)

# perbaikan penulisan nama provinsi dari GeoJSON
PROVINCE_NAMES = {
    'DI. ACEH': 'Aceh',
    'NUSATENGGARA BARAT': 'Nusa Tenggara Barat',
    'DAERAH ISTIMEWA YOGYAKARTA': 'D.I. Yogyakarta',
    'DKI JAKARTA': 'DKI Jakarta',
}


def monthly_file(month):
    return f'monthly/PVOUT_{month:02d}.tif'


# ============================================================
# 3. FUNGSI BANTU
# ============================================================
def clean(values, layer):
    """Ubah nilai tidak valid (nodata) menjadi NaN."""
    values = values.astype('float64')
    if layer == 'temp':
        values[~np.isfinite(values) | (values < -40)] = np.nan
    elif layer == 'opta':
        values[values < 0] = np.nan
    else:
        values[~np.isfinite(values) | (values < 1)] = np.nan
    return values


def block_mean(filename, layer, factor, rows_per_read=40):
    """Perkecil raster: rata-rata tiap blok factor x factor, dibaca bertahap agar hemat memori."""
    with rasterio.open(INPUT_DIR + filename) as raster:
        height, width = raster.height // factor, raster.width // factor
        result = np.full((height, width), np.nan)
        for top in range(0, height, rows_per_read):
            bottom = min(height, top + rows_per_read)
            window = ((top * factor, bottom * factor), (0, width * factor))
            block = clean(raster.read(1, window=window), layer)
            block = block.reshape(bottom - top, factor, width, factor)
            result[top:bottom] = np.nanmean(block, axis=(1, 3))
    return result


def halve(grid):
    """Gabungkan 2 x 2 sel menjadi 1 (0,025° -> 0,05°)."""
    h, w = grid.shape
    return np.nanmean(grid.reshape(h // 2, 2, w // 2, 2), axis=(1, 3))


def colorize(grid, low, high):
    """Ubah nilai menjadi warna RGBA. Sel kosong dibuat transparan."""
    position = np.nan_to_num(np.clip((grid - low) / (high - low), 0, 1)) * (len(COLORS) - 1)
    index = np.minimum(position.astype(int), len(COLORS) - 2)
    fraction = (position - index)[..., None]
    rgb = COLORS[index] + fraction * (COLORS[index + 1] - COLORS[index])
    alpha = np.where(np.isnan(grid), 0, 215)[..., None]
    return np.concatenate([rgb, alpha], -1).astype('uint8')


def to_mercator(image):
    """Susun ulang baris gambar ke proyeksi Web Mercator agar pas di peta Leaflet."""
    def lat_to_y(lat):
        return math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))

    def y_to_lat(y):
        return math.degrees(2 * math.atan(math.exp(y)) - math.pi / 2)

    height = image.shape[0]
    top, bottom = lat_to_y(NORTH), lat_to_y(SOUTH)
    lats = np.array([y_to_lat(top + (bottom - top) * (i + .5) / height) for i in range(height)])
    rows = np.clip(((NORTH - lats) / (NORTH - SOUTH) * height).astype(int), 0, height - 1)
    return image[rows]


def round_mean(values):
    return round(float(values.mean()), 1) if len(values) else None


# ============================================================
# 4. LOAD & AGREGASI DATA (grid 0,025°)
# ============================================================
print('4. Load & agregasi raster')
grids = {}
for layer, (filename, _) in LAYERS.items():
    with rasterio.open(INPUT_DIR + filename) as raster:
        factor = round(0.025 / raster.res[0])
    grids[layer] = block_mean(filename, layer, factor)
    print('  ', layer, grids[layer].shape)

monthly_grids = [block_mean(monthly_file(m), 'pvout', 3) for m in MONTHS]
print('   PVOUT bulanan:', len(monthly_grids), 'bulan')


# ============================================================
# 5. OVERLAY HEATMAP (PNG)
# ============================================================
print('5. Buat overlay')

# rentang warna = persentil 2 sampai 98, agar nilai ekstrem tidak mendominasi
color_range = {}
for layer, grid in grids.items():
    decimals = 1 if layer == 'temp' else 0
    color_range[layer] = [float(np.round(np.nanpercentile(grid, p), decimals)) for p in (2, 98)]
print('   rentang warna:', color_range)

for layer in RADIATION_LAYERS:
    image = to_mercator(colorize(grids[layer], *color_range[layer]))
    Image.fromarray(image, 'RGBA').save(f'{OUTPUT_DIR}overlay_{layer}.png', optimize=True)


# ============================================================
# 6. GRID LOOKUP TITIK (grid.bin + grid.json)
# ============================================================
print('6. Buat grid lookup')

with rasterio.open(INPUT_DIR + 'OPTA.tif') as raster:     # OPTA = sudut kemiringan optimal
    opta = raster.read(1, out_shape=(GRID_H, GRID_W), resampling=Resampling.nearest)
opta = clean(opta, 'opta')

# (nama, data, skala, tipe) - urutan ini menentukan susunan isi grid.bin
entries = [(layer, halve(grids[layer]), 1, 'u16') for layer in RADIATION_LAYERS]
entries.append(('temp', halve(grids['temp']), 5, 'u8'))   # skala 5 = ketelitian 0,2 °C
entries.append(('opta', opta, 1, 'u8'))
entries += [(f'm{m}', halve(grid), 1, 'u8') for m, grid in zip(MONTHS, monthly_grids)]

binary, layout = b'', []
for name, grid, scale, dtype in entries:
    limit, numpy_type = (65535, '<u2') if dtype == 'u16' else (255, 'u1')
    encoded = np.nan_to_num(np.round(grid * scale)).clip(0, limit).astype(numpy_type)
    layout.append({'k': name, 'dtype': dtype, 'scale': scale, 'off': len(binary)})
    binary += encoded.tobytes()

with open(OUTPUT_DIR + 'grid.bin', 'wb') as file:
    file.write(binary)

metadata = {
    'bounds': [WEST, SOUTH, EAST, NORTH], 'w': GRID_W, 'h': GRID_H,
    'layers': layout, 'range': color_range,
    'units': {layer: unit for layer, (_, unit) in LAYERS.items()},
}
with open(OUTPUT_DIR + 'grid.json', 'w') as file:
    json.dump(metadata, file, separators=(',', ':'))


# ============================================================
# 7. STATISTIK PER PROVINSI (provinsi.json)
# ============================================================
print('7. Statistik provinsi')

files = {layer: filename for layer, (filename, _) in LAYERS.items()}
files['opta'] = 'OPTA.tif'
files.update({f'm{m}': monthly_file(m) for m in MONTHS})
rasters = {name: rasterio.open(INPUT_DIR + filename) for name, filename in files.items()}


def values_inside(name, polygon):
    """Ambil semua nilai valid sebuah raster di dalam batas provinsi."""
    try:
        clipped, _ = mask(rasters[name], [mapping(polygon)], crop=True,
                          all_touched=True, filled=False)
        values = clipped[0].compressed()
    except ValueError:                      # provinsi di luar cakupan raster
        values = np.array([])
    values = clean(values, name)
    return values[~np.isnan(values)]


with open(GEOJSON) as file:
    features = json.load(file)['features']

provinces = []
for feature in features:
    raw_name = feature['properties']['Propinsi']
    polygon = shape(feature['geometry'])
    if not polygon.is_valid:
        polygon = polygon.buffer(0)         # perbaiki geometri yang rusak

    row = {'provinsi': PROVINCE_NAMES.get(raw_name.upper().strip(), raw_name.title())}

    # rata-rata tahunan (khusus PVOUT ditambah min, max, standar deviasi)
    for name in [*LAYERS, 'opta']:
        values = values_inside(name, polygon)
        row[name] = round_mean(values)
        if name == 'pvout' and len(values):
            row['pvout_min'] = round(float(values.min()), 1)
            row['pvout_max'] = round(float(values.max()), 1)
            row['pvout_std'] = round(float(values.std()), 1)

    # rata-rata PVOUT tiap bulan
    row['pvout_bulanan'] = [round_mean(values_inside(f'm{m}', polygon)) for m in MONTHS]

    provinces.append(row)
    print('  ', row['provinsi'], row['pvout'], row['ghi'])

provinces.sort(key=lambda row: row['provinsi'])
with open(OUTPUT_DIR + 'provinsi.json', 'w') as file:
    json.dump(provinces, file, ensure_ascii=False, separators=(',', ':'))

print('Selesai:', len(provinces), 'provinsi')
