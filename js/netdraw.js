// Rendering of the planar net. A backend-independent list of primitives is built once
// (buildPrimitives) and rendered either to a Canvas 2D context (screen view, PNG) or to SVG
// (vector export and the print view).
//
// net: { polys, faceEdges, isCut, edgeFold, faceColors, overlaps, outerSide,
//        options: { labels, colors, tabs, edgeNumbers, showOverlaps } }
//
// Widths and dash lengths are in abstract "line units": 1 unit = 1 CSS px on screen and
// LINE_UNIT_MM millimetres on paper. Text sizes are in net (geometry) units.
import { computeTemplate } from './template.js';

export const LINE_UNIT_MM = 0.22;

export const STYLE = {
  cut: '#1d1d1f', fold: '#55555c', overlapFill: 'rgba(214,40,40,0.55)', overlapStroke: '#d62828',
  cutTree: '#d62828', keepTree: '#1f5fd6',
  tabFill: '#ececec', tabConflict: '#e07a00', text: '#1d1d1f', edgeText: '#3a3a40',
  cutWidth: 1.6, foldWidth: 1.0,
  dash: { mountain: [6, 4], valley: [7, 3, 1.5, 3], flat: [1, 4] },
};

const rgb = (c) => `rgb(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)})`;

export function bounds(polys) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of polys) for (const [x, y] of p) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}

function centroid(poly) {
  let x = 0, y = 0;
  for (const p of poly) { x += p[0]; y += p[1]; }
  return [x / poly.length, y / poly.length];
}

/** Fold type as it appears on the drawn side: mountain/valley swap when viewing the inner side. */
function foldSeen(net, e) {
  const f = net.edgeFold ? net.edgeFold[e] : 'mountain';
  if (net.outerSide || f === 'flat') return f;
  return f === 'mountain' ? 'valley' : 'mountain';
}

/** Readable text angle along a segment (never upside down). */
function textAngle(a, b) {
  let t = Math.atan2(b[1] - a[1], b[0] - a[0]);
  if (t > Math.PI / 2) t -= Math.PI; else if (t <= -Math.PI / 2) t += Math.PI;
  return t;
}

export function buildPrimitives(net, hoverFace = -1) {
  const o = net.options;
  const prims = [];
  if ((o.tabs || o.edgeNumbers) && !net._template) net._template = computeTemplate(net); // cached per net
  const tmpl = o.tabs || o.edgeNumbers ? net._template : null;
  const meanEdge = tmpl ? tmpl.meanEdge : null;

  // glue tabs (under the faces' outlines)
  if (o.tabs) {
    for (const t of tmpl.tabs) {
      prims.push({ type: 'poly', pts: t.poly, fill: STYLE.tabFill, stroke: t.conflict ? STYLE.tabConflict : STYLE.cut, width: STYLE.cutWidth });
      if (o.edgeNumbers) {
        const c = centroid(t.poly);
        const L = Math.hypot(t.poly[1][0] - t.poly[0][0], t.poly[1][1] - t.poly[0][1]);
        prims.push({ type: 'text', at: c, text: String(t.label), size: Math.min(0.09 * meanEdge, 0.22 * L), angle: textAngle(t.poly[0], t.poly[1]), fill: STYLE.edgeText });
      }
    }
  }
  // faces
  net.polys.forEach((poly, fi) => {
    const fill = fi === hoverFace ? '#ffd400' : o.colors === false ? '#ffffff' : rgb(net.faceColors[fi]);
    prims.push({ type: 'poly', pts: poly, fill });
  });
  if (o.showOverlaps && net.overlaps) for (const [, , , inter] of net.overlaps.pairs) prims.push({ type: 'poly', pts: inter, fill: STYLE.overlapFill });

  // edges: fold lines once per hinge, cut lines for every boundary copy without a tab
  const tabbed = new Set(o.tabs ? tmpl.tabs.map((t) => `${t.face}:${t.side}`) : []);
  const seen = new Set();
  net.polys.forEach((poly, fi) => poly.forEach((a, i) => {
    const e = net.faceEdges[fi][i];
    const b = poly[(i + 1) % poly.length];
    if (net.isCut[e]) {
      if (tabbed.has(`${fi}:${i}`)) {
        // edge between face and its tab is a (valley, seen from the printed side) fold
        prims.push({ type: 'line', a, b, stroke: STYLE.fold, width: STYLE.foldWidth, dash: STYLE.dash.valley });
      } else prims.push({ type: 'line', a, b, stroke: STYLE.cut, width: STYLE.cutWidth });
    } else if (!seen.has(e)) {
      seen.add(e);
      const f = foldSeen(net, e);
      prims.push({ type: 'line', a, b, stroke: STYLE.fold, width: STYLE.foldWidth * (f === 'flat' ? 0.8 : 1), dash: STYLE.dash[f] });
    }
  }));
  if (o.showOverlaps && net.overlaps) for (const fi of net.overlaps.faces) prims.push({ type: 'poly', pts: net.polys[fi], stroke: STYLE.overlapStroke, width: 2 });
  if (net.tree) prims.push(...treePrimitives(net));

  // edge-matching numbers inside the face along both copies of every cut edge
  if (o.edgeNumbers) {
    for (const s of tmpl.sides) {
      const L = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]);
      const size = Math.min(0.09 * meanEdge, 0.22 * L);
      const m = [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2];
      const c = centroid(net.polys[s.face]);
      const dc = Math.hypot(c[0] - m[0], c[1] - m[1]) || 1;
      const off = Math.min(size * 0.9, dc * 0.45);
      prims.push({ type: 'text', at: [m[0] + ((c[0] - m[0]) / dc) * off, m[1] + ((c[1] - m[1]) / dc) * off], text: String(s.label), size, angle: textAngle(s.a, s.b), fill: STYLE.edgeText });
    }
  }
  // face numbers
  if (o.labels) {
    net.polys.forEach((poly, fi) => {
      const b = bounds([poly]);
      prims.push({ type: 'text', at: centroid(poly), text: String(fi), size: Math.min(b.w, b.h) * 0.2, angle: 0, fill: STYLE.text, bold: true });
    });
  }
  return { prims, tabs: tmpl ? tmpl.tabs : [], bounds: bounds([...net.polys, ...(o.tabs ? tmpl.tabs.map((t) => t.poly) : [])]) };
}

/**
 * Tree overlay. net.tree = { mode: 'cut' | 'keep' | 'both', parent, parentEdge, rootFace,
 * rootVertex (or -1), faceVerts (mesh.faces) }.
 * Cut-tree: in the net every cut edge lies on the outline (twice), so it is drawn as a thick
 * red outline, with all copies of the root vertex marked. Keep-tree: polyline from each face's
 * centroid through the midpoint of its hinge to the parent's centroid; root face marked.
 */
function treePrimitives(net) {
  const t = net.tree, out = [];
  if (t.mode === 'cut' || t.mode === 'both') {
    net.polys.forEach((poly, fi) => poly.forEach((a, i) => {
      if (net.isCut[net.faceEdges[fi][i]]) out.push({ type: 'line', a, b: poly[(i + 1) % poly.length], stroke: STYLE.cutTree, width: 3.2 });
    }));
    if (t.rootVertex >= 0) {
      t.faceVerts.forEach((fv, fi) => { const k = fv.indexOf(t.rootVertex); if (k >= 0) out.push({ type: 'circle', at: net.polys[fi][k], r: 5, fill: STYLE.cutTree }); });
    }
  }
  if (t.mode === 'keep' || t.mode === 'both') {
    net.polys.forEach((poly, g) => {
      const f = t.parent[g];
      if (f < 0) return;
      const i = net.faceEdges[g].indexOf(t.parentEdge[g]);
      const m = [(poly[i][0] + poly[(i + 1) % poly.length][0]) / 2, (poly[i][1] + poly[(i + 1) % poly.length][1]) / 2];
      out.push({ type: 'line', a: centroid(poly), b: m, stroke: STYLE.keepTree, width: 2.6 });
      out.push({ type: 'line', a: m, b: centroid(net.polys[f]), stroke: STYLE.keepTree, width: 2.6 });
    });
    net.polys.forEach((poly) => out.push({ type: 'circle', at: centroid(poly), r: 2.6, fill: STYLE.keepTree }));
    out.push({ type: 'circle', at: centroid(net.polys[t.rootFace]), r: 6, fill: STYLE.keepTree, stroke: '#fff', width: 1.5 });
  }
  return out;
}

// ---------------------------------------------------------------- canvas backend

/** Draw with mapping (x, y) -> (x * s + ox, y * s + oy); lineScale multiplies line units. */
export function drawPrimitives(ctx, prims, s, ox, oy, lineScale = 1) {
  const T = ([x, y]) => [x * s + ox, y * s + oy];
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const p of prims) {
    if (p.type === 'poly') {
      ctx.beginPath();
      p.pts.forEach((q, i) => { const [X, Y] = T(q); i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y); });
      ctx.closePath();
      if (p.fill) { ctx.fillStyle = p.fill; ctx.fill(); }
      if (p.stroke) { ctx.setLineDash([]); ctx.strokeStyle = p.stroke; ctx.lineWidth = p.width * lineScale; ctx.stroke(); }
    } else if (p.type === 'line') {
      const [ax, ay] = T(p.a), [bx, by] = T(p.b);
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by);
      ctx.setLineDash(p.dash ? p.dash.map((d) => d * lineScale) : []);
      ctx.strokeStyle = p.stroke; ctx.lineWidth = p.width * lineScale; ctx.stroke();
    } else if (p.type === 'circle') {
      const [X, Y] = T(p.at);
      ctx.beginPath(); ctx.arc(X, Y, p.r * lineScale, 0, 2 * Math.PI);
      ctx.fillStyle = p.fill; ctx.fill();
      if (p.stroke) { ctx.setLineDash([]); ctx.strokeStyle = p.stroke; ctx.lineWidth = p.width * lineScale; ctx.stroke(); }
    } else if (p.type === 'text') {
      const px = p.size * s;
      if (px < 4) continue;
      const [X, Y] = T(p.at);
      ctx.save();
      ctx.translate(X, Y); ctx.rotate(p.angle);
      ctx.font = `${p.bold ? '600 ' : ''}${px}px system-ui, sans-serif`;
      ctx.fillStyle = p.fill; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(p.text, 0, 0);
      ctx.restore();
    }
  }
  ctx.setLineDash([]);
}

export function drawNet(ctx, net, s, ox, oy, hoverFace = -1, lineScale = 1) {
  drawPrimitives(ctx, buildPrimitives(net, hoverFace).prims, s, ox, oy, lineScale);
}

/** Render to an offscreen canvas whose longer side is `size` pixels. */
export function netToCanvas(net, size = 3000, background = '#ffffff') {
  const { prims, bounds: b } = buildPrimitives(net);
  const margin = size * 0.03;
  const s = (size - 2 * margin) / Math.max(b.w, b.h, 1e-9);
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(b.w * s + 2 * margin);
  canvas.height = Math.ceil(b.h * s + 2 * margin);
  const ctx = canvas.getContext('2d');
  if (background) { ctx.fillStyle = background; ctx.fillRect(0, 0, canvas.width, canvas.height); }
  drawPrimitives(ctx, prims, s, margin - b.x0 * s, margin - b.y0 * s, size / 1000);
  return canvas;
}

// ---------------------------------------------------------------- SVG backend

const f4 = (x) => (Math.round(x * 1e4) / 1e4).toString();
function escapeXml(s) { return String(s).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c])); }

/**
 * SVG element body for primitives, with geometry mapped by (x, y) -> (x*k + dx, y*k + dy)
 * into millimetres; line units are LINE_UNIT_MM mm.
 */
export function primitivesToSVG(prims, k, dx, dy) {
  const X = (p) => f4(p[0] * k + dx), Y = (p) => f4(p[1] * k + dy);
  const u = LINE_UNIT_MM;
  const out = [];
  for (const p of prims) {
    if (p.type === 'poly') {
      const attrs = [`points="${p.pts.map((q) => `${X(q)},${Y(q)}`).join(' ')}"`, `fill="${p.fill || 'none'}"`];
      if (p.stroke) attrs.push(`stroke="${p.stroke}" stroke-width="${f4(p.width * u)}" stroke-linejoin="round"`);
      out.push(`<polygon ${attrs.join(' ')}/>`);
    } else if (p.type === 'line') {
      const dash = p.dash ? ` stroke-dasharray="${p.dash.map((d) => f4(d * u)).join(' ')}"` : '';
      out.push(`<line x1="${X(p.a)}" y1="${Y(p.a)}" x2="${X(p.b)}" y2="${Y(p.b)}" stroke="${p.stroke}" stroke-width="${f4(p.width * u)}" stroke-linecap="round"${dash}/>`);
    } else if (p.type === 'circle') {
      out.push(`<circle cx="${X(p.at)}" cy="${Y(p.at)}" r="${f4(p.r * u)}" fill="${p.fill}"${p.stroke ? ` stroke="${p.stroke}" stroke-width="${f4(p.width * u)}"` : ''}/>`);
    } else if (p.type === 'text') {
      const deg = (p.angle * 180) / Math.PI;
      out.push(`<text x="${X(p.at)}" y="${Y(p.at)}" font-size="${f4(p.size * k)}"${p.bold ? ' font-weight="600"' : ''} fill="${p.fill}" text-anchor="middle" dominant-baseline="central"${deg ? ` transform="rotate(${f4(deg)} ${X(p.at)} ${Y(p.at)})"` : ''}>${escapeXml(p.text)}</text>`);
    }
  }
  return out.join('\n');
}

/** Stand-alone SVG of the whole net. mmPerUnit: physical scale (default: longer side 180 mm). */
export function netToSVG(net, title = 'net', mmPerUnit = null) {
  const { prims, bounds: b } = buildPrimitives(net);
  const k = mmPerUnit || 180 / Math.max(b.w, b.h, 1e-9);
  const m = 5;
  const W = b.w * k + 2 * m, H = b.h * k + 2 * m;
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f4(W)} ${f4(H)}" width="${f4(W)}mm" height="${f4(H)}mm" font-family="Helvetica, Arial, sans-serif">`,
    `<title>${escapeXml(title)}</title>`,
    primitivesToSVG(prims, k, m - b.x0 * k, m - b.y0 * k),
    `</svg>`,
  ].join('\n');
}
