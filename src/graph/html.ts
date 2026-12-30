import type { GraphData } from "../core/graph.js";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function serializeForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

const STYLES = `
:root {
  --bg-0: #060914;
  --bg-1: #0d162b;
  --ink: #e2e8f0;
  --ink-dim: #94a3b8;
  --ink-faint: #64748b;
  --idea: #f59e0b;
  --idea-bright: #fde68a;
  --source: #38bdf8;
  --source-bright: #bae6fd;
  --glass: rgba(10, 16, 30, 0.82);
  --glass-soft: rgba(10, 16, 30, 0.62);
  --line: rgba(255, 255, 255, 0.14);
  --line-strong: rgba(255, 255, 255, 0.24);
  --radius: 18px;
  --font: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  --mono: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace;
}
* { box-sizing: border-box; }
html, body { margin: 0; width: 100%; height: 100%; overflow: hidden; background: radial-gradient(ellipse at 50% 22%, var(--bg-1) 0%, var(--bg-0) 55%, #020408 100%); color: var(--ink); font-family: var(--font); -webkit-font-smoothing: antialiased; }
button, input { font-family: inherit; color: inherit; }
#scene { position: fixed; inset: 0; width: 100%; height: 100%; display: block; touch-action: none; cursor: grab; }
#scene.dragging { cursor: grabbing; }
#scene.pointing { cursor: pointer; }
.glass { background: var(--glass); border: 1px solid var(--line); backdrop-filter: blur(28px) saturate(180%); -webkit-backdrop-filter: blur(28px) saturate(180%); box-shadow: 0 18px 48px rgba(0, 0, 0, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.14); }
.hud { position: fixed; top: 14px; left: 0; right: 0; z-index: 40; display: flex; justify-content: center; padding: 0 14px; pointer-events: none; }
.hud-main { display: flex; align-items: center; flex-wrap: wrap; justify-content: center; gap: 8px 10px; max-width: min(1180px, 100%); padding: 7px 12px 7px 14px; border-radius: 999px; pointer-events: auto; font-size: 12px; }
.brand { display: inline-flex; align-items: center; gap: 8px; min-width: 0; }
.orb { width: 20px; height: 20px; border-radius: 50%; display: inline-grid; place-items: center; background: rgba(255, 255, 255, 0.05); box-shadow: 0 0 14px rgba(56, 189, 248, 0.28); flex: none; }
.orb i { width: 7px; height: 7px; border-radius: 50%; background: var(--source); box-shadow: 0 0 10px var(--source); animation: orbPulse 3.2s ease-in-out infinite; }
@keyframes orbPulse { 0%, 100% { opacity: 0.65; transform: scale(0.86); } 50% { opacity: 1; transform: scale(1.12); } }
.brand-title { font-weight: 800; letter-spacing: 0.12em; font-size: 10.5px; color: #fff; white-space: nowrap; }
.sep { color: var(--ink-faint); }
.project-name { color: var(--ink-dim); font-weight: 600; font-size: 11.5px; max-width: 220px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.divider { width: 1px; height: 18px; background: rgba(255, 255, 255, 0.14); }
.filters { display: inline-flex; align-items: center; gap: 4px; background: rgba(0, 0, 0, 0.35); border: 1px solid rgba(255, 255, 255, 0.1); border-radius: 999px; padding: 3px; }
.pill { display: inline-flex; align-items: center; gap: 6px; border: 1px solid transparent; background: transparent; color: var(--ink-dim); padding: 4px 10px; border-radius: 999px; font-size: 11px; font-weight: 600; cursor: pointer; white-space: nowrap; transition: background 0.2s, color 0.2s, border-color 0.2s; }
.pill:hover { color: #fff; background: rgba(255, 255, 255, 0.08); }
.pill.active { background: rgba(255, 255, 255, 0.13); border-color: rgba(255, 255, 255, 0.16); color: #fff; }
.pill b { font-weight: 700; color: var(--ink-dim); }
.pill.active b { color: #fff; }
.pill.action { border-color: var(--line); background: rgba(255, 255, 255, 0.06); color: var(--ink); }
.pill.action:hover { background: rgba(255, 255, 255, 0.13); }
.actions { display: inline-flex; align-items: center; gap: 4px; }
.dot { width: 6px; height: 6px; border-radius: 50%; display: inline-block; flex: none; }
.idea-dot, .dot.amber { background: var(--idea); box-shadow: 0 0 8px rgba(245, 158, 11, 0.7); }
.source-dot, .dot.cyan { background: var(--source); box-shadow: 0 0 8px rgba(56, 189, 248, 0.7); }
.search { display: inline-flex; align-items: center; gap: 6px; background: rgba(0, 0, 0, 0.32); border: 1px solid rgba(255, 255, 255, 0.1); border-radius: 999px; padding: 4px 10px; min-width: 210px; flex: 0 0 210px; }
.search:focus-within { border-color: rgba(56, 189, 248, 0.5); }
.search svg { width: 12px; height: 12px; opacity: 0.6; flex: none; }
.search input { border: none; outline: none; background: transparent; font-size: 11.5px; width: 100%; min-width: 0; color: var(--ink); }
.search input::placeholder { color: var(--ink-faint); }
.legend { position: fixed; left: 16px; bottom: 16px; z-index: 30; display: flex; align-items: center; gap: 14px; padding: 8px 13px; border-radius: 999px; font-size: 10.5px; color: var(--ink-dim); pointer-events: none; }
.legend span { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
.legend .diamond { width: 7px; height: 7px; background: var(--idea); transform: rotate(45deg); display: inline-block; box-shadow: 0 0 8px rgba(245, 158, 11, 0.7); }
.legend .sep { width: 1px; height: 11px; background: var(--line); }
#stat-line { color: var(--ink-faint); }
.grab-hint { position: fixed; left: 50%; bottom: 16px; transform: translateX(-50%); z-index: 30; display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 8px 18px 9px; border-radius: 999px; font-size: 9px; letter-spacing: 0.12em; font-weight: 700; color: var(--ink-dim); pointer-events: none; border-color: rgba(245, 158, 11, 0.32); }
.grab-bar { width: 38px; height: 4px; border-radius: 3px; background: var(--idea); box-shadow: 0 0 12px rgba(245, 158, 11, 0.6); }
.tooltip { position: fixed; z-index: 50; display: flex; align-items: center; gap: 8px; padding: 6px 11px; border-radius: 999px; font-size: 11px; pointer-events: none; white-space: nowrap; max-width: 80vw; overflow: hidden; border-color: var(--line-strong); }
.tooltip[hidden] { display: none; }
.tooltip .t-badge { font-size: 8.5px; letter-spacing: 0.08em; font-weight: 800; padding: 2px 6px; border-radius: 5px; background: rgba(255, 255, 255, 0.1); color: var(--ink-dim); }
.tooltip.idea .t-badge { color: var(--idea-bright); background: rgba(245, 158, 11, 0.16); }
.tooltip.source .t-badge { color: var(--source-bright); background: rgba(56, 189, 248, 0.16); }
.tooltip .t-title { font-weight: 650; overflow: hidden; text-overflow: ellipsis; max-width: 260px; }
.tooltip em { color: var(--ink-faint); font-style: normal; font-size: 10px; }
.panel { position: fixed; top: 78px; right: 16px; bottom: 16px; width: min(390px, calc(100vw - 32px)); z-index: 45; border-radius: 22px; transform: translateX(calc(100% + 28px)); opacity: 0; pointer-events: none; transition: transform 0.42s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.3s ease; display: flex; flex-direction: column; overflow: hidden; }
.panel.open { transform: translateX(0); opacity: 1; pointer-events: auto; }
.panel-close { position: absolute; top: 12px; right: 12px; width: 28px; height: 28px; border-radius: 50%; border: 1px solid var(--line); background: rgba(255, 255, 255, 0.07); color: var(--ink); font-size: 16px; line-height: 1; cursor: pointer; z-index: 2; display: grid; place-items: center; }
.panel-close:hover { background: rgba(255, 255, 255, 0.16); }
.panel-scroll { overflow-y: auto; padding: 20px 20px 22px; scrollbar-width: thin; scrollbar-color: rgba(255, 255, 255, 0.2) transparent; }
.p-kicker { display: flex; align-items: center; flex-wrap: wrap; gap: 7px; margin-bottom: 10px; padding-right: 30px; }
.badge { font-size: 9px; font-weight: 800; letter-spacing: 0.09em; padding: 3px 7px; border-radius: 6px; border: 1px solid transparent; }
.badge.idea { color: var(--idea-bright); background: rgba(245, 158, 11, 0.14); border-color: rgba(245, 158, 11, 0.3); }
.badge.source { color: var(--source-bright); background: rgba(56, 189, 248, 0.13); border-color: rgba(56, 189, 248, 0.28); }
.p-family { font-size: 10px; font-weight: 700; letter-spacing: 0.08em; color: var(--ink-dim); }
.p-vis { font-size: 9.5px; color: var(--ink-faint); border: 1px solid var(--line); padding: 2px 6px; border-radius: 999px; margin-left: auto; }
.panel h2 { font-size: 21px; line-height: 1.18; margin: 0 0 8px; letter-spacing: -0.01em; }
.p-desc { font-size: 12.5px; line-height: 1.55; color: var(--ink-dim); margin: 0 0 12px; }
.p-tags { display: flex; flex-wrap: wrap; gap: 5px; margin-bottom: 14px; }
.tag { font-size: 10px; padding: 3px 8px; border-radius: 999px; background: rgba(255, 255, 255, 0.06); border: 1px solid var(--line); color: var(--ink-dim); }
.p-section { margin-top: 14px; padding-top: 13px; border-top: 1px solid rgba(255, 255, 255, 0.09); }
.p-section h3 { margin: 0 0 7px; font-size: 9.5px; font-weight: 800; letter-spacing: 0.12em; color: var(--ink-faint); text-transform: uppercase; }
.p-excerpt { font-size: 12px; line-height: 1.6; color: #cbd5e1; margin: 0; }
.p-meta { display: grid; grid-template-columns: auto 1fr; gap: 5px 10px; font-size: 11px; margin: 0; }
.p-meta dt { color: var(--ink-faint); }
.p-meta dd { margin: 0; color: var(--ink-dim); word-break: break-word; }
.p-meta code, .p-meta a { font-family: var(--mono); font-size: 10.5px; color: var(--source-bright); text-decoration: none; word-break: break-all; }
.p-meta a:hover { text-decoration: underline; }
.related { display: flex; flex-direction: column; gap: 6px; }
.related button { text-align: left; display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-radius: 11px; border: 1px solid var(--line); background: rgba(255, 255, 255, 0.045); cursor: pointer; font-size: 11.5px; color: var(--ink); transition: background 0.2s, border-color 0.2s; }
.related button:hover { background: rgba(255, 255, 255, 0.1); border-color: var(--line-strong); }
.related .rel-badge { font-size: 8px; font-weight: 800; letter-spacing: 0.06em; padding: 2px 5px; border-radius: 4px; flex: none; }
.related .rel-badge.idea { color: var(--idea-bright); background: rgba(245, 158, 11, 0.14); }
.related .rel-badge.source { color: var(--source-bright); background: rgba(56, 189, 248, 0.13); }
.related .rel-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.list-view { position: fixed; inset: 76px 14px 14px; z-index: 25; overflow-y: auto; padding: 4px 2px 30px; }
.list-view[hidden] { display: none; }
.list-grid { display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(0, 0.9fr); gap: 16px; align-items: start; }
.list-head { display: flex; align-items: baseline; gap: 8px; padding: 8px 6px 10px; }
.list-head h2 { margin: 0; font-size: 11px; letter-spacing: 0.14em; font-weight: 800; color: var(--ink-dim); }
.list-head span { font-size: 10px; color: var(--ink-faint); }
.list-col { display: flex; flex-direction: column; gap: 8px; }
.card { text-align: left; width: 100%; display: block; padding: 12px 14px; border-radius: 15px; background: var(--glass-soft); border: 1px solid var(--line); backdrop-filter: blur(18px); cursor: pointer; transition: transform 0.18s ease, border-color 0.2s, background 0.2s; }
.card:hover { transform: translateY(-1px); border-color: var(--line-strong); background: rgba(16, 24, 44, 0.8); }
.card .card-top { display: flex; align-items: center; gap: 7px; margin-bottom: 5px; }
.card h3 { margin: 0 0 4px; font-size: 14px; line-height: 1.3; color: #f1f5f9; }
.card p { margin: 0; font-size: 11.5px; line-height: 1.5; color: var(--ink-dim); }
.card .card-tags { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 8px; }
.card .card-tags span { font-size: 9px; padding: 2px 6px; border-radius: 999px; background: rgba(255, 255, 255, 0.05); color: var(--ink-faint); border: 1px solid rgba(255, 255, 255, 0.07); }
.empty { position: fixed; left: 50%; top: 46%; transform: translate(-50%, -50%); z-index: 35; padding: 12px 18px; border-radius: 999px; font-size: 12px; color: var(--ink-dim); }
.empty[hidden] { display: none; }
body.list-mode .legend, body.list-mode .grab-hint, body.list-mode #scene { display: none; }
body.list-mode .list-view { display: block; }
@media (max-width: 900px) {
  .hud { top: 8px; padding: 0 8px; }
  .hud-main { width: 100%; border-radius: 20px; padding: 8px 10px; gap: 6px 8px; justify-content: flex-start; }
  .brand { flex: 1 1 100%; justify-content: center; }
  .brand-title { font-size: 9.5px; }
  .project-name { max-width: 140px; }
  .divider { display: none; }
  .filters { flex: 1 1 auto; justify-content: center; }
  .search { order: 5; flex: 1 1 100%; min-width: 0; }
  .search input { width: 100%; }
  .legend { left: 10px; bottom: 10px; gap: 9px; padding: 7px 10px; font-size: 9.5px; }
  .grab-hint { bottom: 54px; font-size: 8px; padding: 7px 13px 8px; max-width: calc(100vw - 24px); text-align: center; }
  .panel { top: auto; right: 8px; left: 8px; bottom: 8px; width: auto; max-height: 62vh; border-radius: 22px; transform: translateY(calc(100% + 20px)); }
  .panel.open { transform: translateY(0); }
  .list-view { inset: 148px 8px 8px; }
  .list-grid { grid-template-columns: 1fr; }
}
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation-duration: 0.001s !important; transition-duration: 0.001s !important; }
}
`;

const SCRIPT = `
(function () {
  'use strict';
  var GRAPH = window.__IDEA_GRAPH__;
  var ideas = (GRAPH.ideas || []).slice();
  var sources = (GRAPH.sources || []).slice();
  var links = GRAPH.links || [];
  var nodes = [];
  var byId = {};
  var ideaSources = {};
  var sourceIdeas = {};
  var TAU = Math.PI * 2;
  var CAM = 5.6;
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var FONT = getComputedStyle(document.body).fontFamily || 'sans-serif';

  function assign(node, family, index, count, kind) {
    node.family = family;
    node._index = index;
    if (kind === 'idea') {
      var a = count > 0 ? (index / count) * TAU + 0.38 : 0.38;
      var r = 0.9 + (index % 2) * 0.2;
      node._p = { x: Math.cos(a) * r, y: Math.sin(a * 1.8 + index * 0.9) * 0.55, z: Math.sin(a) * r };
    } else {
      var b = count > 0 ? (index / count) * TAU + 0.12 : 0.12;
      var rr = 1.48 + (index % 3) * 0.17;
      node._p = { x: Math.cos(b) * rr, y: Math.sin(b * 1.3 + index * 1.1) * 0.82, z: Math.sin(b) * rr };
    }
    nodes.push(node);
    byId[node.id] = node;
  }
  ideas.forEach(function (n, i) { assign(n, 'idea', i, ideas.length, 'idea'); });
  sources.forEach(function (n, i) { assign(n, 'source', i, sources.length, 'source'); });
  links.forEach(function (link) {
    if (!byId[link.from] || !byId[link.to]) return;
    (ideaSources[link.from] = ideaSources[link.from] || []).push(link.to);
    (sourceIdeas[link.to] = sourceIdeas[link.to] || []).push(link.from);
  });

  var canvas = document.getElementById('scene');
  var ctx = canvas.getContext('2d');
  var panel = document.getElementById('panel');
  var panelBody = document.getElementById('panel-body');
  var tooltip = document.getElementById('tooltip');
  var listView = document.getElementById('list-view');
  var listIdeasEl = document.getElementById('list-ideas');
  var listSourcesEl = document.getElementById('list-sources');
  var emptyEl = document.getElementById('empty');
  var searchInput = document.getElementById('search');
  var toggleListBtn = document.getElementById('toggle-list');
  var recenterBtn = document.getElementById('recenter');
  var statLine = document.getElementById('stat-line');
  var countIdeasEl = document.getElementById('count-ideas');
  var countSourcesEl = document.getElementById('count-sources');

  var state = {
    yaw: 0.36, pitch: -0.15, zoom: 1,
    targetYaw: 0.36, targetPitch: -0.15, targetZoom: 1,
    yawVel: 0, pitchVel: 0,
    dragging: false, moved: false, lastX: 0, lastY: 0, pointerX: 0, pointerY: 0,
    hoverId: null, selectedId: null, filter: 'all', query: '', listMode: false,
    offsetX: 0, W: 0, H: 0, dpr: 1, time: 0, lastFrame: 0
  };

  var stars = [];
  (function seedStars() {
    var seed = 1337;
    function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
    for (var i = 0; i < 120; i += 1) {
      stars.push({ x: rnd(), y: rnd(), r: 0.4 + rnd() * 1.1, p: rnd() * TAU, s: 0.4 + rnd() * 1.2 });
    }
  })();

  function resize() {
    state.W = window.innerWidth;
    state.H = window.innerHeight;
    state.dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(state.W * state.dpr);
    canvas.height = Math.round(state.H * state.dpr);
    canvas.style.width = state.W + 'px';
    canvas.style.height = state.H + 'px';
  }
  window.addEventListener('resize', resize);
  resize();

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function clip(s, n) {
    s = String(s == null ? '' : s);
    return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s;
  }

  function matchesQuery(node, q) {
    if (!q) return true;
    var hay = (node.title + ' ' + node.description + ' ' + node.badge + ' ' + (node.tags || []).join(' ')).toLowerCase();
    return hay.indexOf(q) !== -1;
  }
  function isVisibleNode(node) {
    if (state.filter === 'idea' && node.family !== 'idea') return false;
    if (state.filter === 'source' && node.family !== 'source') return false;
    return matchesQuery(node, state.query);
  }

  function refreshUI() {
    var q = state.query.trim().toLowerCase();
    state.query = q;
    var activeIdeas = 0;
    var activeSources = 0;
    var activeTotal = 0;
    nodes.forEach(function (node) {
      node._match = matchesQuery(node, q);
      node._active = (state.filter === 'all' || state.filter === node.family) && node._match;
      if (node._active) {
        activeTotal += 1;
        if (node.family === 'idea') activeIdeas += 1; else activeSources += 1;
      }
    });
    countIdeasEl.textContent = String(ideas.length);
    countSourcesEl.textContent = String(sources.length);
    statLine.textContent = activeTotal + ' visibles de ' + nodes.length;
    emptyEl.hidden = !(activeTotal === 0 && !state.listMode);
    if (state.listMode) renderList(activeTotal);
    if (state.selectedId) {
      var sel = byId[state.selectedId];
      if (sel && !sel._active) closePanel();
    }
    document.querySelectorAll('[data-filter]').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-filter') === state.filter);
    });
  }

  function renderList(activeTotal) {
    listIdeasEl.innerHTML = '';
    listSourcesEl.innerHTML = '';
    if (activeTotal === 0) return;
    nodes.filter(function (n) { return n._active; }).forEach(function (node) {
      var card = document.createElement('button');
      card.type = 'button';
      card.className = 'card';
      var tags = (node.tags || []).slice(0, 5).map(function (t) { return '<span>' + esc(t) + '</span>'; }).join('');
      card.innerHTML = '<div class="card-top"><span class="badge ' + node.family + '">' + esc(node.badge) + '</span></div>' +
        '<h3>' + esc(node.title) + '</h3><p>' + esc(node.description) + '</p>' +
        (tags ? '<div class="card-tags">' + tags + '</div>' : '');
      card.addEventListener('click', function () { selectNode(node.id, true); });
      (node.family === 'idea' ? listIdeasEl : listSourcesEl).appendChild(card);
    });
  }

  function setListMode(on) {
    state.listMode = on;
    document.body.classList.toggle('list-mode', on);
    listView.hidden = !on;
    toggleListBtn.textContent = on ? 'Constelación' : 'Lista';
    if (on) {
      closePanel();
      refreshUI();
    } else {
      refreshUI();
    }
  }

  function openPanel(node) {
    state.selectedId = node.id;
    var relatedIds = node.family === 'idea' ? (ideaSources[node.id] || []) : (sourceIdeas[node.id] || []);
    var relatedTitle = node.family === 'idea' ? 'Fuentes relacionadas' : 'Ideas que la usan';
    var tagsHtml = (node.tags || []).map(function (t) { return '<span class="tag">' + esc(t) + '</span>'; }).join('');
    var metaItems = [];
    if (node.path) metaItems.push({ k: 'Ruta', v: '<code>' + esc(node.path) + '</code>' });
    if (node.url) metaItems.push({ k: 'URL', v: '<a href="' + esc(node.url) + '" target="_blank" rel="noopener">' + esc(node.url) + '</a>' });
    var meta = node.meta || {};
    Object.keys(meta).forEach(function (key) {
      if (key === 'url') return;
      if (key === 'kind' && meta[key] === 'concepto') return;
      metaItems.push({ k: key, v: esc(meta[key]) });
    });
    var metaHtml = metaItems.map(function (item) { return '<dt>' + esc(item.k) + '</dt><dd>' + item.v + '</dd>'; }).join('');
    var relatedHtml = relatedIds.length ? '<div class="p-section"><h3>' + relatedTitle + '</h3><div class="related">' +
      relatedIds.map(function (id) {
        var rel = byId[id];
        if (!rel) return '';
        return '<button type="button" data-rel="' + esc(rel.id) + '"><span class="rel-badge ' + rel.family + '">' + esc(rel.badge) + '</span><span class="rel-title">' + esc(rel.title) + '</span></button>';
      }).join('') + '</div></div>' : '';
    panelBody.innerHTML =
      '<div class="p-kicker"><span class="badge ' + node.family + '">' + esc(node.badge) + '</span>' +
      '<span class="p-family">' + (node.family === 'idea' ? 'IDEA' : 'FUENTE') + '</span>' +
      '<span class="p-vis">' + esc(node.visibility || 'private') + '</span></div>' +
      '<h2>' + esc(node.title) + '</h2>' +
      '<p class="p-desc">' + esc(node.description) + '</p>' +
      (tagsHtml ? '<div class="p-tags">' + tagsHtml + '</div>' : '') +
      (node.excerpt ? '<div class="p-section"><h3>Extracto</h3><p class="p-excerpt">' + esc(node.excerpt) + '</p></div>' : '') +
      (metaHtml ? '<div class="p-section"><h3>Detalles</h3><dl class="p-meta">' + metaHtml + '</dl></div>' : '') +
      relatedHtml;
    panelBody.querySelectorAll('[data-rel]').forEach(function (btn) {
      btn.addEventListener('click', function () { selectNode(btn.getAttribute('data-rel'), false); });
    });
    panel.classList.add('open');
    panel.setAttribute('aria-hidden', 'false');
  }

  function closePanel() {
    state.selectedId = null;
    panel.classList.remove('open');
    panel.setAttribute('aria-hidden', 'true');
  }

  function selectNode(id, fromList) {
    var node = byId[id];
    if (!node) return;
    if (state.listMode && fromList !== true) setListMode(false);
    openPanel(node);
  }

  canvas.addEventListener('pointerdown', function (e) {
    state.dragging = true;
    state.moved = false;
    state.lastX = e.clientX;
    state.lastY = e.clientY;
    state.yawVel = 0;
    state.pitchVel = 0;
    canvas.classList.add('dragging');
    try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
  });
  canvas.addEventListener('pointermove', function (e) {
    state.pointerX = e.clientX;
    state.pointerY = e.clientY;
    if (state.dragging) {
      var dx = e.clientX - state.lastX;
      var dy = e.clientY - state.lastY;
      if (Math.abs(dx) + Math.abs(dy) > 3) state.moved = true;
      state.lastX = e.clientX;
      state.lastY = e.clientY;
      state.targetYaw += dx * 0.0062;
      state.targetPitch = Math.max(-0.95, Math.min(0.95, state.targetPitch + dy * 0.0042));
      state.yawVel = dx * 0.0009;
      state.pitchVel = dy * 0.0005;
    } else {
      var hit = hitTest(e.clientX, e.clientY);
      state.hoverId = hit ? hit.id : null;
      canvas.classList.toggle('pointing', !!hit);
      updateTooltip(hit);
    }
  });
  function endDrag(e) {
    if (!state.dragging) return;
    state.dragging = false;
    canvas.classList.remove('dragging');
    if (e && e.pointerId != null) { try { canvas.releasePointerCapture(e.pointerId); } catch (err) {} }
  }
  canvas.addEventListener('pointerup', function (e) {
    var wasMoved = state.moved;
    endDrag(e);
    if (!wasMoved) {
      var hit = hitTest(e.clientX, e.clientY);
      if (hit) selectNode(hit.id, false); else closePanel();
    }
  });
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('pointerleave', function () {
    if (!state.dragging) {
      state.hoverId = null;
      canvas.classList.remove('pointing');
      updateTooltip(null);
    }
  });
  canvas.addEventListener('wheel', function (e) {
    e.preventDefault();
    state.targetZoom = Math.max(0.68, Math.min(1.9, state.targetZoom * Math.exp(-e.deltaY * 0.0011)));
  }, { passive: false });
  canvas.addEventListener('dblclick', function () { recenter(); });

  function updateTooltip(node) {
    if (!node) { tooltip.hidden = true; return; }
    tooltip.hidden = false;
    tooltip.className = 'tooltip glass ' + node.family;
    tooltip.style.left = Math.min(state.W - 230, Math.max(10, state.pointerX + 14)) + 'px';
    tooltip.style.top = Math.max(76, state.pointerY - 38) + 'px';
    tooltip.innerHTML = '<span class="t-badge">' + esc(node.badge) + '</span><span class="t-title">' + esc(clip(node.title, 34)) + '</span><em>Abrir →</em>';
  }

  document.getElementById('panel-close').addEventListener('click', closePanel);
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { closePanel(); updateTooltip(null); }
  });
  searchInput.addEventListener('input', function () { state.query = searchInput.value || ''; refreshUI(); });
  document.querySelectorAll('[data-filter]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      state.filter = btn.getAttribute('data-filter');
      refreshUI();
    });
  });
  toggleListBtn.addEventListener('click', function () { setListMode(!state.listMode); });
  function recenter() {
    state.targetYaw = 0.36; state.targetPitch = -0.15; state.targetZoom = 1;
    state.yawVel = 0; state.pitchVel = 0;
  }
  recenterBtn.addEventListener('click', recenter);

  var lastProjected = [];
  var placedLabels = [];
  var crystalLabelRect = null;
  function overlapsLabel(rect) {
    for (var i = 0; i < placedLabels.length; i += 1) {
      var other = placedLabels[i];
      if (rect.x < other.x + other.w + 4 && rect.x + rect.w + 4 > other.x &&
          rect.y < other.y + other.h + 3 && rect.y + rect.h + 3 > other.y) return true;
    }
    return false;
  }
  function project(p) {
    var cyw = Math.cos(state.yaw), syw = Math.sin(state.yaw);
    var x1 = p.x * cyw + p.z * syw;
    var z1 = -p.x * syw + p.z * cyw;
    var cp = Math.cos(state.pitch), sp = Math.sin(state.pitch);
    var y2 = p.y * cp - z1 * sp;
    var z2 = p.y * sp + z1 * cp;
    var persp = CAM / (CAM - z2);
    var minSide = Math.min(state.W, state.H);
    var focal = minSide * 0.205 * state.zoom;
    var cx = state.W / 2 + state.offsetX;
    var cy = state.H * 0.5 + 4;
    return { x: cx + x1 * focal * persp, y: cy + y2 * focal * persp, z: z2, k: focal * persp };
  }

  function hitTest(x, y) {
    var best = null;
    for (var i = lastProjected.length - 1; i >= 0; i -= 1) {
      var item = lastProjected[i];
      if (!item.node._active) continue;
      var dx = x - item.x;
      var dy = y - item.y;
      var r = Math.max(15, item.radius + 8);
      if (dx * dx + dy * dy <= r * r) { best = item.node; break; }
    }
    return best;
  }

  function drawStarfield(t) {
    for (var i = 0; i < stars.length; i += 1) {
      var s = stars[i];
      var tw = reduceMotion ? 1 : (0.55 + 0.45 * Math.sin(t * 0.0006 * s.s + s.p));
      ctx.globalAlpha = 0.18 + tw * 0.32;
      ctx.fillStyle = i % 5 === 0 ? '#fde68a' : (i % 3 === 0 ? '#bae6fd' : '#e2e8f0');
      ctx.beginPath();
      ctx.arc(s.x * state.W, s.y * state.H, s.r * 0.8, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawCrystal(pp, activeTotal, t) {
    var pulse = reduceMotion ? 1 : 1 + Math.sin(t * 0.0022) * 0.05;
    var minSide = Math.min(state.W, state.H);
    var glowR = Math.max(54, minSide * 0.11) * pulse;
    var g = ctx.createRadialGradient(pp.x, pp.y, 0, pp.x, pp.y, glowR);
    g.addColorStop(0, 'rgba(251, 191, 36, 0.42)');
    g.addColorStop(0.45, 'rgba(245, 158, 11, 0.12)');
    g.addColorStop(1, 'rgba(245, 158, 11, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(pp.x, pp.y, glowR, 0, TAU);
    ctx.fill();

    // Orbital halo ring
    var haloRot = reduceMotion ? -0.35 : -0.35 + t * 0.00018;
    var hs = Math.max(26, minSide * 0.05);
    ctx.save();
    ctx.translate(pp.x, pp.y);
    ctx.rotate(haloRot);
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.6)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(0, 0, hs, hs * 0.33, 0, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.24)';
    ctx.beginPath();
    ctx.ellipse(0, 0, hs * 1.17, hs * 0.42, 0, 0, TAU);
    ctx.stroke();
    ctx.restore();

    // Octahedron crystal
    var s = Math.max(12, minSide * 0.025) * pulse;
    ctx.save();
    ctx.translate(pp.x, pp.y);
    ctx.shadowColor = 'rgba(245, 158, 11, 0.9)';
    ctx.shadowBlur = 24;
    var top = [0, -s * 1.25], right = [s * 0.86, 0], bottom = [0, s * 1.25], left = [-s * 0.86, 0];
    function facet(pts, color) {
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (var j = 1; j < pts.length; j += 1) ctx.lineTo(pts[j][0], pts[j][1]);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
    }
    facet([top, right, [0, 0]], '#fde68a');
    facet([top, [0, 0], left], '#fbbf24');
    facet([left, [0, 0], bottom], '#d97706');
    facet([[0, 0], right, bottom], '#f59e0b');
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(255, 251, 235, 0.7)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(top[0], top[1]); ctx.lineTo(right[0], right[1]); ctx.lineTo(bottom[0], bottom[1]); ctx.lineTo(left[0], left[1]); ctx.closePath();
    ctx.stroke();
    ctx.restore();

    // Floating title pill
    var label = 'IDEA Y FUENTES (' + activeTotal + ')';
    ctx.font = '700 11px ' + FONT;
    var tw = ctx.measureText(label).width + 20;
    var ly = pp.y - Math.max(46, s * 2.3);
    roundRect(pp.x - tw / 2, ly - 12, tw, 22, 11);
    crystalLabelRect = { x: pp.x - tw / 2, y: ly - 12, w: tw, h: 22 };
    ctx.fillStyle = 'rgba(10, 16, 30, 0.78)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.45)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#fde68a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, pp.x, ly + 0.5);
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function draw() {
    var t = state.time;
    ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
    ctx.clearRect(0, 0, state.W, state.H);
    drawStarfield(t);
    if (state.listMode) { lastProjected = []; return; }

    var activeTotal = 0;
    nodes.forEach(function (n) { if (n._active) activeTotal += 1; });
    var offsetTarget = (state.selectedId && state.W > 900) ? -180 : 0;
    state.offsetX += (offsetTarget - state.offsetX) * 0.075;

    var projected = nodes.map(function (node) {
      var p = project(node._p);
      return { node: node, x: p.x, y: p.y, z: p.z, k: p.k };
    }).sort(function (a, b) { return a.z - b.z; });

    var center = { x: state.W / 2 + state.offsetX, y: state.H * 0.5 + 6 };

    // Constellation links: center to each visible node.
    projected.forEach(function (item) {
      var node = item.node;
      if (!node._active) return;
      var isIdea = node.family === 'idea';
      var isSel = state.selectedId === node.id;
      var isHover = state.hoverId === node.id;
      var depthAlpha = 0.22 + Math.max(0, Math.min(1, (item.z + 1.4) / 2.8)) * 0.34;
      ctx.strokeStyle = isIdea
        ? 'rgba(245, 158, 11, ' + (isSel ? 0.85 : isHover ? 0.62 : depthAlpha) + ')'
        : 'rgba(56, 189, 248, ' + (isSel ? 0.85 : isHover ? 0.62 : depthAlpha) + ')';
      ctx.lineWidth = isSel || isHover ? 1.7 : 1;
      ctx.beginPath();
      ctx.moveTo(center.x, center.y);
      ctx.lineTo(item.x, item.y);
      ctx.stroke();
    });

    // Idea -> source links.
    links.forEach(function (link) {
      var a = byId[link.from];
      var b = byId[link.to];
      if (!a || !b || !a._active || !b._active) return;
      var pa = project(a._p);
      var pb = project(b._p);
      var hot = state.selectedId === a.id || state.selectedId === b.id || state.hoverId === a.id || state.hoverId === b.id;
      ctx.strokeStyle = hot ? 'rgba(253, 230, 138, 0.62)' : 'rgba(148, 197, 255, 0.2)';
      ctx.lineWidth = hot ? 1.4 : 1;
      ctx.setLineDash(hot ? [] : [3, 5]);
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.stroke();
      ctx.setLineDash([]);
    });

    placedLabels = [];
    var projectedForHit = [];
    var labelCandidates = [];
    var minSide = Math.min(state.W, state.H);
    var kBase = minSide * 0.205;
    projected.forEach(function (item) {
      var node = item.node;
      var alpha = node._active ? 1 : 0.1;
      var isSel = state.selectedId === node.id;
      var isHover = state.hoverId === node.id;
      var base = node.family === 'idea' ? 6.2 : 5.4;
      var radius = Math.max(4.4, base * (0.82 + (item.k / kBase) * 0.28)) + (isSel ? 2.4 : isHover ? 1.4 : 0);
      if (state.zoom > 1.25) radius *= 1.05;
      var color = node.family === 'idea' ? '#f59e0b' : '#38bdf8';
      var bright = node.family === 'idea' ? '#fde68a' : '#bae6fd';

      ctx.globalAlpha = alpha;

      if (isSel) {
        var ringPulse = reduceMotion ? 1 : 1 + Math.sin(t * 0.005) * 0.08;
        ctx.strokeStyle = node.family === 'idea' ? 'rgba(253, 230, 138, 0.85)' : 'rgba(186, 230, 253, 0.85)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(item.x, item.y, (radius + 6.5) * ringPulse, 0, TAU);
        ctx.stroke();
      }

      if (node.family === 'idea') {
        ctx.save();
        ctx.translate(item.x, item.y);
        ctx.rotate(Math.PI / 4);
        ctx.shadowColor = 'rgba(245, 158, 11, 0.95)';
        ctx.shadowBlur = node._active ? 16 : 0;
        var grad = ctx.createLinearGradient(-radius, -radius, radius, radius);
        grad.addColorStop(0, bright);
        grad.addColorStop(1, color);
        ctx.fillStyle = grad;
        ctx.fillRect(-radius * 0.78, -radius * 0.78, radius * 1.56, radius * 1.56);
        ctx.shadowBlur = 0;
        ctx.strokeStyle = 'rgba(255, 251, 235, 0.65)';
        ctx.lineWidth = 0.8;
        ctx.strokeRect(-radius * 0.78, -radius * 0.78, radius * 1.56, radius * 1.56);
        ctx.restore();
      } else {
        var g2 = ctx.createRadialGradient(item.x - radius * 0.35, item.y - radius * 0.35, radius * 0.1, item.x, item.y, radius);
        g2.addColorStop(0, bright);
        g2.addColorStop(1, color);
        ctx.shadowColor = 'rgba(56, 189, 248, 0.95)';
        ctx.shadowBlur = node._active ? 16 : 0;
        ctx.fillStyle = g2;
        ctx.beginPath();
        ctx.arc(item.x, item.y, radius, 0, TAU);
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = 'rgba(224, 242, 254, 0.55)';
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }

      // Queue the label; labels are laid out after all nodes so near/selected ones win.
      if (node._active || isSel || isHover) {
        labelCandidates.push({ node: node, x: item.x, y: item.y, radius: radius, z: item.z, isSel: isSel, isHover: isHover });
      }

      ctx.globalAlpha = 1;
      if (node._active) {
        projectedForHit.push({ node: node, x: item.x, y: item.y, radius: radius });
        node._sx = item.x; node._sy = item.y; node._sr = radius;
      } else {
        node._sx = -9999; node._sy = -9999; node._sr = 0;
      }
    });

    drawCrystal(project({ x: 0, y: 0, z: 0 }), activeTotal, t);
    placedLabels = crystalLabelRect ? [crystalLabelRect] : [];

    labelCandidates.sort(function (a, b) {
      var pa = (a.isSel || a.isHover) ? 1 : 0;
      var pb = (b.isSel || b.isHover) ? 1 : 0;
      return pb - pa || b.z - a.z;
    });
    labelCandidates.forEach(function (cand) {
      var labelText = clip(cand.node.title, 22);
      ctx.font = '600 11px ' + FONT;
      var pillW = ctx.measureText(labelText).width + 14;
      var pillH = 18;
      var lx = cand.x - pillW / 2;
      var ly = cand.y - cand.radius - pillH - 7;
      if (ly < 92) ly = cand.y + cand.radius + 7;
      lx = Math.max(8, Math.min(state.W - pillW - 8, lx));
      var rect = { x: lx, y: ly, w: pillW, h: pillH };
      var important = cand.isSel || cand.isHover || cand.node._active === false;
      if (!important && overlapsLabel(rect)) return;
      placedLabels.push(rect);
      roundRect(lx, ly, pillW, pillH, 9);
      ctx.fillStyle = cand.isSel || cand.isHover ? 'rgba(15, 23, 42, 0.94)' : 'rgba(8, 13, 26, 0.76)';
      ctx.fill();
      ctx.strokeStyle = cand.node.family === 'idea'
        ? (cand.isSel || cand.isHover ? 'rgba(245, 158, 11, 0.9)' : 'rgba(245, 158, 11, 0.28)')
        : (cand.isSel || cand.isHover ? 'rgba(56, 189, 248, 0.9)' : 'rgba(56, 189, 248, 0.26)');
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = cand.isSel || cand.isHover ? '#ffffff' : 'rgba(226, 232, 240, 0.92)';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(labelText, lx + 7, ly + pillH / 2 + 0.5);
    });

    // Draw order already runs far -> near, so reversing gives the nearest node first.
    lastProjected = projectedForHit.slice().reverse();
  }

  function tick(ts) {
    if (!state.lastFrame) state.lastFrame = ts;
    var dt = Math.min(50, ts - state.lastFrame);
    state.lastFrame = ts;
    state.time = ts;
    if (!state.dragging) {
      if (!reduceMotion && !state.hoverId && !state.selectedId && !state.listMode) {
        state.targetYaw += 0.00016 * dt;
      }
      // Inertia after drag.
      state.yawVel *= Math.pow(0.9, dt / 16.7);
      state.pitchVel *= Math.pow(0.9, dt / 16.7);
      state.targetYaw += state.yawVel * dt;
      state.targetPitch = Math.max(-0.95, Math.min(0.95, state.targetPitch + state.pitchVel * dt));
    }
    var ease = 1 - Math.pow(0.001, dt / 16.7);
    state.yaw += (state.targetYaw - state.yaw) * ease;
    state.pitch += (state.targetPitch - state.pitch) * ease;
    state.zoom += (state.targetZoom - state.zoom) * ease;
    draw();
    window.requestAnimationFrame(tick);
  }

  refreshUI();
  window.requestAnimationFrame(tick);
})();
`;

export function renderGraphHtml(data: GraphData): string {
  const title = `IDEA Y FUENTES · ${data.project}`;
  const payload = serializeForScript(data);
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<meta name="color-scheme" content="dark">
<title>${escapeHtml(title)}</title>
<style>${STYLES}</style>
</head>
<body>
<canvas id="scene" aria-label="Mapa interactivo de ideas y fuentes"></canvas>
<header class="hud">
  <div class="hud-main glass">
    <div class="brand">
      <span class="orb" aria-hidden="true"><i></i></span>
      <span class="brand-title">IDEA Y FUENTES</span>
      <span class="sep" aria-hidden="true">/</span>
      <span class="project-name" title="${escapeHtml(data.project)}">${escapeHtml(data.project)}</span>
    </div>
    <span class="divider" aria-hidden="true"></span>
    <div class="filters" role="group" aria-label="Filtrar nodos">
      <button type="button" class="pill active" data-filter="all">Todo</button>
      <button type="button" class="pill" data-filter="idea"><i class="dot idea-dot" aria-hidden="true"></i>Ideas <b id="count-ideas">${data.stats.ideas}</b></button>
      <button type="button" class="pill" data-filter="source"><i class="dot source-dot" aria-hidden="true"></i>Fuentes <b id="count-sources">${data.stats.sources}</b></button>
    </div>
    <span class="divider" aria-hidden="true"></span>
    <label class="search">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.5-3.5"></path></svg>
      <input id="search" type="search" placeholder="Buscar idea o fuente…" autocomplete="off" aria-label="Buscar idea o fuente">
    </label>
    <div class="actions">
      <button type="button" id="toggle-list" class="pill action">Lista</button>
      <button type="button" id="recenter" class="pill action" title="Recentrar vista">Centrar</button>
    </div>
  </div>
</header>
<div class="legend glass" aria-hidden="true">
  <span><i class="diamond"></i> Ideas</span>
  <span><i class="dot cyan"></i> Fuentes</span>
  <span class="sep"></span>
  <span id="stat-line">${data.stats.ideas + data.stats.sources} visibles de ${data.stats.ideas + data.stats.sources}</span>
</div>
<div id="tooltip" class="tooltip glass" hidden></div>
<div class="grab-hint glass" aria-hidden="true"><span class="grab-bar"></span><span>ARRASTRÁ PARA ORBITAR · CLIC EN UN NODO · RUEDA PARA ZOOM</span></div>
<aside id="panel" class="panel glass" aria-live="polite" aria-hidden="true">
  <button type="button" id="panel-close" class="panel-close" aria-label="Cerrar panel">×</button>
  <div class="panel-scroll" id="panel-body"></div>
</aside>
<section id="list-view" class="list-view" hidden aria-label="Vista de lista">
  <div class="list-grid">
    <div class="list-col">
      <div class="list-head"><h2>IDEAS</h2><span>conceptos y decisiones</span></div>
      <div id="list-ideas" class="list-col"></div>
    </div>
    <div class="list-col">
      <div class="list-head"><h2>FUENTES</h2><span>referencias y herramientas</span></div>
      <div id="list-sources" class="list-col"></div>
    </div>
  </div>
</section>
<div id="empty" class="empty glass" hidden>Sin resultados. Probá con otra búsqueda.</div>
<script>window.__IDEA_GRAPH__ = ${payload};</script>
<script>${SCRIPT}</script>
</body>
</html>
`;
}
