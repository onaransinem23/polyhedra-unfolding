// UI wiring and application state.
import { CATALOGUE, findEntry } from './polyhedra.js';
import { buildSolidMesh, defaultSpikeHeight } from './pipeline.js';
import { METHODS, generateCuts, validateCutTree } from './trees.js';
import { buildUnfolding, net2D } from './unfold.js';
import { findOverlaps } from './overlap.js';
import { dot } from './geom.js';
import { View3D } from './view3d.js';
import { View2D } from './view2d.js';
import { netToSVG, netToCanvas } from './netdraw.js';
import { PrintView } from './printview.js';

const $ = (id) => document.getElementById(id);

// ------------------------------------------------------------------ state
const DEFAULTS = {
  solid: 'smallStellatedDodecahedron', params: {}, spike: null, method: 'steepest', seed: 1,
  rootFace: -1, rootVertex: -1, dirMode: 'random', c: [0, 0, 1], baseFace: -1,
  colorBy: 'type', showOverlaps: true, showLabels: false, colors: true, tabs: false, edgeNumbers: false, treeOverlay: 'auto', order: 'random', showArrow: false, outerSide: false, searchN: 200,
};
const state = structuredClone(DEFAULTS);
let mesh = null, cuts = null, unf = null, polys = null, overlaps = null;
let t = 0;

// ------------------------------------------------------------------ colours
const TYPE_COLORS = { 3: [0.96, 0.64, 0.38], 4: [0.56, 0.79, 0.90], 5: [0.56, 0.75, 0.43], 6: [0.98, 0.78, 0.31], 8: [0.80, 0.71, 0.86], 10: [0.64, 0.77, 0.74] };
function hsl(h, s, l) {
  const f = (n) => { const k = (n + h * 12) % 12; const a = s * Math.min(l, 1 - l); return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return [f(0), f(8), f(4)];
}
function faceColors() {
  const F = mesh.faces.length;
  switch (state.colorBy) {
    case 'depth': return Array.from({ length: F }, (_, f) => hsl(0.62 - 0.55 * (unf.depth[f] / Math.max(1, unf.maxDepth)), 0.6, 0.62));
    case 'index': return Array.from({ length: F }, (_, f) => hsl((f * 0.618034) % 1, 0.55, 0.68));
    case 'plain': return Array.from({ length: F }, () => [0.85, 0.86, 0.88]);
    default: {
      const spiked = mesh.faceGroup.some((g, i) => g !== i);
      return Array.from({ length: F }, (_, f) => {
        const base = TYPE_COLORS[mesh.groupSides[mesh.faceGroup[f]]] || [0.78, 0.78, 0.78];
        if (!spiked) return base;
        const k = (f % 2) ? 0.88 : 1; // alternate shade within each spike
        return base.map((x) => x * k);
      });
    }
  }
}

// ------------------------------------------------------------------ views
const view3d = new View3D($('view3d'));
const view2d = new View2D($('view2d'), (fi) => {
  view3d.setHover(fi);
  $('hover').textContent = fi >= 0 ? `face ${fi} · depth ${unf.depth[fi]}${fi === unf.rootFace ? ' (base)' : ''}` : '';
});

// ------------------------------------------------------------------ pipeline
function showError(err) {
  const box = $('error');
  if (!err) { box.hidden = true; return; }
  box.textContent = String(err.message || err);
  box.hidden = false;
  console.error(err);
}

function rebuildMesh() {
  try {
    mesh = buildSolidMesh(state.solid, state.params, state.spike);
    rebuildTree(true);
  } catch (err) { showError(err); }
}

function computeUnfolding(opts) {
  const c = generateCuts(mesh, opts);
  const err = validateCutTree(mesh, c.isCut);
  if (err) throw new Error(`Invalid cut tree: ${err}`);
  let base = state.baseFace;
  if (!(base >= 0 && base < mesh.faces.length)) {
    if (c.rootFaceUsed != null) base = c.rootFaceUsed;
    else if (c.direction) { // the lowest face w.r.t. c, as in Schlickenrieder's pictures
      base = 0;
      mesh.normals.forEach((n, i) => { if (dot(n, c.direction) < dot(mesh.normals[base], c.direction)) base = i; });
    } else base = mesh.edges[mesh.vertexEdges[c.rootVertexUsed][0]].f[0];
  }
  const u = buildUnfolding(mesh, c.isCut, base);
  if (u.error) throw new Error(u.error);
  let p = net2D(mesh, u);
  if (state.outerSide) p = p.map((poly) => poly.map(([x, y]) => [-x, y]));
  return { cuts: c, unf: u, polys: p, overlaps: findOverlaps(p) };
}

function treeOpts(seed = state.seed) {
  return {
    method: state.method, seed, order: state.order, rootFace: state.rootFace, rootVertex: state.rootVertex,
    direction: state.method === 'steepest' && state.dirMode === 'manual' ? state.c : null,
  };
}

function rebuildTree(refit = false, refit2d = true) {
  try {
    ({ cuts, unf, polys, overlaps } = computeUnfolding(treeOpts()));
    showError(null);
  } catch (err) { showError(err); return; }
  if (cuts.direction && state.dirMode === 'random') { state.c = cuts.direction; syncDirInputs(); }
  const colors = faceColors();
  view3d.setModel({ mesh, unf, isCut: cuts.isCut, faceColors: colors, highlight: state.showOverlaps ? overlaps.faces : null });
  view3d.setTree(treeInfo());
  view3d.setTime(t);
  view3d.setArrow(state.showArrow && cuts.direction ? cuts.direction : null);
  if (refit) view3d.fit();
  view2d.setNet(makeNet(), refit || refit2d);
  updateStats();
  writeHash();
}

function updateStats() {
  const V = mesh.vertices.length, E = mesh.edges.length, F = mesh.faces.length;
  const name = findEntry(state.solid).name;
  const ov = overlaps.pairs.length
    ? `<span class="bad">${overlaps.pairs.length} overlapping face pair${overlaps.pairs.length > 1 ? 's' : ''} (${overlaps.faces.size} faces)</span>`
    : '<span class="good">No overlaps</span>';
  const c = cuts.direction ? `<br>c = (${cuts.direction.map((x) => x.toFixed(3)).join(', ')})` : '';
  const roots = cuts.rootFaceUsed != null ? `root face ${cuts.rootFaceUsed}` : cuts.rootVertexUsed != null ? `root vertex ${cuts.rootVertexUsed}` : '';
  $('stats').innerHTML = `<h2>Current net</h2><b>${name}</b>${state.spike ? ` (spike ${(+state.spike).toFixed(3)})` : ''}<br>
    V = ${V}, E = ${E}, F = ${F}<br>
    ${V - 1} cut edges, ${F - 1} hinges · keep-tree depth ${unf.maxDepth}<br>
    base face ${unf.rootFace}${roots ? ' · ' + roots : ''}${c}<br>${ov}`;
}

/** Which tree overlay to draw (null = none). */
function treeMode() {
  if (state.treeOverlay === 'none') return null;
  if (state.treeOverlay !== 'auto') return state.treeOverlay;
  return METHODS.find((m) => m.id === state.method).graph === 'dual' ? 'keep' : 'cut';
}
function treeInfo() {
  const mode = treeMode();
  if (!mode) return null;
  return { mode, parent: unf.parent, parentEdge: unf.parentEdge, rootFace: unf.rootFace, rootVertex: cuts.rootVertexUsed ?? -1, faceVerts: mesh.faces };
}

/** Net object for drawing. outerSide/options override the current display settings. */
function makeNet(outerSide = state.outerSide, options = null) {
  let p = polys;
  if (outerSide !== state.outerSide) p = polys.map((poly) => poly.map(([x, y]) => [-x, y]));
  return {
    polys: p, faceEdges: mesh.faceEdges, isCut: cuts.isCut, edgeFold: mesh.edges.map((e) => e.fold),
    faceColors: faceColors(), overlaps: outerSide === state.outerSide ? overlaps : null, outerSide,
    tree: options ? null : treeInfo(),
    options: options || { labels: state.showLabels, showOverlaps: state.showOverlaps, colors: state.colors, tabs: state.tabs, edgeNumbers: state.edgeNumbers },
  };
}

// ------------------------------------------------------------------ search
let searching = false;
function search() {
  if (searching) { searching = false; return; }
  const N = Math.max(1, state.searchN | 0);
  if (state.method === 'steepest' && state.dirMode === 'manual') { state.dirMode = 'random'; $('dirMode').value = 'random'; updateMethodUI(); }
  searching = true;
  $('search').textContent = 'Stop';
  const start = state.seed + 1;
  let k = 0, best = null;
  const step = () => {
    const t0 = performance.now();
    while (searching && k < N && performance.now() - t0 < 30) {
      const seed = start + k++;
      try {
        const r = computeUnfolding(treeOpts(seed));
        const n = r.overlaps.pairs.length;
        if (!best || n < best.n) best = { seed, n };
        if (n === 0) { searching = false; break; }
      } catch { /* skip invalid */ }
    }
    $('searchStatus').textContent = `tried ${k}/${N} seeds…`;
    if (searching && k < N) { setTimeout(step, 0); return; }
    searching = false;
    $('search').textContent = 'Find non-overlapping';
    if (best) {
      state.seed = best.seed; $('seed').value = best.seed;
      $('searchStatus').textContent = best.n === 0
        ? `Found a non-overlapping net at seed ${best.seed} (after ${k} tries).`
        : `No overlap-free net in ${k} tries; showing the best (seed ${best.seed}, ${best.n} overlapping pairs).`;
      rebuildTree();
    }
  };
  step();
}

// ------------------------------------------------------------------ animation
let playing = false, dir = 1, lastTime = 0;
function setT(v) {
  t = Math.min(1, Math.max(0, v));
  $('t').value = t; $('tLabel').textContent = t.toFixed(2);
  view3d.setTime(t);
}
function frame(now) {
  if (!playing) return;
  const dt = (now - lastTime) / 1000; lastTime = now;
  let v = t + dir * dt / Number($('speed').value);
  if (v >= 1 || v <= 0) {
    v = Math.min(1, Math.max(0, v));
    if ($('pingpong').checked) dir = -dir; else { setT(v); togglePlay(false); return; }
  }
  setT(v);
  requestAnimationFrame(frame);
}
function togglePlay(on = !playing) {
  playing = on;
  $('play').textContent = playing ? '❚❚' : '▶';
  if (playing) {
    if (!$('pingpong').checked && t >= 1) setT(0);
    if (t >= 1) dir = -1; else if (t <= 0) dir = 1;
    lastTime = performance.now();
    requestAnimationFrame(frame);
  }
}

// ------------------------------------------------------------------ export
function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const fileStem = () => `${state.solid}${state.spike ? '-spike' + (+state.spike).toFixed(2) : ''}-${state.method}-seed${state.seed}`;
function exportNet(kind) {
  const net = makeNet();
  if (kind === 'svg') download(new Blob([netToSVG(net, fileStem())], { type: 'image/svg+xml' }), fileStem() + '.svg');
  else netToCanvas(net, 3000).toBlob((b) => download(b, fileStem() + '.png'), 'image/png');
}

// ------------------------------------------------------------------ URL hash (shareable state)
function writeHash() {
  const p = new URLSearchParams();
  for (const k of ['solid', 'method', 'seed', 'order', 'rootFace', 'rootVertex', 'dirMode', 'baseFace', 'colorBy']) p.set(k, state[k]);
  p.set('spike', (+state.spike).toFixed(4));
  if (state.dirMode === 'manual') p.set('c', state.c.map((x) => (+x).toFixed(4)).join(','));
  for (const [k, v] of Object.entries(state.params)) p.set('p_' + k, v);
  history.replaceState(null, '', '#' + p.toString());
}
function readHash() {
  const p = new URLSearchParams(location.hash.slice(1));
  if (!p.has('solid') || !findEntry(p.get('solid'))) return false;
  state.solid = p.get('solid');
  for (const k of ['method', 'dirMode', 'colorBy', 'order']) if (p.has(k)) state[k] = p.get(k);
  for (const k of ['seed', 'rootFace', 'rootVertex', 'baseFace']) if (p.has(k)) state[k] = Number(p.get(k));
  if (p.has('spike')) state.spike = Number(p.get('spike'));
  if (p.has('c')) state.c = p.get('c').split(',').map(Number);
  for (const [k, v] of p.entries()) if (k.startsWith('p_')) state.params[k.slice(2)] = Number(v);
  return true;
}

// ------------------------------------------------------------------ UI setup
function buildSolidSelect() {
  const sel = $('solid');
  const groups = {};
  for (const e of CATALOGUE) {
    if (!groups[e.group]) { groups[e.group] = document.createElement('optgroup'); groups[e.group].label = e.group; sel.appendChild(groups[e.group]); }
    const o = document.createElement('option'); o.value = e.id; o.textContent = e.name; groups[e.group].appendChild(o);
  }
  for (const m of METHODS) { const o = document.createElement('option'); o.value = m.id; o.textContent = m.name; $('method').appendChild(o); }
}

function buildParams() {
  const box = $('params');
  box.innerHTML = '';
  const entry = findEntry(state.solid);
  const base = entry.base ? findEntry(entry.base) : entry;
  for (const d of base.params || []) {
    if (state.params[d.key] == null) state.params[d.key] = d.default;
    const lab = document.createElement('label'); lab.className = 'row';
    lab.innerHTML = `<span>${d.label}</span>`;
    const inp = document.createElement('input');
    Object.assign(inp, { type: 'number', min: d.min, max: d.max, step: d.step, value: state.params[d.key], className: 'num' });
    inp.addEventListener('change', () => {
      state.params[d.key] = Math.min(d.max, Math.max(d.min, Math.round(Number(inp.value)) || d.default));
      inp.value = state.params[d.key];
      rebuildMesh();
    });
    lab.appendChild(inp); box.appendChild(lab);
  }
}

function syncDirInputs() { ['cx', 'cy', 'cz'].forEach((id, i) => { $(id).value = (+state.c[i]).toFixed(3); }); }
function setSpikeInputs() { $('spike').value = (+state.spike).toFixed(3); $('spikeRange').value = state.spike; }

function updateMethodUI() {
  const m = METHODS.find((x) => x.id === state.method);
  $('rootFaceRow').hidden = !m.usesRootFace;
  $('rootVertexRow').hidden = !m.usesRootVertex;
  $('orderRow').hidden = m.id === 'steepest';
  $('dirBox').hidden = !m.usesDirection;
  const manual = state.dirMode === 'manual';
  for (const id of ['cx', 'cy', 'cz']) $(id).disabled = !manual;
}

/** Copy the whole state into the form controls. */
function syncInputs() {
  $('solid').value = state.solid;
  $('method').value = state.method;
  $('seed').value = state.seed;
  $('rootFace').value = state.rootFace;
  $('rootVertex').value = state.rootVertex;
  $('dirMode').value = state.dirMode;
  $('baseFace').value = state.baseFace;
  $('colorBy').value = state.colorBy;
  $('treeOverlay').value = state.treeOverlay;
  $('order').value = state.order;
  $('showOverlaps').checked = state.showOverlaps;
  $('showLabels').checked = state.showLabels;
  $('showArrow').checked = state.showArrow;
  for (const k of ['outerSide', 'colors', 'tabs', 'edgeNumbers']) $(k).checked = state[k];
  $('searchN').value = state.searchN;
  syncDirInputs(); setSpikeInputs(); buildParams(); updateMethodUI();
}

/** "Reset all": every setting back to its default, animation to t = 0, camera and 2D view refitted. */
function resetAll() {
  togglePlay(false);
  searching = false;
  for (const k of Object.keys(state)) delete state[k];
  Object.assign(state, structuredClone(DEFAULTS));
  state.spike = defaultSpikeHeight(state.solid);
  $('speed').value = '4';
  $('pingpong').checked = true;
  $('searchStatus').textContent = '';
  $('search').textContent = 'Find non-overlapping';
  syncInputs();
  t = 0;
  view3d.resetCamera();
  rebuildMesh();
  setT(0);
}

function init() {
  buildSolidSelect();
  const fromHash = readHash();
  if (state.spike == null || !fromHash) state.spike = defaultSpikeHeight(state.solid);
  syncInputs();
  $('resetAll').addEventListener('click', resetAll);

  $('solid').addEventListener('change', () => {
    state.solid = $('solid').value; state.params = {}; state.spike = defaultSpikeHeight(state.solid);
    state.baseFace = -1; $('baseFace').value = -1;
    setSpikeInputs(); buildParams(); rebuildMesh();
  });
  const onSpike = (v) => { state.spike = Number(v) || 0; setSpikeInputs(); rebuildMesh(); };
  $('spikeRange').addEventListener('input', () => onSpike($('spikeRange').value));
  $('spike').addEventListener('change', () => onSpike($('spike').value));
  $('spikeReset').addEventListener('click', () => onSpike(defaultSpikeHeight(state.solid)));
  $('method').addEventListener('change', () => { state.method = $('method').value; updateMethodUI(); rebuildTree(); });
  $('seed').addEventListener('change', () => { state.seed = Math.max(0, Number($('seed').value) | 0); rebuildTree(); });
  $('seedDice').addEventListener('click', () => { state.seed = Math.floor(Math.random() * 1e6); $('seed').value = state.seed; rebuildTree(); });
  for (const k of ['rootFace', 'rootVertex', 'baseFace']) $(k).addEventListener('change', () => { state[k] = Number($(k).value) | 0; rebuildTree(); });
  $('dirMode').addEventListener('change', () => { state.dirMode = $('dirMode').value; updateMethodUI(); rebuildTree(); });
  for (const [i, id] of ['cx', 'cy', 'cz'].entries()) $(id).addEventListener('change', () => { state.c[i] = Number($(id).value) || 0; if (Math.hypot(...state.c) > 0) rebuildTree(); });
  $('useView').addEventListener('click', () => {
    state.dirMode = 'manual'; $('dirMode').value = 'manual';
    state.c = view3d.viewDirection(); syncDirInputs(); updateMethodUI(); rebuildTree();
  });
  $('search').addEventListener('click', search);
  $('searchN').addEventListener('change', () => { state.searchN = Math.max(1, Number($('searchN').value) | 0); });
  for (const k of ['treeOverlay', 'order']) $(k).addEventListener('change', () => { state[k] = $(k).value; rebuildTree(false, k === 'order'); });
  $('colorBy').addEventListener('change', () => { state.colorBy = $('colorBy').value; rebuildTree(false, false); });
  for (const k of ['showOverlaps', 'showLabels', 'showArrow', 'outerSide', 'colors', 'tabs', 'edgeNumbers']) $(k).addEventListener('change', () => { state[k] = $(k).checked; rebuildTree(false, k === 'outerSide' || k === 'tabs'); });
  $('exportPng').addEventListener('click', () => exportNet('png'));
  $('exportSvg').addEventListener('click', () => exportNet('svg'));
  const printView = new PrintView($('printView'), (outer, options) => makeNet(outer, options),
    () => ({ title: `${findEntry(state.solid).name}${state.spike ? ` (spike ${(+state.spike).toFixed(2)})` : ''} · ${METHODS.find((m) => m.id === state.method).name} · seed ${state.seed}`, overlaps: overlaps.pairs.length }));
  $('printBtn').addEventListener('click', () => printView.open());
  $('fit3d').addEventListener('click', () => view3d.fit());
  $('fit2d').addEventListener('click', () => view2d.fit());
  $('t').addEventListener('input', () => { togglePlay(false); setT(Number($('t').value)); });
  $('play').addEventListener('click', () => togglePlay());

  rebuildMesh();
  setT(0);
}

init();
