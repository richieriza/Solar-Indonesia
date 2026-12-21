/**
 * chartEngine.js — Chart.js Rendering
 * =====================================
 * Murni render charts; semua fungsi menerima data eksplisit.
 */

import { LAYER_CONFIG, MONTHS, colorFn } from './config.js';

const _charts = {};
const _destroy = id => { if (_charts[id]) { _charts[id].destroy(); delete _charts[id]; } };
const _ctx = id => document.getElementById(id)?.getContext('2d') ?? null;

const FONT = "Roboto, sans-serif", MONO = "Roboto, sans-serif", GRID = 'rgba(0,0,0,0.06)';
Chart.defaults.font.family = FONT;
Chart.defaults.color = '#64748B';

const short = n => n.replace(/^(Kalimantan|Sulawesi|Sumatera|Nusa Tenggara)\s/, m => m.slice(0, 3) + '. ');

// ===================================================================
// 1. Peringkat provinsi (bar) untuk layer aktif
// ===================================================================
export function renderRanking(canvasId, data, layer, highlight = null) {
  _destroy(canvasId);
  const ctx = _ctx(canvasId); if (!ctx) return;
  const cfg = LAYER_CONFIG[layer];
  const sorted = [...data].filter(d => d[layer] != null).sort((a, b) => b[layer] - a[layer]);
  const col = d => d.provinsi === highlight ? '#0F172A' : colorFn((d[layer] - cfg.min) / (cfg.max - cfg.min));

  _charts[canvasId] = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: sorted.map(d => short(d.provinsi)),
      datasets: [{ data: sorted.map(d => d[layer]), backgroundColor: sorted.map(col), borderColor: 'rgba(0,0,0,.25)', borderWidth: 0.5, borderRadius: 2 }],
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => `${cfg.short}: ${Math.round(c.raw).toLocaleString('id-ID')} ${cfg.unit}` } } },
      scales: {
        x: { ticks: { font: { size: 7 }, maxRotation: 90 }, grid: { display: false } },
        y: { min: Math.floor(cfg.min * 0.9 / 50) * 50, title: { display: true, text: cfg.unit, font: { size: 9 } }, grid: { color: GRID }, ticks: { font: { family: MONO, size: 8 } } },
      },
      animation: { duration: 400 },
    },
  });
}

// ===================================================================
// 2. Profil bulanan: satu atau lebih seri (provinsi / nasional / titik)
// ===================================================================
export function renderMonthly(canvasId, series) {
  _destroy(canvasId);
  const ctx = _ctx(canvasId); if (!ctx) return;
  _charts[canvasId] = new Chart(ctx, {
    type: 'line',
    data: {
      labels: MONTHS,
      datasets: series.map(s => ({
        label: s.label, data: s.data, borderColor: s.color, backgroundColor: s.color + '22',
        borderWidth: s.dashed ? 1.5 : 2.2, borderDash: s.dashed ? [5, 4] : [], pointRadius: 2.5, tension: 0.3, fill: false,
      })),
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: {
        legend: { position: 'top', labels: { boxWidth: 10, font: { size: 9 } } },
        tooltip: { callbacks: { label: c => `${c.dataset.label}: ${c.raw != null ? Math.round(c.raw) : '—'} kWh/kWp` } },
      },
      scales: {
        x: { grid: { display: false }, ticks: { font: { size: 9 } } },
        y: { grid: { color: GRID }, ticks: { font: { family: MONO, size: 8 } } },
      },
      animation: { duration: 300 },
    },
  });
}

// ===================================================================
// 3. Kalkulator: produksi bulanan (bar)
// ===================================================================
export function renderCalcMonthly(canvasId, monthlyKwh) {
  _destroy(canvasId);
  const ctx = _ctx(canvasId); if (!ctx) return;
  const mx = Math.max(...monthlyKwh, 1);
  _charts[canvasId] = new Chart(ctx, {
    type: 'bar',
    data: { labels: MONTHS, datasets: [{ label: 'Produksi', data: monthlyKwh, backgroundColor: monthlyKwh.map(v => colorFn(0.25 + 0.6 * v / mx)), borderColor: 'rgba(0,0,0,.2)', borderWidth: 1, borderRadius: 4 }] },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => `${Math.round(c.raw).toLocaleString('id-ID')} kWh` } } },
      scales: {
        x: { grid: { display: false } },
        y: { beginAtZero: true, title: { display: true, text: 'kWh / bulan', font: { size: 9 } }, grid: { color: GRID }, ticks: { font: { family: MONO, size: 8 } } },
      },
      animation: { duration: 350 },
    },
  });
}

// ===================================================================
// 4. Kalkulator: akumulasi penghematan vs biaya (garis, 0–25 tahun)
// ===================================================================
export function renderPayback(canvasId, annualSaving, cost, years = 25) {
  _destroy(canvasId);
  const ctx = _ctx(canvasId); if (!ctx) return;
  const labels = Array.from({ length: years + 1 }, (_, i) => i);
  const cum = labels.map(y => annualSaving * y / 1e6);   // juta Rp
  _charts[canvasId] = new Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [
        { label: 'Akumulasi penghematan', data: cum, borderColor: '#EA580C', backgroundColor: 'rgba(234,88,12,.12)', fill: true, pointRadius: 0, borderWidth: 2.2, tension: 0 },
        { label: 'Biaya instalasi', data: labels.map(() => cost / 1e6), borderColor: '#475569', borderDash: [6, 4], pointRadius: 0, borderWidth: 1.6 },
      ],
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { position: 'top', labels: { boxWidth: 10, font: { size: 10 } } }, tooltip: { callbacks: { label: c => `${c.dataset.label}: Rp ${c.raw.toLocaleString('id-ID', { maximumFractionDigits: 1 })} jt` } } },
      scales: {
        x: { title: { display: true, text: 'Tahun', font: { size: 9 } }, grid: { display: false }, ticks: { font: { size: 9 } } },
        y: { beginAtZero: true, title: { display: true, text: 'Juta Rp', font: { size: 9 } }, grid: { color: GRID }, ticks: { font: { family: MONO, size: 8 } } },
      },
      animation: { duration: 350 },
    },
  });
}

export function destroyAll() { Object.keys(_charts).forEach(_destroy); }
