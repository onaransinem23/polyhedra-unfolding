// Overlap detection for a planar net of convex faces.
// Two faces overlap iff their intersection has positive area. For convex polygons the
// intersection is computed exactly (up to floating point) by Sutherland–Hodgman clipping;
// faces that merely touch along an edge or at a vertex give zero area and are ignored
// via a relative area tolerance.
import { signedArea2 } from './geom.js';

const ccw = (poly) => (signedArea2(poly) < 0 ? poly.slice().reverse() : poly);

/** Intersection of convex polygons (both CCW). Returns polygon (possibly empty). */
export function clipConvex(subject, clip) {
  let out = subject;
  for (let i = 0; i < clip.length && out.length; i++) {
    const a = clip[i], b = clip[(i + 1) % clip.length];
    const side = (p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    const input = out;
    out = [];
    for (let j = 0; j < input.length; j++) {
      const p = input[j], q = input[(j + 1) % input.length];
      const sp = side(p), sq = side(q);
      if (sp >= 0) out.push(p);
      if ((sp >= 0) !== (sq >= 0)) {
        const t = sp / (sp - sq);
        out.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]);
      }
    }
  }
  return out;
}

/**
 * polys: array of 2D convex polygons. Returns { pairs: [[i, j, area, polygon]], faces: Set }.
 * relTol: overlap area must exceed relTol * (mean face area).
 */
export function findOverlaps(polys, relTol = 1e-7) {
  const P = polys.map(ccw);
  const areas = P.map((p) => signedArea2(p));
  const meanArea = areas.reduce((s, a) => s + a, 0) / Math.max(1, areas.length);
  const tol = relTol * meanArea;
  const boxes = P.map((p) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of p) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    return [x0, y0, x1, y1];
  });
  // sweep over x for broad phase
  const idx = P.map((_, i) => i).sort((a, b) => boxes[a][0] - boxes[b][0]);
  const pairs = [];
  const faces = new Set();
  for (let ii = 0; ii < idx.length; ii++) {
    const i = idx[ii], bi = boxes[i];
    for (let jj = ii + 1; jj < idx.length; jj++) {
      const j = idx[jj], bj = boxes[j];
      if (bj[0] >= bi[2]) break;
      if (bj[1] >= bi[3] || bi[1] >= bj[3]) continue;
      const inter = clipConvex(P[i], P[j]);
      if (inter.length < 3) continue;
      const area = signedArea2(inter);
      if (area > tol) {
        pairs.push([Math.min(i, j), Math.max(i, j), area, inter]);
        faces.add(i); faces.add(j);
      }
    }
  }
  return { pairs, faces };
}
