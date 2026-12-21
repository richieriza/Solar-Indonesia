/**
 * uiController.js — DOM Manipulation & UI Rendering
 * ===================================================
 * Semua manipulasi DOM ada di sini. Logika koordinasi ada di app.js.
 */

import { LAYER_CONFIG, MONTHS, CATEGORY_STYLE, getCategory, PROVINCE_ORDER, CALC_DEFAULTS } from './config.js';
import { renderMonthly, renderCalcMonthly, renderPayback } from './chartEngine.js';

const $ = id => document.getElementById(id);
const f0 = n => (n == null || isNaN(n) ? '—' : Math.round(n).toLocaleString('id-ID'));
const f1 = n => (n == null || isNaN(n) ? '—' : n.toLocaleString('id-ID', { maximumFractionDigits: 1 }));

// ===================================================================
// Statistik
// ===================================================================
export function quantile(sorted, p) {
  const i = (sorted.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
}
export function fiveNumber(data, layer) {
  const v = data.map(d => d[layer]).filter(x => x != null).sort((a, b) => a - b);
  return { min: v[0], q1: quantile(v, .25), median: quantile(v, .5), q3: quantile(v, .75), max: v[v.length - 1] };
}
export const nationalMonthly = data => MONTHS.map((_, i) => data.reduce((s, d) => s + d.pvout_bulanan[i], 0) / data.length);

// ===================================================================
// Loader / Error / View switcher
// ===================================================================
export function showLoader(show, msg = '') {
  const el = $('overlay-loader'); if (!el) return;
  el.classList.toggle('d-none', !show);
  if (msg && $('loader-msg')) $('loader-msg').textContent = msg;
}
export function showError(title, body) {
  $('err-title').textContent = title;
  $('err-body').innerHTML = body;
  $('overlay-error').classList.remove('d-none');
  $('overlay-loader')?.classList.add('d-none');
}
export function initViewSwitcher(onChange) {
  document.querySelectorAll('.nav-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.view;
      document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      document.querySelectorAll('.app-view').forEach(v => v.classList.add('d-none'));
      $(`view-${id}`)?.classList.remove('d-none');
      onChange?.(id);
    });
  });
}
export function initTabs() {
  document.querySelectorAll('.tab-btn').forEach(btn => btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach(b => { b.classList.remove('active'); b.setAttribute('aria-selected', 'false'); });
    btn.classList.add('active'); btn.setAttribute('aria-selected', 'true');
    document.querySelectorAll('#view-peta .tab-panel').forEach(p => {
      const show = p.id === btn.dataset.tab;
      p.classList.toggle('active-panel', show); p.classList.toggle('d-none', !show);
    });
  }));
}

// ===================================================================
// Layer pills & toggles
// ===================================================================
export function initLayerControls({ onLayer, onHeat, onChoro, onOpacity }) {
  const box = $('layer-pills');
  Object.entries(LAYER_CONFIG).forEach(([k, c], i) => {
    const b = document.createElement('button');
    b.className = 'layer-pill' + (i === 0 ? ' active' : ''); b.textContent = c.short; b.title = c.title; b.dataset.layer = k;
    b.addEventListener('click', () => {
      box.querySelectorAll('.layer-pill').forEach(x => x.classList.toggle('active', x === b));
      onLayer(k);
    });
    box.appendChild(b);
  });
  $('tg-heat').addEventListener('change', e => onHeat(e.target.checked));
  $('tg-choro').addEventListener('change', e => onChoro(e.target.checked));
  $('op-heat').addEventListener('input', e => onOpacity(+e.target.value / 100));
}

// ===================================================================
// Metric cards + tab statistik
// ===================================================================
export function renderMetricCards(data, layer) {
  const s = fiveNumber(data, layer), c = LAYER_CONFIG[layer];
  ['min', 'q1', 'median', 'q3', 'max'].forEach(k => { $(`metric-${k}`).textContent = f0(s[k]); });
  document.querySelectorAll('.js-unit').forEach(e => { e.textContent = `${c.short} · ${c.unit}`; });
  ['min', 'q1', 'median', 'q3', 'max'].forEach(k => { $(`fns-${k}`).textContent = f0(s[k]); });
  $('stat-layer-name').textContent = `${c.short} · ${c.unit}`;
  const sorted = [...data].sort((a, b) => b[layer] - a[layer]);
  const row = (d, i, lbl) => `<tr><td>${String(lbl).includes('up') ? '▲' : '▼'} ${d.provinsi}</td><td>${f0(d[layer])}</td></tr>`;
  $('stat-extremes').innerHTML =
    sorted.slice(0, 5).map((d, i) => row(d, i, 'arrow-up-circle')).join('') +
    '<tr><td colspan="2" class="row-sep"></td></tr>' +
    sorted.slice(-5).reverse().map((d, i) => row(d, i, 'arrow-down-circle')).join('');
}

// ===================================================================
// Daftar provinsi
// ===================================================================
let _listCtx = null;
export function renderProvinceList(data, layer, onClick) {
  _listCtx = { data, layer, onClick };
  _drawList();
  const input = $('search-prov');
  if (input && !input.dataset.bound) { input.dataset.bound = '1'; input.addEventListener('input', _drawList); }
}
function _drawList() {
  if (!_listCtx) return;
  const { data, layer, onClick } = _listCtx, q = ($('search-prov')?.value || '').toLowerCase();
  const stat = fiveNumber(data, layer);
  const ranked = [...data].sort((a, b) => b[layer] - a[layer]).map((d, i) => ({ d, rank: i + 1 }));
  const sel = document.querySelector('.prov-item.selected')?.dataset.provinsi;
  const el = $('prov-list'); el.innerHTML = '';
  $('list-caption').textContent = `Diurutkan menurut ${LAYER_CONFIG[layer].short} (${LAYER_CONFIG[layer].unit})`;
  ranked.filter(({ d }) => d.provinsi.toLowerCase().includes(q)).forEach(({ d, rank }) => {
    const st = CATEGORY_STYLE[getCategory(d[layer], stat)];
    const li = document.createElement('li');
    li.className = 'prov-item' + (d.provinsi === sel ? ' selected' : '');
    li.dataset.provinsi = d.provinsi;
    li.innerHTML = `
      <div class="prov-item-left"><span class="prov-rank">${rank}</span><span class="prov-dot" style="background:${st.dot}"></span><span class="prov-item-name">${d.provinsi}</span></div>
      <span class="prov-item-val" style="background:${st.bg};color:${st.color}">${f0(d[layer])}</span>`;
    li.addEventListener('click', () => onClick(d));
    el.appendChild(li);
  });
}
export function highlightListItem(name) {
  document.querySelectorAll('.prov-item').forEach(li => {
    li.classList.toggle('selected', li.dataset.provinsi === name);
    if (li.dataset.provinsi === name) li.scrollIntoView({ block: 'nearest' });
  });
}

// ===================================================================
// Detail provinsi
// ===================================================================
export function renderSidebarDetail(prov, allData, layer) {
  $('sidebar-empty').classList.add('d-none');
  $('sidebar-detail').classList.remove('d-none');
  $('det-prov-name').textContent = prov.provinsi;
  const stat = fiveNumber(allData, layer), st = CATEGORY_STYLE[getCategory(prov[layer], stat)];
  const badge = $('det-badge');
  badge.textContent = st.label;
  badge.style.cssText = `background:${st.bg};color:${st.color};border-color:${st.border}`;
  const rank = [...allData].sort((a, b) => b[layer] - a[layer]).findIndex(d => d.provinsi === prov.provinsi) + 1;
  $('det-rank').textContent = `Peringkat ${rank} dari ${allData.length} menurut ${LAYER_CONFIG[layer].short} (relatif antar provinsi)`;
  $('det-pvout').textContent = f0(prov.pvout);
  $('det-ghi').textContent = f0(prov.ghi);
  $('det-range').textContent = `${f0(prov.pvout_min)} – ${f0(prov.pvout_max)}`;
  $('det-dni').textContent = `${f0(prov.dni)} kWh/m²`;
  $('det-dif').textContent = `${f0(prov.dif)} kWh/m²`;
  $('det-gti').textContent = `${f0(prov.gti)} kWh/m²`;
  $('det-opta').textContent = `${f1(prov.opta)}°`;
  $('det-temp').textContent = `${f1(prov.temp)} °C`;
  renderMonthly('chart-prov-monthly', [
    { label: prov.provinsi, data: prov.pvout_bulanan, color: '#EA580C' },
    { label: 'Rata-rata provinsi', data: nationalMonthly(allData), color: '#64748B', dashed: true },
  ]);
}
export function resetSidebar() {
  $('sidebar-empty').classList.remove('d-none');
  $('sidebar-detail').classList.add('d-none');
}

// ===================================================================
// Panel titik terpilih
// ===================================================================
export function renderPointPanel(pt) {
  $('point-empty').classList.add('d-none');
  $('point-info').classList.remove('d-none');
  $('pt-coord').textContent = `${pt.lat.toFixed(3)}°, ${pt.lon.toFixed(3)}°`;
  $('pt-pvout').textContent = f0(pt.pvout); $('pt-ghi').textContent = f0(pt.ghi);
  $('pt-dni').textContent = f0(pt.dni);     $('pt-gti').textContent = f0(pt.gti);
  $('pt-temp').textContent = f1(pt.temp);   $('pt-opta').textContent = pt.opta ?? '—';
}

// ===================================================================
// Kalkulator PLTS atap
// ===================================================================
let _loc = null, _allData = [], _pointOpt = null;

export function initCalculator(allData) {
  _allData = allData;
  const sel = $('c-loc');
  sel.innerHTML = '<option value="">— Pilih lokasi —</option>' +
    PROVINCE_ORDER.filter(n => allData.some(d => d.provinsi === n)).map(n => `<option value="prov:${n}">${n}</option>`).join('');
  sel.addEventListener('change', () => {
    const v = sel.value;
    if (v.startsWith('prov:')) { const d = allData.find(x => x.provinsi === v.slice(5)); _loc = { type: 'prov', name: d.provinsi, pvout: d.pvout, monthly: d.pvout_bulanan }; }
    else if (v === 'point' && _pointOpt) _loc = _pointOpt;
    else _loc = null;
    runCalc();
  });
  $('c-tf').value = CALC_DEFAULTS.tarif; $('c-bk').value = CALC_DEFAULTS.biaya;
  $('c-np').value = CALC_DEFAULTS.panels; $('c-wp').value = CALC_DEFAULTS.wp; $('c-sc').value = CALC_DEFAULTS.selfUse;
  const sync = () => { $('lv-np').textContent = $('c-np').value; $('lv-wp').textContent = $('c-wp').value; $('lv-sc').textContent = $('c-sc').value; runCalc(); };
  ['c-np', 'c-wp', 'c-sc', 'c-tf', 'c-bk'].forEach(id => $(id).addEventListener('input', sync));
  $('calc-form').addEventListener('submit', e => e.preventDefault());
}

/** Pilih provinsi di dropdown kalkulator (tanpa pindah view). */
export function setCalcProvince(prov) {
  $('c-loc').value = `prov:${prov.provinsi}`;
  _loc = { type: 'prov', name: prov.provinsi, pvout: prov.pvout, monthly: prov.pvout_bulanan };
  runCalc();
}

/** Daftarkan titik peta sebagai opsi lokasi; select=true untuk memilihnya. */
export function setCalcPoint(pt, select = false) {
  _pointOpt = { type: 'point', name: `Titik peta (${pt.lat.toFixed(3)}°, ${pt.lon.toFixed(3)}°)`, pvout: pt.pvout, monthly: pt.monthly, pt };
  const sel = $('c-loc');
  let opt = sel.querySelector('option[value="point"]');
  if (!opt) { opt = document.createElement('option'); opt.value = 'point'; sel.insertBefore(opt, sel.options[1]); }
  opt.textContent = '📍 ' + _pointOpt.name;
  if (select) { sel.value = 'point'; _loc = _pointOpt; runCalc(); }
}

export function runCalc() {
  if (!_loc) { $('calc-empty').classList.remove('d-none'); $('calc-result').classList.add('d-none'); return; }
  $('calc-empty').classList.add('d-none'); $('calc-result').classList.remove('d-none');
  const n = +$('c-np').value || 0, wp = +$('c-wp').value || 0, tf = +$('c-tf').value || 0, bk = +$('c-bk').value || 0;
  const sc = Math.min(100, Math.max(0, +$('c-sc').value || 0)) / 100;
  const kwp = n * wp / 1000, prod = kwp * _loc.pvout, save = prod * sc * tf, cost = kwp * bk;
  const pb = save > 0 ? cost / save : NaN;

  $('cr-loc').textContent = _loc.name;
  $('cr-sub').textContent = _loc.type === 'point' ? 'Nilai dari grid 0,05° (±5 km)' : 'Rata-rata PVOUT provinsi';
  $('cr-prod').textContent = f0(prod);
  $('cr-payback').textContent = isFinite(pb) ? `${f1(pb)} th` : '—';
  $('cr-kwp').textContent = `${f1(kwp)} kWp`;
  $('cr-save').textContent = `Rp ${f0(save)}`;
  $('cr-cost').textContent = `Rp ${f0(cost)}`;
  $('cr-pvout').textContent = `${f0(_loc.pvout)} kWh/kWp`;
  const stat = fiveNumber(_allData, 'pvout'), st = CATEGORY_STYLE[getCategory(_loc.pvout, stat)];
  const b = $('cr-cat'); b.textContent = `Potensi ${st.label}`; b.style.cssText = `background:${st.bg};color:${st.color};border-color:${st.border}`;

  renderCalcMonthly('chart-calc', _loc.monthly.map(v => (v || 0) * kwp));
  renderPayback('chart-payback', save, cost);
}

// ===================================================================
// Download PDF & Excel
// ===================================================================
export function downloadExcel(data) {
  const rows = [...data].sort((a, b) => b.pvout - a.pvout).map((d, i) => ({
    'Peringkat PVOUT': i + 1, 'Provinsi': d.provinsi,
    'PVOUT (kWh/kWp/th)': d.pvout, 'GHI (kWh/m²/th)': d.ghi, 'DNI (kWh/m²/th)': d.dni,
    'GTI (kWh/m²/th)': d.gti, 'DIF (kWh/m²/th)': d.dif, 'Suhu (°C)': d.temp, 'Sudut optimal (°)': d.opta,
    'PVOUT min sel': d.pvout_min, 'PVOUT maks sel': d.pvout_max, 'PVOUT std sel': d.pvout_std,
  }));
  const monthly = [...data].sort((a, b) => a.provinsi.localeCompare(b.provinsi)).map(d =>
    Object.fromEntries([['Provinsi', d.provinsi], ...MONTHS.map((m, i) => [`${m} (kWh/kWp)`, d.pvout_bulanan[i]])]));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Provinsi');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(monthly), 'PVOUT Bulanan');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
    ['Sumber', 'Global Solar Atlas 2.0 (World Bank Group, ESMAP, Solargis), LTA 1999–2018'],
    ['Catatan', 'Nilai provinsi = rata-rata sel raster dalam poligon; bukan nilai kota tertentu.'],
  ]), 'Catatan');
  XLSX.writeFile(wb, 'solar_indonesia_provinsi.xlsx');
}

export function downloadPDF(data) {
  const { jsPDF } = window.jspdf, doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const rows = [...data].sort((a, b) => b.pvout - a.pvout);
  const cols = [['#', 8], ['Provinsi', 52], ['PVOUT', 20], ['GHI', 20], ['DNI', 20], ['GTI', 20], ['Suhu °C', 18], ['Opt °', 14]];
  let y = 0;
  const header = () => {
    doc.setFillColor(194, 65, 12); doc.rect(0, 0, 210, 22, 'F');
    doc.setTextColor(255); doc.setFontSize(15); doc.text('Laporan Potensi Energi Surya Indonesia', 12, 11);
    doc.setFontSize(8.5); doc.text('Global Solar Atlas v2 · rata-rata jangka panjang 1999–2018 · 34 provinsi', 12, 17);
    doc.setTextColor(30); doc.setFontSize(8.5); doc.setFont(undefined, 'bold');
    let x = 12; y = 30;
    cols.forEach(([t, w]) => { doc.text(t, x, y); x += w; });
    doc.setFont(undefined, 'normal'); doc.line(12, y + 1.5, 198, y + 1.5); y += 6;
  };
  header();
  rows.forEach((d, i) => {
    if (y > 275) { doc.addPage(); header(); }
    const cells = [i + 1, d.provinsi, f0(d.pvout), f0(d.ghi), f0(d.dni), f0(d.gti), f1(d.temp), f1(d.opta)];
    let x = 12; cells.forEach((c, k) => { doc.text(String(c), x, y); x += cols[k][1]; }); y += 6;
  });
  y += 4; doc.setFontSize(7.5); doc.setTextColor(90);
  doc.text('PVOUT: kWh/kWp/tahun · GHI/DNI/GTI: kWh/m²/tahun. Nilai provinsi = rata-rata sel raster dalam poligon (ilustratif).', 12, y);
  doc.text('Sumber: Global Solar Atlas 2.0 (World Bank Group, ESMAP, Solargis). Poligon: BAKOSURTANAL 1:250.000.', 12, y + 4);
  doc.save('laporan_solar_indonesia.pdf');
}
