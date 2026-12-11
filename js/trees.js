// Cut-tree / keep-tree generators.
//
// For a closed polyhedral surface of genus 0 (V - E + F = 2) a set C of edges is the
// cut set of an edge unfolding iff C is a spanning tree of the vertex-edge graph
// (the *cut-tree*). Its complement K = E \ C is then a spanning tree of the dual graph
// (the *keep-tree*: hinges between faces), since |K| = E - (V - 1) = F - 1.
// Every generator returns a boolean array isCut[e].
import { makeRng, shuffle, randomUnitVector } from './rng.js';
import { across, otherVertex } from './mesh.js';
import { dot, sub, normalize } from './geom.js';

export const METHODS = [
  { id: 'bfs-dual', name: 'BFS keep-tree (dual graph)', graph: 'dual', usesRootFace: true },
  { id: 'dfs-dual', name: 'DFS keep-tree (dual graph)', graph: 'dual', usesRootFace: true },
  { id: 'bfs-primal', name: 'BFS cut-tree (vertex graph)', graph: 'primal', usesRootVertex: true },
  { id: 'dfs-primal', name: 'DFS cut-tree (vertex graph)', graph: 'primal', usesRootVertex: true },
  { id: 'steepest', name: 'Steepest edge cut-tree', graph: 'primal', usesDirection: true },
];

/**
 * Spanning tree by BFS or DFS. neighbours(x) -> [[y, edgeIndex], ...].
 * DFS is a genuine depth-first traversal (explicit stack of iterators), not "BFS with a stack".
 * Returns the list of tree edge indices.
 */
export function spanningTree(count, root, neighbours, mode, rng) {
  const visited = new Uint8Array(count);
  const treeEdges = [];
  const nb = (x) => (rng ? shuffle(neighbours(x).slice(), rng) : neighbours(x));
  visited[root] = 1;
  if (mode === 'bfs') {
    const queue = [root];
    for (let qi = 0; qi < queue.length; qi++) {
      for (const [y, e] of nb(queue[qi])) {
        if (!visited[y]) { visited[y] = 1; treeEdges.push(e); queue.push(y); }
      }
    }
  } else {
    const stack = [[root, nb(root), 0]];
    while (stack.length) {
      const top = stack[stack.length - 1];
      if (top[2] >= top[1].length) { stack.pop(); continue; }
      const [y, e] = top[1][top[2]++];
      if (!visited[y]) { visited[y] = 1; treeEdges.push(e); stack.push([y, nb(y), 0]); }
    }
  }
  return treeEdges;
}

export const dualNeighbours = (mesh) => (f) => mesh.faceEdges[f].map((e) => [across(mesh, e, f), e]);
export const primalNeighbours = (mesh) => (v) => mesh.vertexEdges[v].map((e) => [otherVertex(mesh, e, v), e]);

/**
 * Steepest-edge cut tree (Schlickenrieder 1997): for a direction c, every vertex v
 * except the c-highest one cuts the incident edge (v, w) maximising
 *     c · (w - v) / |w - v|      over neighbours w with c·w > c·v.
 * On a convex polytope with generic c every non-top vertex has an ascending edge, so this
 * yields V - 1 edges forming a spanning tree (heights strictly increase along it).
 *
 * On non-convex (spiked) surfaces, local maxima other than the global one have no ascending
 * edge. Extension used here: the resulting forest (one tree per local maximum) is joined
 * by Kruskal's algorithm over the remaining edges, taken in decreasing order of the
 * absolute slope |c·(w-v)|/|w-v| (steepest first), adding an edge whenever it joins two
 * different trees. For convex input this phase adds nothing. Documented in PROJECT.md.
 */
export function steepestEdgeCuts(mesh, c) {
  const { vertices, edges } = mesh;
  const V = vertices.length;
  const h = vertices.map((p) => dot(p, c));
  const isCut = new Array(edges.length).fill(false);
  const uf = makeUnionFind(V);
  const slope = (e, from) => {
    const to = otherVertex(mesh, e, from);
    return dot(normalize(sub(vertices[to], vertices[from])), c);
  };
  for (let v = 0; v < V; v++) {
    let best = -1, bestS = 0;
    for (const e of mesh.vertexEdges[v]) {
      const w = otherVertex(mesh, e, v);
      if (h[w] <= h[v]) continue;
      const s = slope(e, v);
      if (best < 0 || s > bestS) { best = e; bestS = s; }
    }
    if (best >= 0) { isCut[best] = true; uf.union(v, otherVertex(mesh, best, v)); }
  }
  // Join the forest (only needed for non-convex surfaces): least-descending edges first.
  const rest = [];
  edges.forEach((e, ei) => {
    if (isCut[ei]) return;
    const s = Math.abs(slope(ei, e.v[0]));
    rest.push([s, ei]);
  });
  rest.sort((a, b) => b[0] - a[0]);
  for (const [, ei] of rest) {
    const [a, b] = edges[ei].v;
    if (uf.find(a) !== uf.find(b)) { uf.union(a, b); isCut[ei] = true; }
  }
  return isCut;
}

function makeUnionFind(n) {
  const p = Array.from({ length: n }, (_, i) => i);
  const find = (x) => { while (p[x] !== x) { p[x] = p[p[x]]; x = p[x]; } return x; };
  return { find, union: (a, b) => { p[find(a)] = find(b); } };
}

/**
 * Generate the cut set.
 * opts: { method, seed, rootFace, rootVertex, direction, order }  (roots may be -1 = random;
 *        order 'index' = visit neighbours in mesh order, otherwise shuffled by the seed)
 * Returns { isCut, rootFaceUsed, rootVertexUsed, direction }.
 */
export function generateCuts(mesh, opts) {
  const rng = makeRng(opts.seed);
  const F = mesh.faces.length, V = mesh.vertices.length;
  const E = mesh.edges.length;
  const pick = (r, n) => (r == null || r < 0 || r >= n ? Math.floor(rng() * n) : r);
  const res = { rootFaceUsed: null, rootVertexUsed: null, direction: null };
  switch (opts.method) {
    case 'bfs-dual':
    case 'dfs-dual': {
      const root = pick(opts.rootFace, F);
      const keep = spanningTree(F, root, dualNeighbours(mesh), opts.method.slice(0, 3), opts.order === 'index' ? null : rng);
      const isCut = new Array(E).fill(true);
      for (const e of keep) isCut[e] = false;
      return { ...res, isCut, rootFaceUsed: root };
    }
    case 'bfs-primal':
    case 'dfs-primal': {
      const root = pick(opts.rootVertex, V);
      const cut = spanningTree(V, root, primalNeighbours(mesh), opts.method.slice(0, 3), opts.order === 'index' ? null : rng);
      const isCut = new Array(E).fill(false);
      for (const e of cut) isCut[e] = true;
      return { ...res, isCut, rootVertexUsed: root };
    }
    case 'steepest': {
      const c = opts.direction ? normalize(opts.direction) : randomUnitVector(rng);
      return { ...res, isCut: steepestEdgeCuts(mesh, c), direction: c };
    }
    default:
      throw new Error(`unknown method ${opts.method}`);
  }
}

/** Verify that the cut edges form a spanning tree of the vertex graph (returns error string or null). */
export function validateCutTree(mesh, isCut) {
  const V = mesh.vertices.length;
  const cutCount = isCut.filter(Boolean).length;
  if (cutCount !== V - 1) return `cut set has ${cutCount} edges, expected V-1 = ${V - 1}`;
  const uf = makeUnionFind(V);
  for (let e = 0; e < isCut.length; e++) {
    if (!isCut[e]) continue;
    const [a, b] = mesh.edges[e].v;
    if (uf.find(a) === uf.find(b)) return 'cut set contains a cycle';
    uf.union(a, b);
  }
  return null;
}
