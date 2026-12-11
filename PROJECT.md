# Polyhedral Unfoldings — project context

Living documentation for humans and AI agents. Read this first, then the source.
Last updated: 2026-12-11.

## 1. Goals and requirements

A self-contained static web page (HTML/CSS/vanilla JS + Three.js, no build step) hosted on
GitHub Pages that visualises **edge unfoldings (nets)** of polyhedra, with emphasis on
**spiked** polyhedra (pyramids raised on the faces of a base solid).

Requirements (from the project owner) and status:

| Requirement | Status |
|---|---|
| Choose a polyhedron from a list | done (Platonic, Archimedean, prisms/antiprisms, 8 Johnson solids, random convex, spiked/stellated) |
| Spiked polyhedra (small/great stellated dodecahedron, spiked icosahedron, …) | done (Kleetope with adjustable height + exact stellation presets) |
| Cut-tree / keep-tree generation: BFS, DFS, steepest edge (Schlickenrieder) | done (BFS/DFS on dual *and* primal graph; steepest edge) |
| 3D view with unfolding animation, play button and draggable slider | done |
| Trackball-style camera | done (Three.js `TrackballControls`) |
| 2D view of the net | done (pan/zoom/hover) |
| Export the net as an image | done (PNG 3000 px, SVG vector) |
| Highlight overlapping faces in the 2D layout | done (exact convex-polygon intersection; also tinted in 3D) |
| Printable cut-fold-glue template: face numbers, colours, glue tabs, print view | done (2D toggles + Print view with paper size, scale, multi-page tiling) |
| Maintain this PROJECT.md | ongoing |

Decisions agreed with the owner (2026-12-11): all hinges fold simultaneously and linearly in
angle; overlap = positive-area intersection (touching edges/vertices do not count); PNG + SVG
export; Three.js vendored into the repo; repo name `polyhedral-unfoldings`.

## 2. Mathematics

**Surface.** A closed, consistently oriented polyhedral 2-manifold of genus 0
(V − E + F = 2) with planar, strictly convex faces, CCW seen from outside.

**Cut-tree / keep-tree.** An edge unfolding cuts a set C of edges and keeps the rest as
hinges. The result is a single connected planar piece iff C is a spanning tree of the
vertex–edge graph (the *cut-tree*). Equivalently the hinges K = E \ C form a spanning
tree of the dual graph (the *keep-tree*); |C| = V − 1, |K| = F − 1.
Every method returns `isCut[e]`; `validateCutTree` checks |C| = V − 1 and acyclicity.

**Methods** (`js/trees.js`), all deterministic given the seed:
- *BFS / DFS keep-tree (dual graph)*: spanning tree of the dual graph from a root face.
- *BFS / DFS cut-tree (vertex graph)*: spanning tree of the vertex graph from a root vertex.
  Neighbour order is shuffled by the seed, or fixed (mesh index order) via "Neighbour order";
  root −1 = random from the seed. Verified: tree depths equal true BFS distances from the root
  (all solids, both graphs).
  DFS is a true depth-first traversal (iterator stack), not "BFS with a stack".
- *Steepest edge* (W. Schlickenrieder, *Nets of polyhedra*, Diplomarbeit, TU Berlin 1997):
  for a direction c, every vertex v except the c-highest cuts its incident edge to w
  maximising c·(w − v)/|w − v| over neighbours with c·w > c·v. On a convex polytope with
  generic c this gives V − 1 edges forming a spanning tree (heights increase along it).
  **Extension for non-convex (spiked) surfaces** (our choice, not in the thesis): spike
  tips are local maxima with no ascending edge, so the above is a forest with one tree per
  local maximum; it is joined into a spanning tree by Kruskal over the remaining edges in
  decreasing order of |slope| w.r.t. c. For convex input this phase adds nothing (tested).
  c is random from the seed, typed in, or "use current view direction" (camera → c).
  Default base face for steepest edge = face whose normal is most opposite to c.

**Unfolding and animation** (`js/unfold.js`). Root the keep-tree at the base face. For child
face g hinged to parent f along edge (a, b), u = (b − a)/|b − a|,
α_g = atan2(u·(n_g × n_f), n_g·n_f) is the signed angle taking n_g to n_f about u.
At time t ∈ [0, 1]: M_root = I, M_g(t) = M_f(t) ∘ Rot(line(a, u), t·α_g).
t = 0 is the closed solid, t = 1 the planar net; with consistent orientation each child lands
on the opposite side of its hinge (no fold-back). For display the solid is rotated so the base
face lies on y = 0 with outward normal −y; the 2D net uses (x, z) of the flattened faces, i.e.
it is the net seen from above in the 3D view (the **inner** side). "2D: show outer side"
mirrors x.

**Tree overlay** (added after the owner reported "I don't see the tree"). "Tree overlay: auto"
shows the tree the method builds: keep-tree (blue) for dual methods, cut-tree (red) for
vertex-graph and steepest-edge methods; "both"/"none" also available. 3D: instanced tubes
(radius 0.035 × mean edge) recomputed with the fold; cut-tree tubes follow the f0 copy of each
edge; keep-tree = centroid → hinge midpoint → parent centroid; root vertex / root face = sphere.
2D: keep-tree as the same polyline with a large dot on the root face; the cut-tree is the net's
outline (each cut edge appears twice), drawn thick red with every copy of the root vertex dotted.
The cut-tree reads best in 3D with the slider at 0.

**Overlap** (`js/overlap.js`). Faces are convex, so the intersection of two faces is computed
exactly by Sutherland–Hodgman clipping; a pair overlaps iff the intersection area exceeds
1e-7 × mean face area. Sweep-and-prune on bounding boxes as broad phase. Overlap regions are
drawn in red; faces involved get a red outline (2D) / red tint (3D).

**Papercraft template** (`js/template.js`, `js/netdraw.js`, `js/printview.js`).
- Fold type per edge (`mesh.edges[e].fold`), seen from outside: *mountain* if the edge is
  convex (the far vertex of f1 lies below f0's plane), *valley* if reflex, *flat* if coplanar
  (|signed distance| ≤ 1e-9 × circumradius). Drawn as dashed / dash-dot / dotted lines. When the
  2D view shows the inner side, mountain and valley are swapped.
- Edge numbers: each cut edge k gets a number, written inside both faces along both copies
  (numbered in reading order, top to bottom).
- Glue tabs: one trapezoidal tab per cut edge, on one of its two copies. Greedy, longest edges
  first; candidates by preference: height ∈ {1, 0.6, 0.35} × min(0.22 L, 0.3 mean edge),
  shapes symmetric / skewed at either end (skewed tabs fit the narrow wedge between two
  copies of an edge at a vertex), copy A / B; the first candidate whose tab has zero-area
  intersection with all faces and earlier tabs wins, else the least-overlapping one is used and
  outlined orange ("conflict"). The face–tab boundary is drawn as a valley fold.
- Print view: page = paper − 10 mm margins − 12 mm footer (legend + title + scale). Scale is
  "fit to one page" or a mean edge length in mm; larger templates are tiled row-major over
  several pages with dotted frames. Printing uses `@page { size }` + `@media print` CSS and
  the browser's print dialog (which also does "Save as PDF"). Default prints the outer side.

**Spikes** (`js/spikes.js`). Kleetope: apex c_F + h·n_F over each face F, F replaced by a fan of
triangles. h is in units of the base solid's mean edge length (base solids are normalised to
circumradius 1). Presets:
- `smallStellated`: spike triangle over edge e of F lies in the plane of the neighbour across e.
  Dodecahedron → small stellated dodecahedron (h ≈ 1.3764); octahedron → stella octangula.
- `greatStellated`: spike triangle over edge e of F lies in the plane through the neighbours
  of the vertex opposite e in the adjacent face. Icosahedron → great stellated dodecahedron
  (h ≈ 1.5115).
- "Spiked icosahedron" / "Spiked cube" are Kleetopes with h = 1 (no canonical height; owner
  named them as examples). The visible surface of the stellations is modelled as a Kleetope,
  so coplanar spike triangles are separate faces (flat hinges, α = 0).
Note: GSD/SSD have vertices with total face angle > 360° (saddles), so most nets overlap.

**Solids** (`js/polyhedra.js`) are convex hulls (`js/hull.js`, brute-force facet search that
merges coplanar points exactly) of standard Cartesian coordinates. The snub dodecahedron is the
orbit of one numerically solved point under the icosahedral rotation group
(`tools/solve-snub.mjs` reproduces it). Sign-parity rules count the ± *choices*, not resulting signs.

## 3. Architecture and code organisation

Source is ES modules in `js/` (all math modules are DOM-free and run in Node for tests).
**The page loads a bundle, not the modules:** `index.html` includes `dist/app.js`, a classic
(non-module) script produced by `npm run build` (esbuild, `tools/build.mjs`), because browsers
block ES modules on `file://` and the owner opens the page straight from disk (bug reported
2026-12-11: empty polyhedron list). The build also writes `dist/polyhedral-unfoldings.html`, one
self-contained file with CSS + JS inlined. **Run `npm run build` after every change in `js/` or
`css/` and commit `dist/`** (the test suite fails if `dist/app.js` is older than the sources).

```
index.html            UI markup; loads dist/app.js
dist/                 built bundle (app.js) + single-file page (polyhedral-unfoldings.html); committed
tools/build.mjs       esbuild bundling (npm run build)
css/style.css
js/geom.js            vectors, 3x4 affine transforms, rotations, 2D area
js/rng.js             seeded PRNG (mulberry32), shuffle, random unit vector
js/hull.js            convex hull with polygonal faces
js/polyhedra.js       CATALOGUE of solids (id, group, params, make / base+spike)
js/mesh.js            buildMesh: edges (with f0: a->b, f1: b->a), adjacency, normals; checks
js/spikes.js          kleetope(), stellation preset heights
js/pipeline.js        catalogue id + params + spike height -> validated mesh
js/trees.js           METHODS, spanningTree (BFS/DFS), steepestEdgeCuts, generateCuts, validateCutTree
js/unfold.js          buildUnfolding (keep-tree, hinge angles, display placement), faceTransforms(t), net2D
js/overlap.js         clipConvex, findOverlaps
js/template.js        glue tabs + edge-matching numbers (pure)
js/netdraw.js         net -> primitive list (faces, tabs, cut/fold lines, labels) -> Canvas or SVG; PNG/SVG export
js/printview.js       print overlay: paper size, scale, tiling, legend; window.print()
js/view3d.js          Three.js scene, TrackballControls, per-frame vertex updates, c arrow, fit
js/view2d.js          2D canvas view: pan/zoom/hover
js/main.js            state, UI wiring, search, animation, export, URL-hash state
tests/run-tests.mjs   Node test suite (math core)
tools/solve-snub.mjs  regenerates the snub-dodecahedron seed point
vendor/three/         three.module.js + three.core.js + controls/TrackballControls.js (r187, MIT)
```

Non-obvious choices:
- 3D geometry is one non-indexed BufferGeometry (fan-triangulated faces) + one LineSegments
  object; positions are recomputed on the CPU each time t changes (cheap for ≤ a few hundred
  faces). Cut edges are red, hinges dark.
- The 2D view uses Canvas 2D (not WebGL); it shares the renderer with PNG export.
- State is mirrored into the URL hash, so a specific net is shareable/reproducible.
- "Reset all" (top of sidebar) restores `DEFAULTS` in `main.js` for every control, stops the
  animation (t = 0, speed/loop defaults), resets the camera and refits both views. "Default
  spike height" only resets the spike height of the current solid.
- "Find non-overlapping" tries consecutive seeds (seed+1 … seed+N) for the current method,
  in 30 ms slices to keep the UI responsive; it stops at the first overlap-free net or shows
  the best one. For steepest edge it switches c to "random".

## 4. Testing and correctness criteria

Run `node tests/run-tests.mjs` (or `npm test`). Currently **8182/8182 checks pass**. It checks:
- every catalogue entry: Euler characteristic 2, V/E/F counts, planar strictly convex faces,
  outward normals, all edges equal for uniform solids;
- stellations: number of distinct face planes (SSD 12, GSD 12, stella octangula 8) and tips
  forming a regular icosahedron / dodecahedron / cube;
- overlap primitives (edge-touching, vertex-touching, known area 0.375, orientation);
- for every solid × every method × 4 seeds: cut tree valid; unfolding reaches all faces;
  at t ∈ {0, 0.37, 1} edge lengths preserved and hinge endpoints coincide; t = 0 is the
  closed solid; t = 1 is planar with all faces the same side up;
- all edge unfoldings of Platonic solids are overlap-free (known theorem, Horiyama–Shoji),
  i.e. no false positives;
- exact overlap test vs. brute-force point sampling (no missed overlaps);
- steepest edge on convex solids equals the per-vertex steepest ascent;
- template: one tab per cut edge, every edge number used exactly twice, non-flagged tabs never
  overlap faces, ≤ 5 % tab conflicts on sample nets; fold types (cube all mountain; SSD 30
  valley + 60 mountain; cube with spike 0.5 = rhombic dodecahedron has 12 flat folds).

Browser smoke test (manual or headless Chrome via Playwright): load the page, no console
errors, switch solids/methods, drag the slider, play, search, export PNG/SVG, open the print
view, change scale (tiling), and print to PDF (Playwright `page.pdf` with `preferCSSPageSize`).

## 5. Running and deploying

- Use: open `index.html` (or `dist/polyhedral-unfoldings.html`) directly in a browser; no
  server needed. Serving over HTTP also works (`npx http-server -c-1 .`).
- Develop: `npm install` (esbuild), edit `js/`, `npm run build`, reload; `npm test`.
- Deploy: push to GitHub, Settings → Pages → "Deploy from a branch", `main` / root.
  `.nojekyll` is present. On a free GitHub plan the repo must be public for Pages.

## 6. Known limitations / open questions

- Only closed genus-0 surfaces with convex faces (overlap test assumes convex faces). No
  mesh import (OFF/OBJ) yet — owner was asked, not yet requested.
- Stellations are modelled by their visible surface as Kleetopes; the "spiked icosahedron"
  height (1.0 edge length) is an arbitrary default.
- Steepest edge on non-convex surfaces uses our own forest-joining extension (see §2).
- Ties in steepest edge (non-generic c, e.g. manual c = (0,0,1) on symmetric solids) are
  broken by edge order.
- Glue tabs are not checked against the page tiling (a tab may straddle two pages).
- Overlap is only checked for the final flat net, not for collisions during the animation.
- Other methods from Schlickenrieder's thesis (normal order, rightmost ascending edge,
  shortest paths, …) are not implemented yet.

## 7. Development plan

Done: everything in §1, test suite, headless browser smoke test.
Next / ideas: publish to GitHub Pages (awaiting repo access); more thesis methods; mesh import;
click a face to set the base face; collision check during animation.
