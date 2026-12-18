/*
 * Two small chart types drawn on <canvas>, no chart library:
 *   LineChart  - values over time, with a crosshair + tooltip on hover or arrow keys
 *   Histogram  - how many creatures have each gene value, with a tooltip per bar
 */
(function () {
  "use strict";
  const Evo = (window.Evo = window.Evo || {});

  const FONT = '11px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  const FONT_BOLD = '600 11px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

  /** Size the canvas for the screen's pixel density and return a ready context. */
  function setupCanvas(canvas) {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(rect.width * dpr));
    const h = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w: rect.width, h: rect.height };
  }

  function niceStep(span, maxTicks) {
    const raw = span / Math.max(1, maxTicks);
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const n = raw / mag;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag;
  }

  const TIME_STEPS = [10, 15, 30, 60, 120, 180, 300, 600, 900, 1200, 1800, 3600, 7200, 14400];
  function timeStep(tMax, maxTicks) {
    for (const s of TIME_STEPS) if (tMax / s <= maxTicks) return s;
    return TIME_STEPS[TIME_STEPS.length - 1];
  }

  function fmtTime(s) {
    s = Math.max(0, Math.round(s));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = String(s % 60).padStart(2, "0");
    return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
  }

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  /** Dashed reference line in the secondary ink. */
  function refLine(ctx, t, x0, y0, x1, y1) {
    ctx.save();
    ctx.strokeStyle = t.ref;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    ctx.restore();
  }

  function placeTip(tip, box, x, y) {
    const bw = box.clientWidth;
    const tw = tip.offsetWidth;
    let left = x + 12;
    if (left + tw > bw) left = x - tw - 12;
    if (left < 0) left = 0;
    tip.style.left = left + "px";
    tip.style.top = Math.max(0, y) + "px";
  }

  // ---------------------------------------------------------------------------
  class LineChart {
    /**
     * opts: {
     *   name: "Population",
     *   series: [{ key, label, color: "series-7", fmt(v), area }],
     *   minYMax, fmtY(v),
     *   refs: [{ y, label }],          horizontal reference lines (e.g. 1x = normal)
     *   band: () => { key, label } | null   shaded mean +- spread for one series
     * }
     */
    constructor(box, opts) {
      this.box = box;
      this.canvas = box.querySelector("canvas");
      this.tip = box.querySelector(".tip");
      this.opts = opts;
      this.hist = null;
      this.markers = [];
      this.theme = null;
      this.hoverT = null;
      this.geom = null;
      this.live = el("span", "sr-only");
      this.live.setAttribute("aria-live", "polite");
      box.appendChild(this.live);
      box.setAttribute("aria-label", `${opts.name} chart. Use the left and right arrow keys to read the values.`);
      box.setAttribute("role", "group");

      box.addEventListener("pointermove", (e) => {
        if (!this.geom || !this.hist || !this.hist.length) return;
        const r = this.canvas.getBoundingClientRect();
        const g = this.geom;
        const tt = ((e.clientX - r.left - g.l) / g.pw) * g.tMax;
        this.hoverT = Math.max(0, Math.min(this.hist.t[this.hist.length - 1], tt));
        this.draw();
      });
      box.addEventListener("pointerleave", () => {
        if (document.activeElement !== box) this.clearHover();
      });
      box.addEventListener("focus", () => {
        if (this.hist && this.hist.length && this.hoverT == null) this.hoverT = this.hist.t[this.hist.length - 1];
        this.draw();
      });
      box.addEventListener("blur", () => this.clearHover());
      box.addEventListener("keydown", (e) => this.onKey(e));
    }

    clearHover() {
      this.hoverT = null;
      this.tip.hidden = true;
      this.draw();
    }

    onKey(e) {
      const H = this.hist;
      if (!H || !H.length) return;
      let i = this.indexAt(this.hoverT == null ? H.t[H.length - 1] : this.hoverT);
      const big = Math.max(1, Math.round(H.length / 20));
      if (e.key === "ArrowLeft") i -= e.shiftKey ? big : 1;
      else if (e.key === "ArrowRight") i += e.shiftKey ? big : 1;
      else if (e.key === "Home") i = 0;
      else if (e.key === "End") i = H.length - 1;
      else if (e.key === "Escape") return this.box.blur();
      else return;
      e.preventDefault();
      i = Math.max(0, Math.min(H.length - 1, i));
      this.hoverT = H.t[i];
      this.draw();
      this.live.textContent = this.describe(i);
    }

    describe(i) {
      const H = this.hist;
      const parts = this.opts.series.map((s) => `${s.label} ${s.fmt(H.cols[s.key][i])}`);
      return `At ${fmtTime(H.t[i])}: ${parts.join(", ")}`;
    }

    indexAt(tt) {
      const ts = this.hist.t;
      let lo = 0, hi = ts.length - 1;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (ts[mid] < tt) lo = mid;
        else hi = mid;
      }
      return Math.abs(ts[lo] - tt) <= Math.abs(ts[hi] - tt) ? lo : hi;
    }

    update(hist, markers, theme) {
      this.hist = hist;
      this.markers = markers;
      this.theme = theme;
      this.draw();
    }

    draw() {
      const t = this.theme, H = this.hist;
      if (!t || !H) return;
      const { ctx, w, h } = setupCanvas(this.canvas);
      ctx.clearRect(0, 0, w, h);
      const o = this.opts;
      const n = H.length;
      const g = { l: 38, r: 50, t: 16, b: 20 };
      g.pw = Math.max(10, w - g.l - g.r);
      g.ph = Math.max(10, h - g.t - g.b);
      g.tMax = Math.max(30, n ? H.t[n - 1] : 0);
      this.geom = g;

      // y range
      const band = o.band ? o.band() : null;
      let yMax = o.minYMax || 1;
      for (const s of o.series) {
        const col = H.cols[s.key] || [];
        for (let i = 0; i < col.length; i++) if (col[i] > yMax) yMax = col[i];
      }
      if (band) {
        const m = H.cols[band.key] || [], sd = H.cols[band.key + "Sd"] || [];
        for (let i = 0; i < m.length; i++) if (m[i] + sd[i] > yMax) yMax = m[i] + sd[i];
      }
      const yStep = niceStep(yMax, 4);
      yMax = Math.ceil((yMax * 1.02) / yStep) * yStep;
      const X = (tt) => g.l + (tt / g.tMax) * g.pw;
      const Y = (v) => g.t + g.ph - (v / yMax) * g.ph;

      // grid and y labels
      ctx.font = FONT;
      ctx.lineWidth = 1;
      ctx.textBaseline = "middle";
      ctx.textAlign = "right";
      for (let v = 0; v <= yMax + 1e-9; v += yStep) {
        const y = Math.round(Y(v)) + 0.5;
        ctx.strokeStyle = v === 0 ? t.axis : t.grid;
        ctx.beginPath();
        ctx.moveTo(g.l, y);
        ctx.lineTo(g.l + g.pw, y);
        ctx.stroke();
        ctx.fillStyle = t["text-2"];
        ctx.fillText(o.fmtY(v), g.l - 6, y);
      }

      // x labels (time)
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      const xs = timeStep(g.tMax, Math.max(2, Math.floor(g.pw / 64)));
      for (let tt = 0; tt <= g.tMax + 1e-9; tt += xs) {
        ctx.fillText(fmtTime(tt), X(tt), g.t + g.ph + 5);
      }

      // horizontal reference lines (named in the legend, so the data stays clear)
      for (const ref of o.refs || []) {
        if (ref.y > yMax) continue;
        const y = Y(ref.y);
        refLine(ctx, t, g.l, y, g.l + g.pw, y);
      }

      // event markers (preset timeline = labelled; your own changes = lighter)
      let lastLabelEnd = -Infinity;
      ctx.textBaseline = "alphabetic";
      for (const m of this.markers) {
        const x = X(m.t);
        if (x < g.l || x > g.l + g.pw) continue;
        ctx.globalAlpha = m.kind === "preset" ? 1 : 0.6;
        refLine(ctx, t, x, g.t, x, g.t + g.ph);
        ctx.font = m.kind === "preset" ? FONT_BOLD : FONT;
        const tw = ctx.measureText(m.label).width;
        let lx = x + 4;
        ctx.textAlign = "left";
        if (lx + tw > w - 2) {
          lx = x - 4 - tw;
        }
        if (lx > lastLabelEnd + 6) {
          ctx.fillStyle = t["text-2"];
          ctx.fillText(m.label, lx, g.t - 4);
          lastLabelEnd = lx + tw;
        }
        ctx.globalAlpha = 1;
      }
      ctx.font = FONT;

      // spread band (mean +- one standard deviation) for the chosen gene
      if (band && n > 1) {
        const m = H.cols[band.key], sd = H.cols[band.key + "Sd"];
        const s = o.series.find((x) => x.key === band.key);
        ctx.beginPath();
        let started = false;
        for (let i = 0; i < n; i++) {
          if (!(m[i] === m[i])) continue;
          const x = X(H.t[i]), y = Y(m[i] + sd[i]);
          if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
        }
        for (let i = n - 1; i >= 0; i--) {
          if (!(m[i] === m[i])) continue;
          ctx.lineTo(X(H.t[i]), Y(Math.max(0, m[i] - sd[i])));
        }
        ctx.closePath();
        ctx.fillStyle = t[s.color];
        ctx.globalAlpha = 0.12;
        ctx.fill();
        ctx.globalAlpha = 1;
      }

      // series: optional area wash, then a 2px line
      const ends = [];
      for (const s of o.series) {
        const col = H.cols[s.key];
        if (!col || n === 0) continue;
        const color = t[s.color];
        if (s.area && n > 1) {
          ctx.beginPath();
          ctx.moveTo(X(H.t[0]), Y(0));
          for (let i = 0; i < n; i++) ctx.lineTo(X(H.t[i]), Y(col[i] === col[i] ? col[i] : 0));
          ctx.lineTo(X(H.t[n - 1]), Y(0));
          ctx.closePath();
          ctx.fillStyle = color;
          ctx.globalAlpha = 0.1;
          ctx.fill();
          ctx.globalAlpha = 1;
        }
        ctx.beginPath();
        let pen = false;
        for (let i = 0; i < n; i++) {
          const v = col[i];
          if (!(v === v)) { pen = false; continue; }
          const x = X(H.t[i]), y = Y(v);
          if (!pen) { ctx.moveTo(x, y); pen = true; } else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        ctx.stroke();
        const last = col[n - 1];
        if (last === last) ends.push({ x: X(H.t[n - 1]), y: Y(last), text: s.fmt(last), color });
      }

      // end values: a dot on the line, the number beside it in text ink (skipped if they'd collide)
      ends.sort((a, b) => a.y - b.y);
      let prevY = -Infinity;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      for (const e of ends) {
        this.dot(ctx, e.x, e.y, e.color, t.surface, 3.5);
        if (e.y - prevY >= 12) {
          ctx.fillStyle = t.text;
          ctx.fillText(e.text, e.x + 7, e.y);
          prevY = e.y;
        }
      }

      // hover crosshair + tooltip
      if (this.hoverT != null && n) {
        const i = this.indexAt(this.hoverT);
        const x = X(H.t[i]);
        ctx.strokeStyle = t["text-2"];
        ctx.globalAlpha = 0.6;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(Math.round(x) + 0.5, g.t);
        ctx.lineTo(Math.round(x) + 0.5, g.t + g.ph);
        ctx.stroke();
        ctx.globalAlpha = 1;
        let topY = g.t + g.ph;
        for (const s of o.series) {
          const v = H.cols[s.key][i];
          if (!(v === v)) continue;
          const y = Y(v);
          topY = Math.min(topY, y);
          this.dot(ctx, x, y, t[s.color], t.surface, 4);
        }
        this.fillTip(i);
        placeTip(this.tip, this.box, x, Math.max(0, topY - 30));
      } else {
        this.tip.hidden = true;
      }
    }

    dot(ctx, x, y, color, ring, r) {
      ctx.beginPath();
      ctx.arc(x, y, r + 2, 0, Math.PI * 2);
      ctx.fillStyle = ring;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
    }

    fillTip(i) {
      const H = this.hist, t = this.theme;
      const tip = this.tip;
      tip.replaceChildren();
      tip.appendChild(el("div", "tip-head", `at ${fmtTime(H.t[i])}`));
      for (const s of this.opts.series) {
        const row = el("div", "row");
        const key = el("span", "key");
        key.style.background = t[s.color];
        row.append(key, el("span", "val", s.fmt(H.cols[s.key][i])), el("span", "lab", s.label));
        tip.appendChild(row);
      }
      const ms = this.markers.filter((m) => Math.abs(m.t - H.t[i]) <= (H.every || 1));
      for (const m of ms) tip.appendChild(el("div", "lab", m.label));
      tip.hidden = false;
    }
  }

  // ---------------------------------------------------------------------------
  class Histogram {
    constructor(box, name) {
      this.box = box;
      this.canvas = box.querySelector("canvas");
      this.tip = box.querySelector(".tip");
      this.data = null;
      this.cfg = null;
      this.theme = null;
      this.hover = null;
      this.yMax = 5;
      this.geom = null;
      this.live = el("span", "sr-only");
      this.live.setAttribute("aria-live", "polite");
      box.appendChild(this.live);
      box.setAttribute("role", "group");
      box.setAttribute("aria-label", `${name}. Use the left and right arrow keys to read each bar.`);

      box.addEventListener("pointermove", (e) => {
        if (!this.geom) return;
        const r = this.canvas.getBoundingClientRect();
        const g = this.geom;
        const i = Math.floor((e.clientX - r.left - g.l) / g.slot);
        this.hover = i >= 0 && i < this.data.counts.length ? i : null;
        this.draw();
      });
      box.addEventListener("pointerleave", () => {
        if (document.activeElement !== box) {
          this.hover = null;
          this.draw();
        }
      });
      box.addEventListener("focus", () => {
        if (this.hover == null && this.data) this.hover = this.peak();
        this.draw();
      });
      box.addEventListener("blur", () => {
        this.hover = null;
        this.draw();
      });
      box.addEventListener("keydown", (e) => {
        if (!this.data) return;
        const nb = this.data.counts.length;
        let i = this.hover == null ? this.peak() : this.hover;
        if (e.key === "ArrowLeft") i--;
        else if (e.key === "ArrowRight") i++;
        else if (e.key === "Home") i = 0;
        else if (e.key === "End") i = nb - 1;
        else if (e.key === "Escape") return box.blur();
        else return;
        e.preventDefault();
        this.hover = Math.max(0, Math.min(nb - 1, i));
        this.draw();
        this.live.textContent = this.describe(this.hover);
      });
    }

    peak() {
      const c = this.data.counts;
      let best = 0;
      for (let i = 1; i < c.length; i++) if (c[i] > c[best]) best = i;
      return best;
    }

    binRange(i) {
      const { lo, hi, counts } = this.data;
      const w = (hi - lo) / counts.length;
      return [lo + i * w, lo + (i + 1) * w];
    }

    describe(i) {
      const [a, b] = this.binRange(i);
      const c = this.data.counts[i];
      const total = this.data.counts.reduce((s, x) => s + x, 0) || 1;
      return `${this.cfg.fmtRange(a, b, i, this.data.counts.length)}: ${c} creature${c === 1 ? "" : "s"} (${Math.round((100 * c) / total)}%)`;
    }

    /**
     * data: { lo, hi, counts }
     * cfg:  { color, colorOf(i), fmtX(v), fmtRange(a, b, i, n), refs: [{ x, label }], mean, hueStrip }
     */
    update(data, cfg, theme) {
      const changedGene = !this.cfg || this.cfg.key !== cfg.key;
      this.data = data;
      this.cfg = cfg;
      this.theme = theme;
      const max = Math.max(1, ...data.counts);
      // Ease the scale down so it doesn't jump around every frame (but grow at once).
      this.yMax = changedGene || !this.yMax ? max : Math.max(max, this.yMax + (max - this.yMax) * 0.12);
      this.draw();
    }

    draw() {
      const t = this.theme, d = this.data, cfg = this.cfg;
      if (!t || !d) return;
      const { ctx, w, h } = setupCanvas(this.canvas);
      ctx.clearRect(0, 0, w, h);
      const nb = d.counts.length;
      const g = { l: 34, r: 12, t: 18, b: cfg.hueStrip ? 16 : 20 };
      g.pw = Math.max(10, w - g.l - g.r);
      g.ph = Math.max(10, h - g.t - g.b);
      g.slot = g.pw / nb;
      this.geom = g;

      const yStep = niceStep(this.yMax, 4);
      const yMax = Math.max(yStep, Math.ceil(this.yMax / yStep) * yStep);
      const Y = (v) => g.t + g.ph - (v / yMax) * g.ph;
      const X = (v) => g.l + ((v - d.lo) / (d.hi - d.lo)) * g.pw;

      ctx.font = FONT;
      ctx.lineWidth = 1;
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      for (let v = 0; v <= yMax + 1e-9; v += yStep) {
        const y = Math.round(Y(v)) + 0.5;
        ctx.strokeStyle = v === 0 ? t.axis : t.grid;
        ctx.beginPath();
        ctx.moveTo(g.l, y);
        ctx.lineTo(g.l + g.pw, y);
        ctx.stroke();
        ctx.fillStyle = t["text-2"];
        ctx.fillText(String(Math.round(v)), g.l - 6, y);
      }

      // bars: at most 24px wide, 2px gap, 4px rounded top, square at the baseline
      const bw = Math.max(1, Math.min(24, g.slot - 2));
      for (let i = 0; i < nb; i++) {
        const c = d.counts[i];
        if (!c) continue;
        const x = g.l + i * g.slot + (g.slot - bw) / 2;
        const y = Y(c);
        const bh = g.t + g.ph - y;
        const r = Math.min(4, bw / 2, bh);
        ctx.beginPath();
        ctx.moveTo(x, g.t + g.ph);
        ctx.lineTo(x, y + r);
        ctx.quadraticCurveTo(x, y, x + r, y);
        ctx.lineTo(x + bw - r, y);
        ctx.quadraticCurveTo(x + bw, y, x + bw, y + r);
        ctx.lineTo(x + bw, g.t + g.ph);
        ctx.closePath();
        ctx.fillStyle = cfg.colorOf ? cfg.colorOf(i) : cfg.color;
        ctx.globalAlpha = this.hover != null && this.hover !== i ? 0.55 : 1;
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      if (this.hover != null) {
        // lift the hovered slot with a hairline outline, even when it's empty
        const x = g.l + this.hover * g.slot + (g.slot - bw) / 2;
        ctx.strokeStyle = t.text;
        ctx.lineWidth = 1;
        const y = Y(d.counts[this.hover]);
        ctx.strokeRect(x - 1.5, Math.min(y, g.t + g.ph - 2) - 1.5, bw + 3, g.t + g.ph - Math.min(y, g.t + g.ph - 2) + 1.5);
      }

      // x axis: numbers, or a colour strip for the colour gene
      if (cfg.hueStrip) {
        for (let i = 0; i < nb; i++) {
          ctx.fillStyle = cfg.colorOf(i);
          ctx.fillRect(g.l + i * g.slot, g.t + g.ph + 5, Math.ceil(g.slot), 6);
        }
      } else {
        ctx.fillStyle = t["text-2"];
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        const step = niceStep(d.hi - d.lo, Math.max(2, Math.floor(g.pw / 46)));
        for (let v = Math.ceil(d.lo / step) * step; v <= d.hi + 1e-9; v += step) {
          ctx.fillText(cfg.fmtX(v), X(v), g.t + g.ph + 5);
        }
      }

      // reference lines (average, bite limit), each ending in its name and number
      const labels = [];
      for (const ref of cfg.refs || []) {
        if (!(ref.x === ref.x) || ref.x < d.lo || ref.x > d.hi) continue;
        const x = X(ref.x);
        refLine(ctx, t, x, g.t, x, g.t + g.ph);
        labels.push({ x, text: ref.label });
      }
      ctx.font = FONT;
      ctx.textBaseline = "alphabetic";
      let row = 0, lastEnd = -Infinity;
      labels.sort((a, b) => a.x - b.x);
      for (const L of labels) {
        const tw = ctx.measureText(L.text).width;
        let lx = L.x + 4;
        if (lx + tw > w - 2) lx = L.x - 4 - tw;
        row = lx < lastEnd + 6 ? row + 1 : 0;
        ctx.fillStyle = t["text-2"];
        ctx.textAlign = "left";
        ctx.fillText(L.text, lx, g.t - 5 + row * 12);
        lastEnd = lx + tw;
      }

      if (this.hover != null) {
        const tip = this.tip;
        tip.replaceChildren();
        const [a, b] = this.binRange(this.hover);
        const c = d.counts[this.hover];
        const total = d.counts.reduce((s, x) => s + x, 0) || 1;
        tip.appendChild(el("div", "tip-head", cfg.fmtRange(a, b, this.hover, nb)));
        const rowEl = el("div", "row");
        const key = el("span", "key");
        key.style.background = cfg.colorOf ? cfg.colorOf(this.hover) : cfg.color;
        key.style.height = "8px";
        key.style.width = "8px";
        key.style.borderRadius = "2px";
        rowEl.append(key, el("span", "val", String(c)), el("span", "lab", `creature${c === 1 ? "" : "s"} (${Math.round((100 * c) / total)}%)`));
        tip.appendChild(rowEl);
        tip.hidden = false;
        placeTip(tip, this.box, g.l + (this.hover + 0.5) * g.slot, Math.max(0, Y(c) - 44));
      } else {
        this.tip.hidden = true;
      }
    }
  }

  Evo.LineChart = LineChart;
  Evo.Histogram = Histogram;
  Evo.fmtTime = fmtTime;
})();
