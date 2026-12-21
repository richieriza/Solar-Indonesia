/**
 * config.js — Konfigurasi Global & Design Tokens
 * ================================================
 */

// ===================================================================
// Data URLs (semua statis, dibuat oleh backend/prepare_data.py)
// ===================================================================
export const DATA_BASE   = './data/';
export const GEOJSON_URL = DATA_BASE + 'indonesia.geojson';
export const PROV_URL    = DATA_BASE + 'provinsi.json';
export const GRID_META   = DATA_BASE + 'grid.json';
export const GRID_BIN    = DATA_BASE + 'grid.bin';

// ===================================================================
// Map Configuration
// ===================================================================
export const MAP_CENTER   = [-2.5, 118.0];
export const MAP_ZOOM     = 5;
export const MAP_MIN_ZOOM = 4;
export const MAP_MAX_ZOOM = 12;
export const MAP_BOUNDS   = [[-12, 94], [7, 142]];   // = cakupan raster GSA

export const MONTHS = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'];

// ===================================================================
// Layer Configuration — min/max diisi dari grid.json (persentil 2–98)
// ===================================================================
export const LAYER_CONFIG = {
  pvout: { title: 'Potensi PV (PVOUT)',           short: 'PVOUT', unit: 'kWh/kWp/tahun', min: 0, max: 1, dec: 0 },
  ghi:   { title: 'Radiasi Global Horizontal (GHI)', short: 'GHI',   unit: 'kWh/m²/tahun', min: 0, max: 1, dec: 0 },
  dni:   { title: 'Radiasi Langsung Normal (DNI)',   short: 'DNI',   unit: 'kWh/m²/tahun', min: 0, max: 1, dec: 0 },
  gti:   { title: 'Radiasi Bidang Miring (GTI)',     short: 'GTI',   unit: 'kWh/m²/tahun', min: 0, max: 1, dec: 0 },
  dif:   { title: 'Radiasi Difus (DIF)',             short: 'DIF',   unit: 'kWh/m²/tahun', min: 0, max: 1, dec: 0 },
};

export function setRanges(range) {
  Object.keys(LAYER_CONFIG).forEach(k => {
    if (range[k]) [LAYER_CONFIG[k].min, LAYER_CONFIG[k].max] = range[k];
  });
}

// Gradien sama dengan overlay PNG (prepare_data.py › STOPS)
const STOPS = [[255,255,204],[254,217,118],[253,141,60],[227,26,28],[128,0,38]];
export function colorFn(t) {
  const idx = Math.max(0, Math.min(1, t)) * (STOPS.length - 1);
  const lo = Math.min(STOPS.length - 2, Math.floor(idx)), fr = idx - lo;
  const c = STOPS[lo].map((v, i) => Math.round(v + fr * (STOPS[lo + 1][i] - v)));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}
export const legendLabels = ['Rendah', '', 'Sedang', '', 'Tinggi'];

// ===================================================================
// Kategori relatif antar provinsi (berdasarkan kuartil layer aktif)
// ===================================================================
export const CATEGORY_STYLE = {
  high:   { label: 'Tinggi', bg: '#FFEDD5', color: '#9A3412', border: '#FB923C', dot: '#EA580C' },
  medium: { label: 'Sedang', bg: '#FEF9C3', color: '#713F12', border: '#EAB308', dot: '#F59E0B' },
  low:    { label: 'Rendah', bg: '#E0F2FE', color: '#075985', border: '#38BDF8', dot: '#0EA5E9' },
};
export function getCategory(value, q) {
  if (value >= q.q3) return 'high';
  if (value >= q.q1) return 'medium';
  return 'low';
}

// ===================================================================
// Normalisasi nama provinsi (GeoJSON `Propinsi` → nama di provinsi.json)
// ===================================================================
const GEOJSON_TO_NAME = {
  'DI. ACEH': 'Aceh',
  'NUSATENGGARA BARAT': 'Nusa Tenggara Barat',
  'DAERAH ISTIMEWA YOGYAKARTA': 'D.I. Yogyakarta',
  'DKI JAKARTA': 'DKI Jakarta',
};
export function normalizeProvinceName(name) {
  if (!name) return '';
  const up = String(name).trim().toUpperCase();
  if (GEOJSON_TO_NAME[up]) return GEOJSON_TO_NAME[up];
  return up.toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
}

export const PROVINCE_ORDER = [
  'Aceh', 'Sumatera Utara', 'Sumatera Barat', 'Riau', 'Kepulauan Riau',
  'Jambi', 'Sumatera Selatan', 'Bangka Belitung', 'Bengkulu', 'Lampung',
  'DKI Jakarta', 'Jawa Barat', 'Banten', 'Jawa Tengah', 'D.I. Yogyakarta',
  'Jawa Timur', 'Bali', 'Nusa Tenggara Barat', 'Nusa Tenggara Timur',
  'Kalimantan Barat', 'Kalimantan Tengah', 'Kalimantan Selatan',
  'Kalimantan Timur', 'Kalimantan Utara',
  'Sulawesi Utara', 'Gorontalo', 'Sulawesi Tengah', 'Sulawesi Barat',
  'Sulawesi Selatan', 'Sulawesi Tenggara',
  'Maluku', 'Maluku Utara', 'Papua Barat', 'Papua',
];

// ===================================================================
// Default asumsi kalkulator (BUKAN data resmi — ganti dengan sumber resmi)
// ===================================================================
export const CALC_DEFAULTS = { tarif: 1444.7, biaya: 15000000, selfUse: 100, panels: 6, wp: 550 };
