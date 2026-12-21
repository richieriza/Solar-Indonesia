/**
 * stateManager.js — Centralized Observer-based State Management
 * =============================================================
 * Pola: simple pub/sub. Modul tidak saling import untuk koordinasi —
 * semua komunikasi antar modul melewati StateManager ini.
 */

const _state = {
  activeView:       'peta',   // 'peta' | 'kalkulator' | 'info'
  activeLayer:      'pvout',  // 'pvout' | 'ghi' | 'dni' | 'gti' | 'dif'
  selectedProvince: null,     // objek provinsi (dari provinsi.json)
  selectedPoint:    null,     // hasil lookup grid {lat, lon, pvout, ...}
  globalData:       [],       // array 34 provinsi
  geojson:          null,     // GeoJSON yang sudah di-join
  isReady:          false,
};

const _listeners = {};

const StateManager = {
  on(event, fn)  { (_listeners[event] ||= []).push(fn); },
  off(event, fn) { if (_listeners[event]) _listeners[event] = _listeners[event].filter(f => f !== fn); },
  emit(event, payload) {
    (_listeners[event] || []).forEach(fn => {
      try { fn(payload); } catch (err) { console.error(`[StateManager] listener "${event}":`, err); }
    });
  },
  set(key, value) {
    if (!(key in _state)) console.warn(`[StateManager] Unknown state key: "${key}"`);
    const prev = _state[key];
    _state[key] = value;
    (_listeners[key] || []).forEach(fn => {
      try { fn(value, prev); } catch (err) { console.error(`[StateManager] listener "${key}":`, err); }
    });
  },
  get(key)   { return _state[key]; },
  snapshot() { return { ..._state }; },
};

export default StateManager;
