/*
 * News Skimmer: the drawings. Every function returns an SVG/HTML string built from numbers and
 * escaped text; colours live in panel.css.
 */
(function (root) {
  'use strict';

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const f1 = n => Math.round(n * 10) / 10;
  const signed = n => (n > 0 ? '+' : n < 0 ? '\u2212' : '') + Math.abs(n);

  // Line icons on a 24 grid, one style throughout.
  const ICONS = {
    news: 'M5 4h11v14a2 2 0 0 0 2 2H6a2 2 0 0 1-2-2V5a1 1 0 0 1 1-1zM16 9h4v9a2 2 0 0 1-4 0M8 8.5h4.5M8 12h4.5M8 15.5h4.5',
    refresh: 'M20 11a8 8 0 0 0-14.3-4L4 9M4 4.5V9h4.5M4 13a8 8 0 0 0 14.3 4L20 15M20 19.5V15h-4.5',
    search: 'M11 4.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM16 16l4 4',
    expand: 'M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7',
    sliders: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM9 15a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
    case: 'M5 8h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1zM9 8V6a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M4 13h16',
    up: 'M4 17l6-6 4 4 6-8M15 7h5v5',
    down: 'M4 7l6 6 4-4 6 8M15 17h5v-5',
    globe: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM4 12h16M12 4c2.6 2.4 3.6 5 3.6 8s-1 5.6-3.6 8c-2.6-2.4-3.6-5-3.6-8s1-5.6 3.6-8z',
    clock: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8v4l3 2',
    layers: 'M12 4l8 4-8 4-8-4zM4 12l8 4 8-4M4 16l8 4 8-4',
    book: 'M12 6.500C10 5 7 4.5 4 5v13c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.500V5c-3-.5-6 0-8 1.500zM12 6.500v13',
    out: 'M8 16L17 7M9.5 7H17v7.5',
  };
  const ico = name => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;

  /*
   * Three-quarter gauge. `share` is how much of the arc is filled, 0 to 100. For a tone the arc
   * shows how strong it is, and the colour and sign show which way.
   */
  const ARC = 'M 21.7 78.3 A 40 40 0 1 1 78.3 78.3';
  function gauge(o) {
    const size = o.size || 132, v = Math.max(o.share > 0 ? 1.5 : 0, Math.min(100, o.share));
    return `<span class="gauge ${o.cls || ''}" style="width:${size}px;height:${f1(size * 0.9)}px"><svg viewBox="4 4 92 83" aria-hidden="true"><path class="track" d="${ARC}"/>${v ? `<path class="fill" d="${ARC}" pathLength="100" stroke-dasharray="${f1(v)} 200"/>` : ''}</svg>
      <span class="gauge-mid"><strong>${esc(o.value)}</strong>${esc(o.caption || '')}</span></span>`;
  }
  const toneGauge = (net, o) => gauge({ value: signed(net), share: Math.abs(net), cls: net >= 10 ? 'pos' : net <= -10 ? 'neg' : '', ...o });

  // Small bar growing left or right from zero, for table rows.
  function scorebar(net) {
    const w = Math.max(1.5, Math.abs(net) / 100 * 27);
    return `<span class="scorebar"><svg viewBox="0 0 56 6" width="56" height="6" aria-hidden="true"><rect width="56" height="6" rx="3" fill="#82a5ff1f"/>${net ? `<rect class="${net > 0 ? 'fp' : 'fn'}" x="${f1(net > 0 ? 28 : 28 - w)}" width="${f1(w)}" height="6" rx="3"/>` : ''}<path d="M28-1v8" stroke="#82a5ff66"/></svg><span class="v ${net > 0 ? 'up' : net < 0 ? 'down' : ''}">${signed(net)}</span></span>`;
  }

  // One thin bar per story, oldest to newest: up is positive, down is negative.
  function strip(items, opts) {
    const o = Object.assign({ h: 30, bar: 6, gap: 3, slots: 12 }, opts);
    const w = o.slots * (o.bar + o.gap) - o.gap, mid = o.h / 2;
    let s = `<line class="axis" x1="0" x2="${w}" y1="${mid}" y2="${mid}"/>`;
    items.forEach((it, i) => {
      const x = i * (o.bar + o.gap);
      const h = Math.max(2.5, Math.abs(it.s) / 100 * (mid - 2));
      const cls = it.l === 'pos' ? 'fp' : it.l === 'neg' ? 'fn' : 'fu';
      s += cls === 'fu' ? `<rect class="fu" x="${x}" y="${mid - 1.5}" width="${o.bar}" height="3" rx="1"/>`
        : `<rect class="${cls}" x="${x}" y="${f1(it.s > 0 ? mid - 1 - h : mid + 1)}" width="${o.bar}" height="${f1(h)}" rx="1.5"/>`;
    });
    return `<svg class="strip" viewBox="0 0 ${w} ${o.h}" width="${w}" height="${o.h}" aria-hidden="true">${s}</svg>`;
  }

  // Monotone cubic: smooth, but never bulges past the real values.
  function curve(p) {
    const n = p.length;
    if (n < 2) return '';
    const d = [], m = [];
    for (let i = 0; i < n - 1; i++) d.push((p[i + 1][1] - p[i][1]) / (p[i + 1][0] - p[i][0]));
    m[0] = d[0]; m[n - 1] = d[n - 2];
    for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]);
    let s = `M${f1(p[0][0])},${f1(p[0][1])}`;
    for (let i = 0; i < n - 1; i++) {
      const h = (p[i + 1][0] - p[i][0]) / 3;
      s += `C${f1(p[i][0] + h)},${f1(p[i][1] + m[i] * h)} ${f1(p[i + 1][0] - h)},${f1(p[i + 1][1] - m[i + 1] * h)} ${f1(p[i + 1][0])},${f1(p[i + 1][1])}`;
    }
    return s;
  }

  function capBar(x, y, w, h, up) { // rounded at the data end, square at the zero line
    const r = Math.min(4, w / 2, h);
    return up
      ? `M${f1(x)},${f1(y + h)}V${f1(y + r)}Q${f1(x)},${f1(y)} ${f1(x + r)},${f1(y)}H${f1(x + w - r)}Q${f1(x + w)},${f1(y)} ${f1(x + w)},${f1(y + r)}V${f1(y + h)}Z`
      : `M${f1(x)},${f1(y)}V${f1(y + h - r)}Q${f1(x)},${f1(y + h)} ${f1(x + r)},${f1(y + h)}H${f1(x + w - r)}Q${f1(x + w)},${f1(y + h)} ${f1(x + w)},${f1(y + h - r)}V${f1(y)}Z`;
  }

  /*
   * News flow. Positive stories rise from the zero line, negative ones hang below it, and
   * the line is their difference. All three are story counts, so there is one axis.
   */
  function flow(data, width, height) {
    const B = data.buckets, W = Math.max(260, Math.round(width)), H = height || 190;
    const L = 26, R = 30, T = 12, X = 22;
    const up = Math.max(1, ...B.map(b => b.pos)), down = Math.max(1, ...B.map(b => b.neg));
    const ph = H - T - X, y = v => T + (up - v) / (up + down) * ph;
    const step = (W - L - R) / B.length, bw = Math.min(24, step * 0.56);
    const cx = i => L + step * (i + 0.5);
    const every = Math.ceil(B.length / Math.max(2, Math.floor((W - L - R) / 58)));

    const ticks = [...new Set([up, 0, -down])];
    let s = ticks.map(v => `<line class="${v ? 'grid' : 'zero'}" x1="${L}" x2="${W - R}" y1="${f1(y(v))}" y2="${f1(y(v))}"/><text class="tick" x="${L - 8}" y="${f1(y(v) + 3.5)}" text-anchor="end">${Math.abs(v)}</text>`).join('');
    s += B.map((b, i) => {
      let g = `<g class="slot" tabindex="0" role="img" aria-label="${esc(b.long)}: ${b.pos} positive, ${b.neg} negative, ${b.neu} neutral" data-tip="${esc(b.long)}\n${b.pos} positive\n${b.neg} negative\n${b.neu} neutral\nNet ${signed(b.net)}"><rect class="hit" x="${f1(L + step * i)}" y="${T}" width="${f1(step)}" height="${ph}"/>`;
      if (b.pos) g += `<path class="fp" d="${capBar(cx(i) - bw / 2, y(b.pos), bw, y(0) - y(b.pos) - 1, true)}"/>`;
      if (b.neg) g += `<path class="fn" d="${capBar(cx(i) - bw / 2, y(0) + 1, bw, y(-b.neg) - y(0) - 1, false)}"/>`;
      return g + '</g>';
    }).join('');
    s += B.map((b, i) => ((B.length - 1 - i) % every ? '' : `<text class="tick" x="${f1(cx(i))}" y="${H - 6}" text-anchor="middle">${esc(b.label)}</text>`)).join('');
    const pts = B.map((b, i) => [cx(i), y(b.net)]);
    const path = curve(pts), last = pts[pts.length - 1];
    s += `<g class="line"><path class="glow" d="${path}"/><path class="netline" d="${path}"/><circle class="end" cx="${f1(last[0])}" cy="${f1(last[1])}" r="4.5"/><text class="endlab" x="${W - R + 5}" y="${f1(last[1] + 4)}">${signed(B[B.length - 1].net)}</text></g>`;
    return `<svg class="flow" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${s}</svg>`;
  }

  const api = { ico, gauge, toneGauge, scorebar, strip, flow, curve, esc };
  root.TRCharts = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
