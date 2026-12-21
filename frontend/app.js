/**
 * app.js — Slim Orchestrator
 * ===========================
 * Hanya bertugas:
 *   1. Bootstrap: muat data statis → init peta
 *   2. Wire up StateManager listeners
 *   3. Delegasi semua logic ke modul spesialisnya
 */

import StateManager from './modules/stateManager.js';
import { setRanges, LAYER_CONFIG } from './modules/config.js';
import { loadProvinces, loadGeoJSON, loadGrid, joinDataToGeoJSON } from './modules/api.js';
import {
  initMap, renderChoropleth, switchLayer, highlightProvince,
  setHeatVisible, setHeatOpacity, setChoroVisible, invalidateSize,
} from './modules/mapEngine.js';
import { renderRanking, renderMonthly } from './modules/chartEngine.js';
import {
  showLoader, showError, initViewSwitcher, initTabs, initLayerControls,
  renderMetricCards, renderProvinceList, highlightListItem,
  renderSidebarDetail, resetSidebar, renderPointPanel, nationalMonthly,
  initCalculator, setCalcProvince, setCalcPoint, downloadPDF, downloadExcel,
} from './modules/uiController.js';

// ===================================================================
// Bootstrap
// ===================================================================
document.addEventListener('DOMContentLoaded', async () => {
  console.info('[APP] Bootstrap start ...');
  showLoader(true, 'Mengunduh data provinsi, batas wilayah, dan grid surya ...');

  let apiData, geojson, gridMeta;
  try {
    [apiData, geojson, gridMeta] = await Promise.all([loadProvinces(), loadGeoJSON(), loadGrid()]);
  } catch (err) {
    showError('Gagal memuat data',
      `Pastikan folder <code>frontend/data/</code> berisi hasil <code>backend/prepare_data.py</code>
       dan situs dibuka lewat server (bukan file://).<br><small style="opacity:.7">${err.message}</small>`);
    return;
  }
  setRanges(gridMeta.range);

  showLoader(true, 'Menggabungkan data ke peta ...');
  const joined = joinDataToGeoJSON(geojson, apiData);
  StateManager.set('globalData', apiData);
  StateManager.set('geojson', joined);

  showLoader(true, 'Merender peta ...');
  initMap('map-container');
  renderChoropleth(joined);

  const layer = StateManager.get('activeLayer');
  initTabs();
  initViewSwitcher(id => { StateManager.set('activeView', id); if (id === 'peta') setTimeout(invalidateSize, 50); });
  initLayerControls({
    onLayer:   k => StateManager.set('activeLayer', k),
    onHeat:    setHeatVisible,
    onChoro:   setChoroVisible,
    onOpacity: setHeatOpacity,
  });
  _refreshLayerViews(apiData, layer);
  initCalculator(apiData);
  _refreshMonthly(apiData);
  _bindButtons(apiData);
  _wireStateListeners(apiData);

  showLoader(false);
  StateManager.set('isReady', true);
  console.info('[APP] Ready ✓');
});

// ===================================================================
// Komponen yang bergantung pada layer aktif
// ===================================================================
function _refreshLayerViews(data, layer) {
  renderMetricCards(data, layer);
  renderProvinceList(data, layer, prov => StateManager.set('selectedProvince', prov));
  renderRanking('chart-rank', data, layer, StateManager.get('selectedProvince')?.provinsi);
  document.getElementById('rank-layer').textContent = `${LAYER_CONFIG[layer].short} · ${LAYER_CONFIG[layer].unit}`;
}

function _refreshMonthly(data) {
  const prov = StateManager.get('selectedProvince'), pt = StateManager.get('selectedPoint');
  const series = [{ label: 'Rata-rata provinsi', data: nationalMonthly(data), color: '#64748B', dashed: true }];
  if (prov) series.unshift({ label: prov.provinsi, data: prov.pvout_bulanan, color: '#EA580C' });
  if (pt)   series.push({ label: 'Titik peta', data: pt.monthly, color: '#2563EB' });
  renderMonthly('chart-monthly', series);
}

// ===================================================================
// StateManager Listeners
// ===================================================================
function _wireStateListeners(data) {
  StateManager.on('activeLayer', layer => {
    switchLayer(layer);
    _refreshLayerViews(data, layer);
    const p = StateManager.get('selectedProvince');
    if (p) { renderSidebarDetail(p, data, layer); highlightListItem(p.provinsi); }
  });

  StateManager.on('selectedProvince', prov => {
    if (!prov) { resetSidebar(); return; }
    const layer = StateManager.get('activeLayer');
    renderSidebarDetail(prov, data, layer);
    highlightListItem(prov.provinsi);
    highlightProvince(prov.provinsi);
    renderRanking('chart-rank', data, layer, prov.provinsi);
    _refreshMonthly(data);
    document.getElementById('tab-btn-detail')?.click();
    setCalcProvince(prov);
  });

  StateManager.on('selectedPoint', pt => {
    renderPointPanel(pt);
    setCalcPoint(pt, false);
    _refreshMonthly(data);
  });
}

// ===================================================================
// Tombol
// ===================================================================
function _bindButtons(data) {
  document.getElementById('btn-dl-pdf')?.addEventListener('click', () => downloadPDF(data));
  document.getElementById('btn-dl-excel')?.addEventListener('click', () => downloadExcel(data));
  document.getElementById('btn-to-calc')?.addEventListener('click', () => {
    const p = StateManager.get('selectedProvince'); if (p) setCalcProvince(p);
    document.getElementById('nav-kalkulator')?.click();
  });
  document.getElementById('btn-pt-calc')?.addEventListener('click', () => {
    const pt = StateManager.get('selectedPoint'); if (pt) setCalcPoint(pt, true);
    document.getElementById('nav-kalkulator')?.click();
  });
}

// Kotak cari di topbar membuka daftar provinsi
document.getElementById('search-prov').addEventListener('focus', () => document.getElementById('tab-btn-list').click());
