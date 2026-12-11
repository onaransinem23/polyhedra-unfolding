# Polyhedral Unfoldings

Interactive visualiser for edge unfoldings (nets) of polyhedra, including spiked / stellated
polyhedra. Pick a solid, generate a cut-tree / keep-tree by BFS, DFS or steepest edge, watch
it unfold in 3D (trackball camera, play button and slider), inspect the 2D net with
overlapping faces highlighted, and export the net as PNG or SVG.

Static site: plain HTML/CSS/JS + Three.js (vendored). Serve the folder with any static server
(`npx http-server .`) or GitHub Pages. Tests: `node tests/run-tests.mjs`.

See [PROJECT.md](PROJECT.md) for the mathematics, architecture and development notes.
