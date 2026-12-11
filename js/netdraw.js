// Drawing of the planar net: shared by the interactive 2D view (canvas), PNG and SVG export.
//
// netData: { polys: [[[x,y],...]], faceEdges, isCut, faceColors: [[r,g,b]], overlaps: {pairs, faces},
//            options: { labels, showOverlaps } }

export const STYLE = {
  cut: '#1d1d1f', hinge: '#7a7a80', overlapFill: 'rgba(214,40,40,0.55)', overlapStroke: '#d62828',
  label: '#1d1d1f', cutWidth: 1.6, hingeWidth: 0.9, dash: [5, 4],
};

const rgb = (c, a = 1) => `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${a})`;

export function bounds(polys) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of polys) for (const [x, y] of p) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}

/** Each undirected net edge once: cut edges as boundary, hinges as fold lines. */
function netEdges(net) {
  const segs = [];
  const seen = new Set();
  net.polys.forEach((poly, fi) => poly.forEach((p, i) => {
    const e = net.faceEdges[fi][i];
    const cut = net.isCut[e];
    if (!cut) { if (seen.has(e)) return; seen.add(e); }
    segs.push({ a: p, b: poly[(i + 1) % poly.length], cut });
  }));
  return segs;
}

function faceCentroid(poly) {
  let x = 0, y = 0;
  for (const p of poly) { x += p[0]; y += p[1]; }
  return [x / poly.length, y / poly.length];
}

/** Draw onto a 2D canvas context with mapping (x, y) -> (x * s + ox, y * s + oy). */
export function drawNet(ctx, net, s, ox, oy, hoverFace = -1, lineScale = 1) {
  const T = ([x, y]) => [x * s + ox, y * s + oy];
  const path = (poly) => { ctx.beginPath(); poly.forEach((p, i) => { const [X, Y] = T(p); i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y); }); ctx.closePath(); };
  const showOv = net.options.showOverlaps;
  net.polys.forEach((poly, fi) => {
    path(poly);
    ctx.fillStyle = fi === hoverFace ? '#ffd400' : rgb(net.faceColors[fi], 0.9);
    ctx.fill();
  });
  if (showOv) {
    ctx.fillStyle = STYLE.overlapFill;
    for (const [, , , inter] of net.overlaps.pairs) { path(inter); ctx.fill(); }
  }
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const segs = netEdges(net);
  for (const pass of [false, true]) {
    ctx.beginPath();
    for (const g of segs) {
      if (g.cut !== pass) continue;
      const [ax, ay] = T(g.a), [bx, by] = T(g.b);
      ctx.moveTo(ax, ay); ctx.lineTo(bx, by);
    }
    ctx.setLineDash(pass ? [] : STYLE.dash.map((d) => d * lineScale));
    ctx.strokeStyle = pass ? STYLE.cut : STYLE.hinge;
    ctx.lineWidth = (pass ? STYLE.cutWidth : STYLE.hingeWidth) * lineScale;
    ctx.stroke();
  }
  ctx.setLineDash([]);
  if (showOv) {
    ctx.strokeStyle = STYLE.overlapStroke;
    ctx.lineWidth = 2 * lineScale;
    for (const fi of net.overlaps.faces) { path(net.polys[fi]); ctx.stroke(); }
  }
  if (net.options.labels) {
    ctx.fillStyle = STYLE.label;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    net.polys.forEach((poly, fi) => {
      const b = bounds([poly]);
      const size = Math.max(7 * lineScale, Math.min(14 * lineScale, Math.min(b.w, b.h) * s * 0.35));
      ctx.font = `${size}px system-ui, sans-serif`;
      const [X, Y] = T(faceCentroid(poly));
      ctx.fillText(String(fi), X, Y);
    });
  }
}

export function netToSVG(net, title = 'net') {
  const b = bounds(net.polys);
  const S = 100 / Math.max(b.w, b.h, 1e-9); // net fits a 100-unit box (scales freely as vector art)
  const m = 4;
  const W = b.w * S + 2 * m, H = b.h * S + 2 * m;
  const X = (p) => ((p[0] - b.x0) * S + m).toFixed(4);
  const Y = (p) => ((p[1] - b.y0) * S + m).toFixed(4);
  const pts = (poly) => poly.map((p) => `${X(p)},${Y(p)}`).join(' ');
  const hex = (c) => '#' + c.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
  const lw = 0.25;
  const out = [];
  out.push(`<?xml version="1.0" encoding="UTF-8"?>`);
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W.toFixed(3)} ${H.toFixed(3)}" width="${(W * 2).toFixed(1)}mm" height="${(H * 2).toFixed(1)}mm">`);
  out.push(`<title>${escapeXml(title)}</title>`);
  out.push(`<g id="faces" stroke="none">`);
  net.polys.forEach((poly, fi) => out.push(`<polygon data-face="${fi}" points="${pts(poly)}" fill="${hex(net.faceColors[fi])}"/>`));
  out.push(`</g>`);
  if (net.options.showOverlaps && net.overlaps.pairs.length) {
    out.push(`<g id="overlaps" fill="${STYLE.overlapStroke}" fill-opacity="0.55" stroke="none">`);
    for (const [i, j, , inter] of net.overlaps.pairs) out.push(`<polygon data-faces="${i},${j}" points="${pts(inter)}"/>`);
    out.push(`</g>`);
  }
  const segs = netEdges(net);
  const line = (g) => `<line x1="${X(g.a)}" y1="${Y(g.a)}" x2="${X(g.b)}" y2="${Y(g.b)}"/>`;
  out.push(`<g id="fold-lines" stroke="${STYLE.hinge}" stroke-width="${lw * 0.6}" stroke-dasharray="${lw * 3} ${lw * 2.5}" stroke-linecap="round">`);
  segs.filter((g) => !g.cut).forEach((g) => out.push(line(g)));
  out.push(`</g>`);
  out.push(`<g id="cut-lines" stroke="${STYLE.cut}" stroke-width="${lw}" stroke-linecap="round">`);
  segs.filter((g) => g.cut).forEach((g) => out.push(line(g)));
  out.push(`</g>`);
  if (net.options.labels) {
    out.push(`<g id="labels" font-family="sans-serif" text-anchor="middle" dominant-baseline="central" fill="${STYLE.label}">`);
    net.polys.forEach((poly, fi) => {
      const pb = bounds([poly]);
      const size = Math.min(Math.min(pb.w, pb.h) * S * 0.35, 4);
      const c = faceCentroid(poly);
      out.push(`<text x="${X(c)}" y="${Y(c)}" font-size="${size.toFixed(3)}">${fi}</text>`);
    });
    out.push(`</g>`);
  }
  out.push(`</svg>`);
  return out.join('\n');
}

function escapeXml(s) { return s.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c])); }

/** Render to an offscreen canvas whose longer side is `size` pixels; returns the canvas. */
export function netToCanvas(net, size = 3000, background = '#ffffff') {
  const b = bounds(net.polys);
  const margin = size * 0.03;
  const s = (size - 2 * margin) / Math.max(b.w, b.h, 1e-9);
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(b.w * s + 2 * margin);
  canvas.height = Math.ceil(b.h * s + 2 * margin);
  const ctx = canvas.getContext('2d');
  if (background) { ctx.fillStyle = background; ctx.fillRect(0, 0, canvas.width, canvas.height); }
  drawNet(ctx, net, s, margin - b.x0 * s, margin - b.y0 * s, -1, size / 1000);
  return canvas;
}
