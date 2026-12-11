// Papercraft template data: glue tabs and edge-matching numbers for a flat net.
// Pure (DOM-free) so it can be tested in Node.
//
// Every cut edge e appears twice on the boundary of the net (once on each adjacent face).
// Both copies get the same number k so the builder knows which edges to glue together,
// and exactly one copy gets a trapezoidal glue tab drawn outside its face.
// Tab side is chosen greedily (longest edges first): the first candidate (copy A/B, full or
// half height) whose tab does not overlap any face or previously placed tab wins.
import { clipConvex } from './overlap.js';
import { signedArea2 } from './geom.js';

const ccw = (p) => (signedArea2(p) < 0 ? p.slice().reverse() : p);

function polyCentroid(poly) {
  let x = 0, y = 0;
  for (const p of poly) { x += p[0]; y += p[1]; }
  return [x / poly.length, y / poly.length];
}

/**
 * Trapezoid tab on segment a->b, on the side away from point `inside`.
 * insetA / insetB: how far the tab's outer edge is pulled in at the a / b end (absolute);
 * default 0.9 * height (≈48° side slopes). Large insets give a skewed tab that fits into the
 * narrow wedge between two faces meeting at a vertex.
 */
export function tabPolygon(a, b, inside, height, insetA = null, insetB = null) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const L = Math.hypot(dx, dy);
  const d = [dx / L, dy / L];
  let n = [-d[1], d[0]];
  const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  if ((inside[0] - mid[0]) * n[0] + (inside[1] - mid[1]) * n[1] > 0) n = [-n[0], -n[1]];
  let ia = insetA ?? height * 0.9, ib = insetB ?? height * 0.9;
  if (ia + ib > 0.95 * L) { const f = (0.95 * L) / (ia + ib); ia *= f; ib *= f; }
  return [
    a, b,
    [b[0] + n[0] * height - d[0] * ib, b[1] + n[1] * height - d[1] * ib],
    [a[0] + n[0] * height + d[0] * ia, a[1] + n[1] * height + d[1] * ia],
  ];
}

/**
 * net: { polys, faceEdges, isCut }   (polys = 2D face polygons, side i = faceEdges[f][i])
 * Returns { tabs: [{edge, face, side, poly, label, conflict}], labels: Map(edge -> k),
 *           sides: [{edge, face, side, a, b, label}] (both copies of each cut edge) }
 */
export function computeTemplate(net, opts = {}) {
  const { polys, faceEdges, isCut } = net;
  const P = polys.map(ccw);
  const meanEdge = (() => {
    let s = 0, c = 0;
    for (const p of polys) for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; s += Math.hypot(q[0] - p[i][0], q[1] - p[i][1]); c++; }
    return s / c;
  })();
  const areaTol = 1e-6 * meanEdge * meanEdge;
  const tabRatio = opts.tabRatio ?? 0.22;
  const tabMax = (opts.tabMax ?? 0.3) * meanEdge;

  // collect the two copies of each cut edge
  const copies = new Map();
  polys.forEach((poly, f) => poly.forEach((a, i) => {
    const e = faceEdges[f][i];
    if (!isCut[e]) return;
    if (!copies.has(e)) copies.set(e, []);
    copies.get(e).push({ edge: e, face: f, side: i, a, b: poly[(i + 1) % poly.length] });
  }));

  // number the cut edges in a reading order (by position of first copy) for findability
  const order = [...copies.keys()].sort((e1, e2) => {
    const m1 = mid(copies.get(e1)[0]), m2 = mid(copies.get(e2)[0]);
    return m1[1] - m2[1] || m1[0] - m2[0];
  });
  const labels = new Map(order.map((e, k) => [e, k + 1]));

  // bounding boxes for broad phase
  const box = (p) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of p) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    return [x0, y0, x1, y1];
  };
  const faceBoxes = P.map(box);
  const placed = [];
  const overlapArea = (tab) => {
    const t = ccw(tab), tb = box(t);
    let area = 0;
    const test = (poly, pb) => {
      if (pb[0] >= tb[2] || tb[0] >= pb[2] || pb[1] >= tb[3] || tb[1] >= pb[3]) return;
      const inter = clipConvex(t, poly);
      if (inter.length >= 3) { const a = signedArea2(inter); if (a > areaTol) area += a; }
    };
    P.forEach((poly, i) => test(poly, faceBoxes[i]));
    placed.forEach((q) => test(q.ccw, q.box));
    return area;
  };

  const tabs = [];
  const byLength = [...copies.keys()].sort((e1, e2) => len(copies.get(e2)[0]) - len(copies.get(e1)[0]));
  for (const e of byLength) {
    const cs = copies.get(e);
    const h = Math.min(tabRatio * len(cs[0]), tabMax);
    let best = null;
    const L = len(cs[0]);
    // candidate shapes, in order of preference: symmetric, then skewed (short at one end)
    const shapes = [[null, null], [0.75 * L, null], [null, 0.75 * L]];
    outer: for (const scale of [1, 0.6, 0.35]) {
      for (const [ia, ib] of shapes) {
        for (const c of cs) {
          const poly = tabPolygon(c.a, c.b, polyCentroid(polys[c.face]), h * scale, ia, ib);
          const ov = overlapArea(poly);
          if (!best || ov < best.ov) best = { c, poly, ov };
          if (ov === 0) break outer;
        }
      }
    }
    const tab = { edge: e, face: best.c.face, side: best.c.side, poly: best.poly, label: labels.get(e), conflict: best.ov > 0 };
    tabs.push(tab);
    const t = ccw(best.poly);
    placed.push({ ccw: t, box: box(t) });
  }

  const sides = [];
  for (const [e, cs] of copies) for (const c of cs) sides.push({ ...c, label: labels.get(e) });
  return { tabs, labels, sides, meanEdge };
}

const mid = (c) => [(c.a[0] + c.b[0]) / 2, (c.a[1] + c.b[1]) / 2];
const len = (c) => Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1]);
