// Print view: lays the papercraft template out on physical pages (A4 / Letter) at a chosen
// scale, tiles across several pages when needed, and prints via the browser (which also
// offers "Save as PDF").
import { buildPrimitives, primitivesToSVG, LINE_UNIT_MM, STYLE } from './netdraw.js';

const PAPERS = { a4: [210, 297], letter: [215.9, 279.4], a3: [297, 420], tabloid: [279.4, 431.8] };
const MARGIN = 10;      // mm, printable margin on each side
const FOOTER = 12;      // mm reserved at the bottom of each page for legend / page number

export class PrintView {
  /** getNet(outerSide, options) -> net ; info() -> { title, overlaps } */
  constructor(root, getNet, info) {
    this.root = root;
    this.getNet = getNet;
    this.info = info;
    this.opts = { paper: 'a4', orientation: 'auto', mode: 'fit', edgeMM: 30, colors: true, labels: true, tabs: true, edgeNumbers: true, outerSide: true };
    root.innerHTML = `
      <div class="pv-bar">
        <b>Print template</b>
        <label>Paper <select data-k="paper"><option value="a4">A4</option><option value="letter">US Letter</option><option value="a3">A3</option><option value="tabloid">Tabloid</option></select></label>
        <label>Orientation <select data-k="orientation"><option value="auto">auto</option><option value="portrait">portrait</option><option value="landscape">landscape</option></select></label>
        <label>Scale <select data-k="mode"><option value="fit">fit to one page</option><option value="edge">mean edge length (mm)</option></select></label>
        <input data-k="edgeMM" type="number" min="3" max="300" step="1" class="num">
        <label><input type="checkbox" data-k="colors"> colours</label>
        <label><input type="checkbox" data-k="labels"> face numbers</label>
        <label><input type="checkbox" data-k="tabs"> glue tabs</label>
        <label><input type="checkbox" data-k="edgeNumbers"> edge numbers</label>
        <label title="Print the outer surface, so colours and numbers end up on the outside of the model"><input type="checkbox" data-k="outerSide"> outer side</label>
        <span class="pv-spacer"></span>
        <button data-act="print">Print / Save as PDF</button>
        <button data-act="close">Close</button>
      </div>
      <div class="pv-note"></div>
      <div class="pv-pages"></div>`;
    for (const el of root.querySelectorAll('[data-k]')) {
      const k = el.dataset.k;
      if (el.type === 'checkbox') el.checked = this.opts[k]; else el.value = this.opts[k];
      el.addEventListener('change', () => {
        this.opts[k] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? Number(el.value) : el.value;
        if (k === 'edgeMM') { this.opts.mode = 'edge'; root.querySelector('[data-k=mode]').value = 'edge'; }
        this.render();
      });
    }
    root.querySelector('[data-act=print]').addEventListener('click', () => window.print());
    root.querySelector('[data-act=close]').addEventListener('click', () => this.close());
    this.pageStyle = document.createElement('style');
    document.head.appendChild(this.pageStyle);
  }

  open() { this.root.hidden = false; document.body.classList.add('printing'); this.render(); }
  close() { this.root.hidden = true; document.body.classList.remove('printing'); }

  render() {
    const o = this.opts;
    const net = this.getNet(o.outerSide, { colors: o.colors, labels: o.labels, tabs: o.tabs, edgeNumbers: o.edgeNumbers, showOverlaps: false });
    const { prims, bounds: b } = buildPrimitives(net);
    let meanEdge = 0, cnt = 0;
    for (const p of net.polys) for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; meanEdge += Math.hypot(q[0] - p[i][0], q[1] - p[i][1]); cnt++; }
    meanEdge /= cnt;

    let [pw, ph] = PAPERS[o.paper];
    const landscape = o.orientation === 'landscape' || (o.orientation === 'auto' && b.w > b.h);
    if (landscape) [pw, ph] = [ph, pw];
    const aw = pw - 2 * MARGIN, ah = ph - 2 * MARGIN - FOOTER;
    const k = o.mode === 'fit' ? Math.min(aw / b.w, ah / b.h) : o.edgeMM / meanEdge;
    const W = b.w * k, H = b.h * k;
    const cols = Math.max(1, Math.ceil(W / aw - 1e-9)), rows = Math.max(1, Math.ceil(H / ah - 1e-9));
    // centre the drawing within the tiled area
    const offX = (cols * aw - W) / 2, offY = (rows * ah - H) / 2;
    const { title, overlaps } = this.info();

    this.pageStyle.textContent = `@page { size: ${pw}mm ${ph}mm; margin: 0; }`;
    const pages = [];
    const body = primitivesToSVG(prims, k, offX - b.x0 * k, offY - b.y0 * k);
    const u = LINE_UNIT_MM;
    const legendY = ph - MARGIN - FOOTER + 4.5;
    const titleY = ph - MARGIN - 2;
    const legend = (x) => {
      const items = [['cut', STYLE.cut, null, STYLE.cutWidth], ['mountain fold', STYLE.fold, STYLE.dash.mountain, STYLE.foldWidth], ['valley fold', STYLE.fold, STYLE.dash.valley, STYLE.foldWidth], ['no fold (flat)', STYLE.fold, STYLE.dash.flat, STYLE.foldWidth * 0.8]];
      let cx = x;
      return items.map(([name, col, dash, w]) => {
        const s = `<line x1="${cx}" y1="${legendY}" x2="${cx + 10}" y2="${legendY}" stroke="${col}" stroke-width="${w * u}"${dash ? ` stroke-dasharray="${dash.map((d) => d * u).join(' ')}"` : ''}/><text x="${cx + 12}" y="${legendY}" font-size="2.8" dominant-baseline="central">${name}</text>`;
        cx += 14 + name.length * 1.45 + 4;
        return s;
      }).join('');
    };
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const clipId = `pvclip${r}_${c}`;
        const tile = cols * rows > 1 ? ` · page ${r * cols + c + 1}/${cols * rows} (row ${r + 1}, column ${c + 1})` : '';
        const scaleNote = `mean edge ${(meanEdge * k).toFixed(1)} mm`;
        pages.push(`<svg class="pv-page" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${pw} ${ph}" width="${pw}mm" height="${ph}mm" font-family="Helvetica, Arial, sans-serif">
          <rect width="${pw}" height="${ph}" fill="#fff"/>
          <clipPath id="${clipId}"><rect x="${MARGIN}" y="${MARGIN}" width="${aw}" height="${ah}"/></clipPath>
          <g clip-path="url(#${clipId})"><g transform="translate(${MARGIN - c * aw} ${MARGIN - r * ah})">${body}</g></g>
          ${cols * rows > 1 ? `<rect x="${MARGIN}" y="${MARGIN}" width="${aw}" height="${ah}" fill="none" stroke="#999" stroke-width="0.15" stroke-dasharray="1 1"/>` : ''}
          ${legend(MARGIN)}
          <text x="${MARGIN}" y="${titleY}" font-size="2.8" dominant-baseline="central" fill="#555">${title} · ${scaleNote}${tile}</text>
        </svg>`);
      }
    }
    this.root.querySelector('.pv-pages').innerHTML = pages.join('\n');
    const notes = [];
    if (cols * rows > 1) notes.push(`The template spans ${cols * rows} pages; cut along the dotted page frames and tape the pages together edge to edge.`);
    if (overlaps > 0) notes.push(`<span class="bad">This net has ${overlaps} overlapping face pair(s), so it cannot be cut from one sheet. Use "Find non-overlapping" first.</span>`);
    const conflicts = prims.filter((p) => p.type === 'poly' && p.stroke === STYLE.tabConflict).length;
    if (conflicts) notes.push(`${conflicts} glue tab(s) could not be placed without overlapping and are outlined in orange; trim them as needed.`);
    notes.push('Fold all fold lines with the printed side out: mountain folds point towards you, valley folds away. Glue each tab under the edge with the same number.');
    this.root.querySelector('.pv-note').innerHTML = notes.join('<br>');
  }
}
