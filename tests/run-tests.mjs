// Node test suite for the math core (no browser needed):  node tests/run-tests.mjs
import { CATALOGUE } from '../js/polyhedra.js';
import { buildSolidMesh, defaultSpikeHeight } from '../js/pipeline.js';
import { checkFaces } from '../js/mesh.js';
import { METHODS, generateCuts, validateCutTree, steepestEdgeCuts } from '../js/trees.js';
import { buildUnfolding, placedFaces, net2D, faceTransforms } from '../js/unfold.js';
import { findOverlaps, clipConvex } from '../js/overlap.js';
import { dist, dot, sub, norm, cross, normalize, applyLinear, signedArea2 } from '../js/geom.js';
import { makeRng, randomUnitVector } from '../js/rng.js';
import { computeTemplate } from '../js/template.js';

let failures = 0, checks = 0;
function ok(cond, msg) { checks++; if (!cond) { failures++; console.error('FAIL:', msg); } }
const close = (a, b, eps = 1e-7) => Math.abs(a - b) <= eps;

// ---------------------------------------------------------------- solids
const EXPECTED = { // [V, E, F] for the deterministic entries
  tetrahedron: [4, 6, 4], cube: [8, 12, 6], octahedron: [6, 12, 8], dodecahedron: [20, 30, 12], icosahedron: [12, 30, 20],
  truncatedTetrahedron: [12, 18, 8], cuboctahedron: [12, 24, 14], truncatedCube: [24, 36, 14], truncatedOctahedron: [24, 36, 14],
  rhombicuboctahedron: [24, 48, 26], truncatedCuboctahedron: [48, 72, 26], snubCube: [24, 60, 38], icosidodecahedron: [30, 60, 32],
  truncatedDodecahedron: [60, 90, 32], truncatedIcosahedron: [60, 90, 32], rhombicosidodecahedron: [60, 120, 62],
  truncatedIcosidodecahedron: [120, 180, 62], snubDodecahedron: [60, 150, 92],
  squarePyramid: [5, 8, 5], pentagonalPyramid: [6, 10, 6], triangularCupola: [9, 15, 8], squareCupola: [12, 20, 10],
  pentagonalCupola: [15, 25, 12], pentagonalRotunda: [20, 35, 17], triangularBipyramid: [5, 9, 6], pentagonalBipyramid: [7, 15, 10],
  smallStellatedDodecahedron: [32, 90, 60], greatStellatedDodecahedron: [32, 90, 60], spikedOctahedron: [14, 36, 24],
};

const meshes = {};
for (const e of CATALOGUE) {
  const m = buildSolidMesh(e.id, {}, defaultSpikeHeight(e.id));
  meshes[e.id] = m;
  ok(m.euler === 2, `${e.id}: Euler characteristic`);
  if (EXPECTED[e.id]) ok(JSON.stringify([m.vertices.length, m.edges.length, m.faces.length]) === JSON.stringify(EXPECTED[e.id]), `${e.id}: V,E,F = ${[m.vertices.length, m.edges.length, m.faces.length]}`);
  ok(checkFaces(m).length === 0, `${e.id}: faces planar & strictly convex: ${checkFaces(m).slice(0, 3)}`);
  // outward orientation: sum of face normal · (centroid) > 0 for star-shaped-about-origin solids
  ok(m.faces.every((f, i) => dot(m.normals[i], m.centroids[i]) > 0), `${e.id}: normals point outwards`);
  // uniform edge length for all non-random, unspiked solids
  if (!e.spike && e.group !== 'Random') {
    const L = m.edges.map((ed) => dist(m.vertices[ed.v[0]], m.vertices[ed.v[1]]));
    ok(Math.max(...L) - Math.min(...L) < 1e-6 * Math.max(...L), `${e.id}: equal edge lengths (${Math.min(...L)}..${Math.max(...L)})`);
  }
}

// Stellations: count distinct face planes and check tip regularity
function planeCount(m) {
  const planes = [];
  m.faces.forEach((f, i) => {
    const n = m.normals[i], d = dot(n, m.vertices[f[0]]);
    if (!planes.some(([n2, d2]) => norm(sub(n, n2)) < 1e-6 && close(d, d2, 1e-6))) planes.push([n, d]);
  });
  return planes.length;
}
ok(planeCount(meshes.smallStellatedDodecahedron) === 12, 'small stellated dodecahedron has 12 face planes');
ok(planeCount(meshes.greatStellatedDodecahedron) === 12, 'great stellated dodecahedron has 12 face planes');
ok(planeCount(meshes.spikedOctahedron) === 8, 'stella octangula has 8 face planes');
for (const [id, nTips, nbrs] of [['smallStellatedDodecahedron', 12, 5], ['greatStellatedDodecahedron', 20, 3], ['spikedOctahedron', 8, 3]]) {
  const m = meshes[id];
  const tips = m.vertices.slice(m.vertices.length - nTips);
  const r = tips.map(norm);
  ok(Math.max(...r) - Math.min(...r) < 1e-9, `${id}: tips equidistant from centre`);
  const nn = tips.map((p) => tips.map((q) => dist(p, q)).filter((d) => d > 1e-9).sort((a, b) => a - b));
  const dmin = nn[0][0];
  ok(nn.every((ds) => ds.filter((d) => close(d, dmin, 1e-9)).length === nbrs), `${id}: tips form a regular solid (${nbrs} nearest neighbours each)`);
}

// ---------------------------------------------------------------- overlap primitives
{
  const sq = (x, y) => [[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1]];
  ok(findOverlaps([sq(0, 0), sq(1, 0)]).pairs.length === 0, 'edge-adjacent squares do not overlap');
  ok(findOverlaps([sq(0, 0), sq(1, 1)]).pairs.length === 0, 'vertex-touching squares do not overlap');
  const r = findOverlaps([sq(0, 0), sq(0.5, 0.25)]);
  ok(r.pairs.length === 1 && close(r.pairs[0][2], 0.375, 1e-12), 'overlapping squares: area 0.375');
  ok(findOverlaps([sq(0, 0), sq(0, 0).reverse()]).pairs.length === 1, 'orientation-independent');
  ok(close(signedArea2(clipConvex(sq(0, 0), [[0.2, 0.2], [0.4, 0.2], [0.3, 0.5]])), 0.03, 1e-12), 'clip of contained triangle');
}

// Brute-force cross-check for the overlap test: sample points in face i, test containment in face j.
function inside(poly, p) { // convex, any orientation; strict interior with margin
  let sign = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const s = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    if (Math.abs(s) < 1e-9) return false;
    if (sign === 0) sign = Math.sign(s); else if (Math.sign(s) !== sign) return false;
  }
  return true;
}
function bruteOverlapPairs(polys, rng, samples = 400) {
  const set = new Set();
  for (let i = 0; i < polys.length; i++) {
    const P = polys[i];
    for (let s = 0; s < samples; s++) {
      // random convex combination of vertices
      const w = P.map(() => rng() ** 3); const W = w.reduce((a, b) => a + b, 0);
      const p = [0, 0]; P.forEach((v, k) => { p[0] += v[0] * w[k] / W; p[1] += v[1] * w[k] / W; });
      for (let j = 0; j < polys.length; j++) if (j !== i && inside(polys[j], p)) set.add(`${Math.min(i, j)},${Math.max(i, j)}`);
    }
  }
  return set;
}

// ---------------------------------------------------------------- unfoldings
const PLATONIC = ['tetrahedron', 'cube', 'octahedron', 'dodecahedron', 'icosahedron'];
let overlappingSeen = 0, crossChecked = 0;
const rng = makeRng(12345);
for (const e of CATALOGUE) {
  const m = meshes[e.id];
  for (const method of METHODS) {
    for (let seed = 1; seed <= 4; seed++) {
      const cuts = generateCuts(m, { method: method.id, seed, rootFace: -1, rootVertex: -1 });
      const err = validateCutTree(m, cuts.isCut);
      ok(!err, `${e.id}/${method.id}/${seed}: cut tree valid (${err})`);
      if (err) continue;
      const root = cuts.rootFaceUsed ?? seed % m.faces.length;
      const unf = buildUnfolding(m, cuts.isCut, root);
      ok(!unf.error, `${e.id}/${method.id}/${seed}: unfolding (${unf.error})`);
      if (unf.error) continue;
      // rigidity + hinge consistency at several times
      for (const t of [0, 0.37, 1]) {
        const P = placedFaces(m, unf, t);
        let worstLen = 0, worstHinge = 0;
        m.faces.forEach((f, fi) => f.forEach((vi, k) => {
          const vj = f[(k + 1) % f.length];
          worstLen = Math.max(worstLen, Math.abs(dist(P[fi][k], P[fi][(k + 1) % f.length]) - dist(m.vertices[vi], m.vertices[vj])));
        }));
        m.edges.forEach((ed, ei) => {
          if (cuts.isCut[ei]) return;
          const [f0, f1] = ed.f;
          for (const v of ed.v) {
            const p0 = P[f0][m.faces[f0].indexOf(v)], p1 = P[f1][m.faces[f1].indexOf(v)];
            worstHinge = Math.max(worstHinge, dist(p0, p1));
          }
        });
        ok(worstLen < 1e-9, `${e.id}/${method.id}/${seed} t=${t}: edge lengths preserved (${worstLen})`);
        ok(worstHinge < 1e-9, `${e.id}/${method.id}/${seed} t=${t}: hinge endpoints coincide (${worstHinge})`);
        if (t === 0) {
          // t = 0 reproduces the folded solid: all cut-edge copies also coincide
          let worstCut = 0;
          m.edges.forEach((ed) => { for (const v of ed.v) worstCut = Math.max(worstCut, dist(P[ed.f[0]][m.faces[ed.f[0]].indexOf(v)], P[ed.f[1]][m.faces[ed.f[1]].indexOf(v)])); });
          ok(worstCut < 1e-9, `${e.id}/${method.id}/${seed}: t=0 is the closed solid`);
        }
        if (t === 1) {
          const maxY = Math.max(...P.flat().map((p) => Math.abs(p[1])));
          ok(maxY < 1e-9, `${e.id}/${method.id}/${seed}: net is planar (|y| <= ${maxY})`);
          const M = faceTransforms(unf, 1);
          const flipped = m.faces.some((_, fi) => dot(applyLinear(M[fi], m.normals[fi]), m.normals[root]) < 1 - 1e-9);
          ok(!flipped, `${e.id}/${method.id}/${seed}: every face lies with the same side up`);
        }
      }
      const net = net2D(m, unf);
      const ov = findOverlaps(net);
      if (PLATONIC.includes(e.id)) ok(ov.pairs.length === 0, `${e.id}/${method.id}/${seed}: Platonic edge unfoldings never overlap (found ${ov.pairs.length})`);
      if (ov.pairs.length) overlappingSeen++;
      if (m.faces.length <= 92 && crossChecked < 60) {
        crossChecked++;
        const brute = bruteOverlapPairs(net, rng, 150);
        const exact = new Set(ov.pairs.map(([i, j]) => `${i},${j}`));
        const missed = [...brute].filter((k) => !exact.has(k));
        ok(missed.length === 0, `${e.id}/${method.id}/${seed}: sampling found overlaps the exact test missed: ${missed}`);
        // every exact overlap with non-tiny area should also be found by sampling (area > 1% of mean face area)
      }
    }
  }
}
ok(overlappingSeen > 0, 'at least one overlapping net occurs among the tested unfoldings (sanity)');

// Steepest edge on convex polytopes needs no forest-joining phase.
for (const id of ['dodecahedron', 'truncatedIcosahedron', 'snubDodecahedron', 'randomConvex']) {
  const m = meshes[id];
  const c = randomUnitVector(makeRng(7));
  const h = m.vertices.map((p) => dot(p, c));
  const isCut = steepestEdgeCuts(m, c);
  // each cut edge goes to a strictly higher vertex from its lower end, and is that vertex's steepest ascent
  let good = true;
  m.vertices.forEach((v, vi) => {
    let best = -1, bs = -Infinity;
    for (const ei of m.vertexEdges[vi]) {
      const w = m.edges[ei].v[0] === vi ? m.edges[ei].v[1] : m.edges[ei].v[0];
      if (h[w] <= h[vi]) continue;
      const s = dot(normalize(sub(m.vertices[w], v)), c);
      if (s > bs) { bs = s; best = ei; }
    }
    if (best >= 0 && !isCut[best]) good = false;
  });
  ok(good && !validateCutTree(m, isCut), `${id}: steepest-edge cut tree = steepest ascents`);
}

// ---------------------------------------------------------------- papercraft template
{
  let conflicts = 0, total = 0;
  for (const id of ['cube', 'dodecahedron', 'truncatedOctahedron', 'icosahedron', 'spikedCube']) {
    const m = meshes[id];
    for (let seed = 1; seed <= 5; seed++) {
      const cuts = generateCuts(m, { method: 'bfs-dual', seed, rootFace: -1 });
      const unf = buildUnfolding(m, cuts.isCut, cuts.rootFaceUsed);
      const net = { polys: net2D(m, unf), faceEdges: m.faceEdges, isCut: cuts.isCut };
      if (findOverlaps(net.polys).pairs.length) continue;
      const T = computeTemplate(net);
      const nCut = cuts.isCut.filter(Boolean).length;
      ok(T.tabs.length === nCut, `${id}/${seed}: one tab per cut edge`);
      ok(T.sides.length === 2 * nCut, `${id}/${seed}: two numbered copies per cut edge`);
      const cnt = {}; T.sides.forEach((x) => { cnt[x.label] = (cnt[x.label] || 0) + 1; });
      ok(Object.values(cnt).every((c) => c === 2) && Object.keys(cnt).length === nCut, `${id}/${seed}: labels 1..${nCut} each used twice`);
      // tabs must lie outside their own face and not overlap faces/tabs unless flagged
      for (const t of T.tabs) {
        total++;
        if (t.conflict) { conflicts++; continue; }
        const hit = findOverlaps([...net.polys, t.poly]).pairs.some(([i, j]) => j === net.polys.length || i === net.polys.length);
        ok(!hit, `${id}/${seed}: tab ${t.label} overlaps a face but is not flagged`);
      }
    }
  }
  ok(conflicts <= total * 0.05, `few glue-tab conflicts (${conflicts}/${total})`);
}
// fold types
ok(meshes.cube.edges.every((e) => e.fold === 'mountain'), 'convex solid: all folds are mountain folds');
// SSD: the 30 dodecahedron edges become reflex (valley), the 60 spike edges are convex
ok(meshes.smallStellatedDodecahedron.edges.filter((e) => e.fold === 'valley').length === 30 && meshes.smallStellatedDodecahedron.edges.filter((e) => e.fold === 'mountain').length === 60, 'small stellated dodecahedron: 30 valley + 60 mountain folds');
{ // cube + pyramids of height edge/2 = rhombic dodecahedron: the 12 cube edges become flat
  const m = buildSolidMesh('cube', {}, 0.5);
  const c = (k) => m.edges.filter((e) => e.fold === k).length;
  ok(c('flat') === 12 && c('mountain') === 24, `cube spiked 0.5 (rhombic dodecahedron): 12 flat + 24 mountain (got ${c('flat')}, ${c('mountain')})`);
}

// ---------------------------------------------------------------- build freshness
{
  const { statSync, readdirSync } = await import('node:fs');
  const here = new URL('..', import.meta.url).pathname;
  const newest = Math.max(...['js', 'css'].flatMap((d) => readdirSync(here + d).map((f) => statSync(`${here}${d}/${f}`).mtimeMs)));
  let built = 0;
  try { built = statSync(here + 'dist/app.js').mtimeMs; } catch { /* missing */ }
  ok(built >= newest, 'dist/app.js is up to date with js/ and css/ (run `npm run build`)');
}

void cross;
console.log(`${checks - failures}/${checks} checks passed; overlapping nets encountered: ${overlappingSeen}; brute-force cross-checks: ${crossChecked}`);
process.exit(failures ? 1 : 0);
