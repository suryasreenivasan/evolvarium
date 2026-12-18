/*
 * Colours. The page theme lives in CSS variables (css/style.css); this file
 * reads them so the canvas drawings switch with the light/dark theme, and it
 * builds the colour scales used to paint creatures.
 */
(function () {
  "use strict";
  const Evo = (window.Evo = window.Evo || {});

  const VARS = [
    "surface", "surface-2", "text", "text-2", "grid", "axis", "ref", "accent", "border",
    "series-1", "series-2", "series-3", "series-7", "series-8",
    "world-bg", "world-edge", "world-dot", "food", "outline", "eye", "hunter", "hunter-eye", "select",
    "family-s", "family-l", "div-l",
  ];

  /** Snapshot of the current theme's colours (re-read when the theme changes). */
  function readTheme() {
    const cs = getComputedStyle(document.documentElement);
    const t = { dark: document.documentElement.getAttribute("data-theme") === "dark" };
    for (const v of VARS) t[v] = cs.getPropertyValue("--" + v).trim();
    t.gene = { speed: t["series-1"], size: t["series-2"], sense: t["series-3"] };
    t.familyCache = new Map();
    t.divRamp = buildDiverging(parseFloat(t["div-l"]) || 0.64);
    return t;
  }

  /** A creature's own colour, from its colour gene (a hue in degrees). */
  function family(t, hue) {
    const h = Math.round(hue) % 360;
    let c = t.familyCache.get(h);
    if (!c) {
      c = `hsl(${h} ${t["family-s"]} ${t["family-l"]})`;
      t.familyCache.set(h, c);
    }
    return c;
  }

  // Diverging scale for "colour by gene": grey means normal (1.0x), bluer is
  // below normal, redder is above. Every step has the same lightness so no
  // creature disappears into the background; only the hue strength changes.
  const DIV_STEPS = 64; // covers log2(value) from -2 (0.25x) to +2 (4x)

  function buildDiverging(L) {
    const out = [];
    for (let i = 0; i <= DIV_STEPS; i++) {
      const u = (i / DIV_STEPS) * 4 - 2; // log2 of the value
      const k = Math.min(1, Math.abs(u) / 1.6); // how far from normal
      const C = 0.17 * Math.pow(k, 0.85);
      const H = u < 0 ? 252 : 27;
      out.push(oklchToCss(L - 0.05 * k, C, H));
    }
    return out;
  }

  function diverging(t, value) {
    let u = Math.log2(Math.max(1e-6, value));
    if (u < -2) u = -2;
    else if (u > 2) u = 2;
    return t.divRamp[Math.round(((u + 2) / 4) * DIV_STEPS)];
  }

  /** CSS gradient matching the diverging scale between two values. */
  function divergingGradient(t, lo, hi) {
    const stops = [];
    for (let i = 0; i <= 8; i++) {
      const v = lo * Math.pow(hi / lo, i / 8);
      stops.push(`${diverging(t, v)} ${(i / 8) * 100}%`);
    }
    return `linear-gradient(90deg, ${stops.join(", ")})`;
  }

  function oklchToCss(L, C, Hdeg) {
    const h = (Hdeg * Math.PI) / 180;
    const a = C * Math.cos(h), b = C * Math.sin(h);
    const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
    const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
    const s_ = L - 0.0894841775 * a - 1.291485548 * b;
    const l = l_ * l_ * l_, m = m_ * m_ * m_, s = s_ * s_ * s_;
    const rgb = [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ].map((c) => {
      c = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(Math.max(0, c), 1 / 2.4) - 0.055;
      return Math.round(Math.min(1, Math.max(0, c)) * 255);
    });
    return `rgb(${rgb[0]} ${rgb[1]} ${rgb[2]})`;
  }

  Evo.Colors = { readTheme, family, diverging, divergingGradient };
})();
