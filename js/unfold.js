// Edge unfolding along a keep-tree, and the continuous folding motion used for animation.
//
// The keep-tree (hinge edges = non-cut edges) is rooted at `rootFace`. For a child face g
// hinged to its parent f along edge (a, b), let u = (b - a)/|b - a| and let
//     alpha_g = atan2( u · (n_g × n_f), n_g · n_f )
// be the signed angle rotating n_g onto n_f about u. Rotating g by alpha_g about the
// hinge line makes it coplanar with f, on the opposite side of the hinge (consistent
// orientation guarantees this), i.e. "flat".
// At animation time t in [0, 1] each face gets the rigid motion
//     M_root(t) = I,      M_g(t) = M_f(t) ∘ Rot(line(a, u), t · alpha_g),
// so t = 0 is the folded polyhedron and t = 1 the planar net, every hinge rotating
// linearly in its dihedral angle and all hinges moving simultaneously.
import { sub, normalize, dot, cross, IDENTITY, compose, apply, rotationAboutLine, rotationBetween } from './geom.js';
import { across } from './mesh.js';

export function buildUnfolding(mesh, isCut, rootFace) {
  const F = mesh.faces.length;
  const parent = new Int32Array(F).fill(-1);
  const parentEdge = new Int32Array(F).fill(-1);
  const depth = new Int32Array(F).fill(-1);
  const order = [rootFace];
  depth[rootFace] = 0;
  for (let i = 0; i < order.length; i++) {
    const f = order[i];
    for (const e of mesh.faceEdges[f]) {
      if (isCut[e]) continue;
      const g = across(mesh, e, f);
      if (depth[g] >= 0) {
        if (g !== parent[f]) return { error: 'hinge edges contain a cycle (keep-set is not a tree)' };
        continue;
      }
      depth[g] = depth[f] + 1; parent[g] = f; parentEdge[g] = e; order.push(g);
    }
  }
  if (order.length !== F) return { error: `keep-tree does not reach all faces (${order.length}/${F})` };

  const hinge = new Array(F).fill(null);
  for (const g of order) {
    if (g === rootFace) continue;
    const f = parent[g], e = parentEdge[g];
    const [ia, ib] = mesh.edges[e].v;
    const a = mesh.vertices[ia];
    const u = normalize(sub(mesh.vertices[ib], a));
    const ng = mesh.normals[g], nf = mesh.normals[f];
    const alpha = Math.atan2(dot(u, cross(ng, nf)), dot(ng, nf));
    hinge[g] = { a, u, alpha };
  }

  // Display placement: root face lies on the plane y = 0 with its outward normal pointing
  // down (-y), so the solid stands on the root face and the net is laid out on the "floor".
  const R = rotationBetween(mesh.normals[rootFace], [0, -1, 0]);
  const c = apply(R, mesh.centroids[rootFace]);
  const place = compose([1, 0, 0, -c[0], 0, 1, 0, -c[1], 0, 0, 1, -c[2]], R);

  return { rootFace, order, parent, parentEdge, depth, hinge, place, maxDepth: Math.max(...depth) };
}

/** Per-face rigid motions at time t (in mesh coordinates, before `place`). */
export function faceTransforms(unf, t) {
  const M = new Array(unf.order.length);
  M[unf.rootFace] = IDENTITY;
  for (const g of unf.order) {
    if (g === unf.rootFace) continue;
    const { a, u, alpha } = unf.hinge[g];
    M[g] = compose(M[unf.parent[g]], rotationAboutLine(a, u, t * alpha));
  }
  return M;
}

/** Face polygons in display coordinates at time t: array of arrays of [x, y, z]. */
export function placedFaces(mesh, unf, t) {
  const M = faceTransforms(unf, t);
  return mesh.faces.map((f, fi) => {
    const T = compose(unf.place, M[fi]);
    return f.map((vi) => apply(T, mesh.vertices[vi]));
  });
}

/** The flat net as 2D polygons (x, z of the display coordinates at t = 1). */
export function net2D(mesh, unf) {
  return placedFaces(mesh, unf, 1).map((poly) => poly.map((p) => [p[0], p[2]]));
}

