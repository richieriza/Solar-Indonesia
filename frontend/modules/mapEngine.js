/**
- mapEngine.js — Leaflet.js Map Controller
- ==========================================
- Mengurus: peta dasar, heatmap raster (L.imageOverlay), choropleth provinsi,
- tooltip floating, legenda, highlight, dan klik (provinsi + titik).
- Perubahan state di-emit ke StateManager — TIDAK import uiController/chartEngine.
 */

import {
  LAYER_CONFIG, colorFn, legendLabels, MAP_CENTER, MAP_ZOOM, MAP_MIN_ZOOM, MAP_MAX_ZOOM,
  MAP_BOUNDS, DATA_BASE, normalizeProvinceName,
} from './config.js';
import { lookupPoint } from './api.js';
import StateManager from './stateManager.js';

let _map = null, _geoLayer = null, _geoData = null, _heat = null, _marker = null;
let _layer = 'pvout', _legend = null, _tooltipEl = null;
let _showHeat = true, _showChoro = false, _heatOpacity = 0.8;

// ===================================================================
// Tooltip
// ===================================================================
function _createFloatingTooltip() {
  _tooltipEl = document.createElement('div');
  _tooltipEl.id = 'map-floating-tooltip';
  _tooltipEl.className = 'map-floating-tooltip hidden';
  document.getElementById('map-container')?.appendChild(_tooltipEl);
}

function _showTooltip(e, props) {
  if (!_tooltipEl) return;
  const cfg = LAYER_CONFIG[_layer], val = props[_layer];
  const fmt = v => (v != null ? Math.round(v).toLocaleString('id-ID') : '—');
  _tooltipEl.innerHTML = `
    <div class="mtt-prov">${props.provinsi || props.__province_key || '—'}</div>
    <div class="mtt-row"><span class="mtt-label">${cfg.short} (rata-rata)</span><span class="mtt-value">${fmt(val)} ${cfg.unit}</span></div>
    <div class="mtt-row"><span class="mtt-label">PVOUT</span><span class="mtt-value">${fmt(props.pvout)} kWh/kWp</span></div>
    <div class="mtt-hint">Klik untuk detail →</div>`;
  _tooltipEl.classList.remove('hidden');
  _moveTooltip(e);
}

function _moveTooltip(e) {
  if (!_tooltipEl || _tooltipEl.classList.contains('hidden')) return;
  const r = document.getElementById('map-container')?.getBoundingClientRect();
  if (!r) return;
  const x = e.originalEvent.clientX - r.left, y = e.originalEvent.clientY - r.top;
  const w = _tooltipEl.offsetWidth || 200, h = _tooltipEl.offsetHeight || 100;
  _tooltipEl.style.left = ((x + w + 16 > r.width)  ? x - w - 12 : x + 14) + 'px';
  _tooltipEl.style.top  = ((y + h + 16 > r.height) ? y - h - 12 : y + 14) + 'px';
}
const _hideTooltip = () => _tooltipEl?.classList.add('hidden');

// ===================================================================
// Choropleth styling
// ===================================================================
function _style(feature) {
  const cfg = LAYER_CONFIG[_layer], p = feature.properties, val = p[_layer];
  if (!p.__has_data || val == null) {
    return { fillColor: '#CBD5E1', weight: 0.8, color: '#94A3B8', opacity: 1, fillOpacity: _showChoro ? 0.4 : 0, dashArray: '4' };
  }
  const t = (val - cfg.min) / (cfg.max - cfg.min);
  return {
    fillColor: colorFn(t), weight: _showChoro ? 0.8 : 0.8,
    color: _showChoro ? 'rgba(0,0,0,0.25)' : 'rgba(15,23,42,0.4)', opacity: 1,
    fillOpacity: _showChoro ? 0.85 : 0, dashArray: '',
  };
}

function _onMouseOver(e) {
  e.target.setStyle({ weight: 2.5, color: '#1E293B', fillOpacity: _showChoro ? 0.95 : 0.12, fillColor: _showChoro ? undefined : '#ffffff' });
  e.target.bringToFront();
  _showTooltip(e, e.target.feature.properties);
}
function _onMouseOut(e) { _geoLayer?.resetStyle(e.target); _hideTooltip(); }

function _onClick(e, feature) {
  L.DomEvent.stopPropagation(e);
  const p = feature.properties;
  _setPoint(e.latlng);
  if (!p.__has_data) return;
  const match = StateManager.get('globalData').find(d => d.provinsi === p.__province_key);
  if (match) StateManager.set('selectedProvince', match);
}

function _setPoint(latlng) {
  const pt = lookupPoint(latlng.lat, latlng.lng);
  if (!pt) return;
  if (_marker) _map.removeLayer(_marker);
  _marker = L.circleMarker(latlng, { radius: 7, color: '#0F172A', weight: 2, fillColor: '#fff', fillOpacity: 1 }).addTo(_map);
  StateManager.set('selectedPoint', pt);
}

// ===================================================================
// Legenda
// ===================================================================
function _createLegend() {
  _legend?.remove();
  const cfg = LAYER_CONFIG[_layer], control = L.control({ position: 'bottomleft' });
  control.onAdd = () => {
    const div = L.DomUtil.create('div', 'map-legend');
    const stops = Array.from({ length: 50 }, (_, i) => colorFn(i / 49)).join(',');
    const f = v => Math.round(v).toLocaleString('id-ID');
    div.innerHTML = `
      <div class="legend-title">${cfg.title.replace(/\(.*\)/, '').trim()}</div>
      <div class="legend-gradient" style="background: linear-gradient(to right, ${stops})"></div>
      <div class="legend-labels"><span>${f(cfg.min)}</span><span></span><span>${legendLabels[2]}</span><span></span><span>${f(cfg.max)}</span></div>
      <div class="legend-unit">${cfg.unit} · persentil 2–98</div>`;
    return div;
  };
  control.addTo(_map);
  _legend = control;
}

// ===================================================================
// Public API
// ===================================================================
export function initMap(containerId) {
  _map = L.map(containerId, {
    center: MAP_CENTER, zoom: MAP_ZOOM, minZoom: MAP_MIN_ZOOM, maxZoom: MAP_MAX_ZOOM, zoomControl: false,
    zoomSnap: 0.25, zoomDelta: 0.5, wheelPxPerZoomLevel: 90,
  });
  _map.setMaxBounds(L.latLngBounds(L.latLng(-14, 92), L.latLng(9, 144)));

  _map.createPane('heat');   // z-index diatur di style.css (.leaflet-heat-pane)

  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors · Data: Global Solar Atlas (World Bank, ESMAP, Solargis)',
    maxZoom: MAP_MAX_ZOOM,
  }).addTo(_map);

  L.control.zoom({ position: 'topright' }).addTo(_map);
  _createFloatingTooltip();

  // Klik di luar poligon provinsi (mis. pulau kecil yang tak ada di 1:250.000)
  _map.on('click', e => { _hideTooltip(); _setPoint(e.latlng); });

  _setHeat();
}

function _setHeat() {
  const url = `${DATA_BASE}overlay_${_layer}.png`;
  if (_heat) { _heat.setUrl(url); }
  else {
    _heat = L.imageOverlay(url, MAP_BOUNDS, { opacity: _heatOpacity, pane: 'heat', interactive: false });
  }
  if (_showHeat && !_map.hasLayer(_heat)) _heat.addTo(_map);
  if (!_showHeat && _map.hasLayer(_heat)) _map.removeLayer(_heat);
  _heat.setOpacity(_heatOpacity);
}

export function renderChoropleth(geojson) {
  _geoData = geojson;
  _geoLayer?.remove();
  _geoLayer = L.geoJSON(geojson, {
    style: _style,
    onEachFeature: (f, layer) => layer.on({
      mouseover: _onMouseOver, mousemove: _moveTooltip, mouseout: _onMouseOut, click: e => _onClick(e, f),
    }),
  }).addTo(_map);
  try { _map.fitBounds(_geoLayer.getBounds(), { padding: [10, 10] }); }
  catch (_) { _map.setView(MAP_CENTER, MAP_ZOOM); }
  _createLegend();
}

export function switchLayer(layerName) {
  _layer = layerName;
  _setHeat();
  _geoLayer?.setStyle(_style);
  _createLegend();
}

export function setHeatVisible(v)  { _showHeat = v;  _setHeat(); }
export function setHeatOpacity(o)  { _heatOpacity = o; _heat?.setOpacity(o); }
export function setChoroVisible(v) { _showChoro = v; _geoLayer?.setStyle(_style); }

export function highlightProvince(provinceName) {
  if (!_geoLayer) return;
  const target = normalizeProvinceName(provinceName);
  _geoLayer.eachLayer(layer => {
    if (layer.feature.properties.__province_key === target) {
      layer.setStyle({ weight: 3, color: '#0F172A', fillOpacity: _showChoro ? 0.95 : 0 });
      if (layer.getBounds) _map.fitBounds(layer.getBounds(), { maxZoom: 8, padding: [40, 40] });
    } else {
      _geoLayer.resetStyle(layer);
    }
  });
}

export function resetHighlight() { _geoLayer?.eachLayer(l => _geoLayer.resetStyle(l)); }

/** Letakkan marker & pilih titik dari luar (mis. dari kalkulator). */
export function focusPoint(pt) {
  if (!_map || !pt) return;
  if (_marker) _map.removeLayer(_marker);
  _marker = L.circleMarker([pt.lat, pt.lon], { radius: 7, color: '#0F172A', weight: 2, fillColor: '#fff', fillOpacity: 1 }).addTo(_map);
}

export function invalidateSize() { _map?.invalidateSize(); }