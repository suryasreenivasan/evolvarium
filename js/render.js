/*
 * Draws the world on a canvas. Reads the simulation, never changes it, so
 * drawing can't affect how a run turns out.
 */
(function () {
  "use strict";
  const Evo = (window.Evo = window.Evo || {});
  const TAU = Math.PI * 2;

  class WorldView {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      this.world = null;
      this.theme = null;
      this.scale = 1;
      this.cssW = 0;
      this.cssH = 0;
      this.dpr = 1;
      this.bg = document.createElement("canvas");
      this.effects = [];
      this.reducedMotion = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    }

    setWorld(world) {
      this.world = world;
      this.effects = [];
    }

    setTheme(theme) {
      this.theme = theme;
      this.paintBackground();
    }

    resize() {
      const rect = this.canvas.getBoundingClientRect();
      if (!rect.width) return;
      this.dpr = Math.min(2, window.devicePixelRatio || 1);
      this.cssW = rect.width;
      this.cssH = rect.height;
      this.canvas.width = Math.round(rect.width * this.dpr);
      this.canvas.height = Math.round(rect.height * this.dpr);
      this.scale = rect.width / Evo.RULES.worldW;
      this.paintBackground();
    }

    /** The background (soft dot grid + vignette) is drawn once and reused every frame. */
    paintBackground() {
      if (!this.theme || !this.cssW) return;
      const t = this.theme;
      const bg = this.bg;
      bg.width = this.canvas.width;
      bg.height = this.canvas.height;
      const c = bg.getContext("2d");
      c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      const W = this.cssW, H = this.cssH;
      c.fillStyle = t["world-bg"];
      c.fillRect(0, 0, W, H);
      c.fillStyle = t["world-dot"];
      const step = 50 * this.scale;
      for (let x = step; x < W - 1; x += step) {
        for (let y = step; y < H - 1; y += step) c.fillRect(Math.round(x) - 1, Math.round(y) - 1, 2, 2);
      }
      // Vignette: fade from the edge colour at zero opacity (fading from
      // transparent *black* would drag the middle of the fade through grey).
      const edge = t["world-edge"];
      const rgb = /^#([0-9a-f]{6})$/i.test(edge) ? edge.slice(1).match(/../g).map((x) => parseInt(x, 16)) : [0, 0, 0];
      const g = c.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.72);
      g.addColorStop(0, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0)`);
      g.addColorStop(1, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.9)`);
      c.fillStyle = g;
      c.fillRect(0, 0, W, H);
    }

    /** Screen point -> world coordinates. */
    toWorld(clientX, clientY) {
      const r = this.canvas.getBoundingClientRect();
      return { x: (clientX - r.left) / this.scale, y: (clientY - r.top) / this.scale };
    }

    /**
     * alpha: 0..1 between the previous tick and the current one (smooth motion)
     * o: { colourBy, selected, relatives (Set), speed }
     */
    draw(alpha, o) {
      const w = this.world, t = this.theme, ctx = this.ctx;
      if (!w || !t || !this.cssW) return;
      const s = this.scale;
      const px = 1 / s; // one screen pixel, in world units
      const lerpX = (a) => a.px + (a.x - a.px) * alpha;
      const lerpY = (a) => a.py + (a.y - a.py) * alpha;

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(this.bg, 0, 0);
      ctx.setTransform(this.dpr * s, 0, 0, this.dpr * s, 0, 0); // draw in world units from here

      // food: one path, one fill
      const fr = Math.max(Evo.RULES.foodRadius, 1.7 * px);
      ctx.beginPath();
      w.food.forEach((f) => {
        ctx.moveTo(f.x + fr, f.y);
        ctx.arc(f.x, f.y, fr, 0, TAU);
      });
      ctx.fillStyle = t.food;
      ctx.fill();

      // rings around the selected creature's living descendants
      if (o.relatives && o.relatives.size) {
        ctx.beginPath();
        for (const c of o.relatives) {
          if (!c.alive) continue;
          const x = lerpX(c), y = lerpY(c), r = Math.max(2.4 * px, c.r) + 3.5 * px;
          ctx.moveTo(x + r, y);
          ctx.arc(x, y, r, 0, TAU);
        }
        ctx.strokeStyle = t.select;
        ctx.globalAlpha = 0.55;
        ctx.lineWidth = 1.5 * px;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      // creatures
      const Colors = Evo.Colors;
      const byFamily = o.colourBy === "family";
      const gene = o.colourBy;
      const minR = 2.4 * px;
      const eyes = w.creatures.length < 900;
      ctx.lineWidth = 1 * px;
      ctx.strokeStyle = t.outline;
      for (const c of w.creatures) {
        const x = lerpX(c), y = lerpY(c);
        const r = Math.max(minR, c.r);
        ctx.beginPath();
        ctx.arc(x, y, r, 0, TAU);
        ctx.fillStyle = byFamily ? Colors.family(t, c.hue) : Colors.diverging(t, c[gene]);
        ctx.fill();
        ctx.stroke();
        if (eyes && r > 3.2 * px) {
          ctx.beginPath();
          ctx.arc(x + c.dx * r * 0.48, y + c.dy * r * 0.48, Math.max(0.9 * px, r * 0.26), 0, TAU);
          ctx.fillStyle = c.fleeing ? "#ffffff" : t.eye;
          ctx.fill();
        }
      }

      // hunters: spiky shapes with red eyes; a dashed line shows who they are chasing
      for (const h of w.hunters) {
        const x = lerpX(h), y = lerpY(h);
        if (h.prey && h.prey.alive) {
          ctx.save();
          ctx.setLineDash([4 * px, 4 * px]);
          ctx.strokeStyle = t["hunter-eye"];
          ctx.globalAlpha = 0.5;
          ctx.lineWidth = 1.2 * px;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(lerpX(h.prey), lerpY(h.prey));
          ctx.stroke();
          ctx.restore();
        }
        const ang = Math.atan2(h.dy, h.dx);
        const R = h.r * 1.2, rin = h.r * 0.72, spikes = 7;
        ctx.beginPath();
        for (let k = 0; k < spikes * 2; k++) {
          const rad = k % 2 ? rin : R;
          const a = ang + (k * Math.PI) / spikes;
          const xx = x + Math.cos(a) * rad, yy = y + Math.sin(a) * rad;
          if (k) ctx.lineTo(xx, yy);
          else ctx.moveTo(xx, yy);
        }
        ctx.closePath();
        ctx.globalAlpha = h.rest > 0 ? 0.6 : 1;
        ctx.fillStyle = t.hunter;
        ctx.fill();
        ctx.fillStyle = t["hunter-eye"];
        for (const side of [-0.55, 0.55]) {
          ctx.beginPath();
          ctx.arc(x + Math.cos(ang + side) * R * 0.38, y + Math.sin(ang + side) * R * 0.38, R * 0.15, 0, TAU);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }

      // the selected creature: a ring, its sensing range, and the pellet it's after
      const sel = o.selected;
      if (sel && sel.alive) {
        const x = lerpX(sel), y = lerpY(sel);
        ctx.strokeStyle = t.select;
        ctx.lineWidth = 2 * px;
        ctx.beginPath();
        ctx.arc(x, y, Math.max(minR, sel.r) + 4 * px, 0, TAU);
        ctx.stroke();
        ctx.save();
        ctx.setLineDash([5 * px, 5 * px]);
        ctx.lineWidth = 1 * px;
        ctx.globalAlpha = 0.7;
        ctx.beginPath();
        ctx.arc(x, y, sel.senseR, 0, TAU);
        ctx.stroke();
        if (sel.target && sel.target.alive) {
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(sel.target.x, sel.target.y);
          ctx.stroke();
        }
        ctx.restore();
      }

      this.drawEffects(ctx, t, px, o.speed);
    }

    /** Little births / deaths animations (in real time, so they're visible at any speed). */
    drawEffects(ctx, t, px, speed) {
      const w = this.world;
      const now = performance.now();
      if (w.fx.length) {
        if (!this.reducedMotion) {
          for (const f of w.fx) {
            const show = f.type === "eaten" || f.type === "escape" || speed <= 3;
            if (show && this.effects.length < 160) this.effects.push({ type: f.type, x: f.x, y: f.y, r: f.r, hue: f.hue, start: now });
          }
        }
        w.fx.length = 0;
      }
      if (!this.effects.length) return;
      const keep = [];
      for (const e of this.effects) {
        const dur = e.type === "eaten" ? 650 : 500;
        const k = (now - e.start) / dur;
        if (k >= 1) continue;
        keep.push(e);
        ctx.globalAlpha = 1 - k;
        ctx.lineWidth = 1.5 * px;
        ctx.beginPath();
        if (e.type === "birth") {
          ctx.strokeStyle = Evo.Colors.family(t, e.hue);
          ctx.arc(e.x, e.y, e.r * (1 + 1.4 * k), 0, TAU);
          ctx.stroke();
        } else if (e.type === "eaten") {
          ctx.strokeStyle = t["hunter-eye"];
          ctx.lineWidth = 2 * px;
          ctx.arc(e.x, e.y, e.r * (1 + 2.5 * k), 0, TAU);
          ctx.stroke();
        } else if (e.type === "escape") {
          ctx.strokeStyle = t.select;
          ctx.arc(e.x, e.y, e.r * (1.3 + 1.2 * k), 0, TAU);
          ctx.stroke();
        } else {
          ctx.fillStyle = t.outline;
          ctx.arc(e.x, e.y, Math.max(0.5, e.r * (1 - k)), 0, TAU);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
      this.effects = keep;
    }
  }

  Evo.WorldView = WorldView;
})();
