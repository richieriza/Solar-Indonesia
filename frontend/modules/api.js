/**
 * api.js — Data Loading Layer
 * ============================
 * Tidak ada backend: semua data adalah berkas statis di ./data/.
 * Modul ini memuat provinsi.json, GeoJSON, dan grid.bin (lookup titik),
 * serta menyediakan lookupPoint(lat, lon).
 */

import { GEOJSON_URL, PROV_URL, GRID_META, GRID_BIN, normalizeProvinceName } from './config.js';

let _grid = null;   // { meta, arrays: {key: TypedArray} }

async function _json(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Gagal memuat ${url} (HTTP ${res.status})`);
  return res.json();
}

export async function loadProvinces() { return _json(PROV_URL); }
export async function loadGeoJSON()   { return _json(GEOJSON_URL); }

/** Muat grid lookup (metadata + biner) dan dekode ke typed array. */
export async function loadGrid() {
  const [meta, buf] = await Promise.all([
    _json(GRID_META),
    fetch(GRID_BIN).then(r => { if (!r.ok) throw new Error(`Gagal memuat grid.bin (HTTP ${r.status})`); return r.arrayBuffer(); }),
  ]);
  const n = meta.w * meta.h, arrays = {};
  meta.layers.forEach(l => {
    arrays[l.k] = l.dtype === 'u16'
      ? new Uint16Array(buf.slice(l.off, l.off + n * 2))
      : new Uint8Array(buf.slice(l.off, l.off + n));
  });
  _grid = { meta, arrays };
  return meta;
}

/**
 * Baca nilai grid di koordinat tertentu.
 * @returns {null | {lat,lon,pvout,ghi,dni,gti,dif,temp,opta,monthly:number[12]}}
 */
export function lookupPoint(lat, lon) {
  if (!_grid) return null;
  const { meta, arrays } = _grid;
  const [W, S, E, N] = meta.bounds;
  const x = Math.floor((lon - W) / (E - W) * meta.w);
  const y = Math.floor((N - lat) / (N - S) * meta.h);
  if (x < 0 || y < 0 || x >= meta.w || y >= meta.h) return null;
  const i = y * meta.w + x;
  if (!arrays.pvout[i]) return null;               // 0 = laut / tanpa data
  const sc = Object.fromEntries(meta.layers.map(l => [l.k, l.scale]));
  const v = k => arrays[k][i] ? arrays[k][i] / sc[k] : null;
  return {
    lat, lon,
    pvout: v('pvout'), ghi: v('ghi'), dni: v('dni'), gti: v('gti'), dif: v('dif'),
    temp: v('temp'), opta: arrays.opta[i] || null,
    monthly: Array.from({ length: 12 }, (_, m) => arrays[`m${m + 1}`][i]),
  };
}

/**
 * Gabungkan data provinsi ke features GeoJSON berdasarkan nama ternormalisasi.
 */
export function joinDataToGeoJSON(geojson, data) {
  const lookup = new Map(data.map(d => [d.provinsi, d]));
  let matched = 0;
  const features = geojson.features.map(feature => {
    const props = feature.properties || {};
    const key = normalizeProvinceName(props.Propinsi || props.NAME_1 || props.PROVINSI || props.name || '');
    const match = lookup.get(key);
    if (match) matched++;
    return { ...feature, properties: { ...props, ...(match || {}), __province_key: key, __has_data: !!match } };
  });
  console.info(`[API] GeoJSON join: ${matched}/${features.length} features matched`);
  if (matched < data.length) console.warn('[API] Ada provinsi yang tidak ter-match. Cek normalizeProvinceName di config.js.');
  return { ...geojson, features };
}
