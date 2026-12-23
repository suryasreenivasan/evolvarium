/*
 * The page: experiments, controls, the main loop, charts and the inspector.
 */
(function () {
  "use strict";
  const Evo = window.Evo;
  const { RULES, GENES, PRESETS, Colors, fmtTime } = Evo;
  const $ = (id) => document.getElementById(id);

  const SPEEDS = [0.25, 0.5, 1, 2, 4, 6, 8, 12, 16, 24, 32, 48, 64];
  const FRAME_BUDGET_MS = 12; // most time per frame spent simulating; the rest is for drawing
  const UI_EVERY_MS = 200;
  const BINS = { speed: 30, size: 20, sense: 30, hue: 36 };
  const GENE_LABEL = { speed: "Speed", size: "Size", sense: "Sensing", hue: "Colour" };

  const state = {
    preset: PRESETS[0],
    variant: null,
    seed: PRESETS[0].seed,
    world: null,
    running: true,
    speedIndex: 6,
    ffFrom: null,
    colourBy: "family",
    histGene: "speed",
    selected: null,
    relatives: new Set(),
    relativesAt: 0,
    acc: 0,
    lastFrame: 0,
    lastUi: 0,
    lastHistLen: -1,
    lastMarkers: -1,
    measure: { t: 0, ticks: 0, speed: 0 },
    lagging: false,
    extinctShown: false,
    theme: null,
    lastAria: 0,
    lastTable: 0,
  };

  // ---------------------------------------------------------------------------
  // Formatting
  // ---------------------------------------------------------------------------
  const nf = new Intl.NumberFormat("en");
  const fmtInt = (v) => (v === v ? nf.format(Math.round(v)) : "–");
  const fmtX = (v) => (v === v ? v.toFixed(2) + "×" : "–");
  const fmtSpeedLabel = (s) => (s < 1 ? (s === 0.25 ? "×¼" : "×½") : "×" + s);

  function announce(msg) {
    const a = $("announcer");
    a.textContent = "";
    setTimeout(() => (a.textContent = msg), 30);
  }

  // ---------------------------------------------------------------------------
  // Set up the pieces
  // ---------------------------------------------------------------------------
  const view = new Evo.WorldView($("world"));
  state.theme = Colors.readTheme();
  view.setTheme(state.theme);

  const popChart = new Evo.LineChart(document.querySelector("#pop-chart .chart-box"), {
    name: "Population",
    series: [
      { key: "pop", label: "creatures", color: "series-7", fmt: fmtInt, area: true },
      { key: "families", label: "families", color: "series-8", fmt: fmtInt },
    ],
    minYMax: 10,
    fmtY: fmtInt,
  });

  const geneChart = new Evo.LineChart(document.querySelector("#gene-chart .chart-box"), {
    name: "Average genes",
    series: [
      { key: "speed", label: "speed", color: "series-1", fmt: fmtX },
      { key: "size", label: "size", color: "series-2", fmt: fmtX },
      { key: "sense", label: "sensing", color: "series-3", fmt: fmtX },
    ],
    minYMax: 1.5,
    fmtY: (v) => (Math.round(v * 10) / 10) + "×",
    refs: [{ y: 1, label: "1× = normal" }],
    band: () => (state.histGene !== "hue" ? { key: state.histGene } : null),
  });

  const hist = new Evo.Histogram(document.querySelector("#hist-chart .chart-box"), "Histogram of the chosen gene");

  function init() {
    labelThemeToggle(document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light");
    buildTabs();
    wireControls();
    readUrl();
    view.resize();
    selectPreset(state.preset, { variant: state.variant, seed: state.seed, fromUrl: true });
    requestAnimationFrame(frame);
    new ResizeObserver(() => {
      view.resize();
      view.draw(1, drawOpts());
      refreshCharts(true);
    }).observe($("world-wrap"));
  }

  // ---------------------------------------------------------------------------
  // Experiments
  // ---------------------------------------------------------------------------
  function buildTabs() {
    const wrap = $("exp-tabs");
    PRESETS.forEach((p, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "exp-tab";
      b.id = "tab-" + p.id;
      b.setAttribute("role", "tab");
      b.setAttribute("aria-controls", "exp-card");
      b.setAttribute("aria-keyshortcuts", String(i + 1));
      const tt = document.createElement("span");
      tt.className = "t";
      tt.textContent = p.title;
      const ss = document.createElement("span");
      ss.className = "s";
      ss.textContent = p.short;
      b.append(tt, ss);
      // Clicking the experiment that is already open does nothing (it used to restart it).
      b.addEventListener("click", () => {
        if (p !== state.preset) selectPreset(p);
      });
      b.addEventListener("keydown", (e) => {
        let j = i;
        if (e.key === "ArrowRight") j = (i + 1) % PRESETS.length;
        else if (e.key === "ArrowLeft") j = (i - 1 + PRESETS.length) % PRESETS.length;
        else if (e.key === "Home") j = 0;
        else if (e.key === "End") j = PRESETS.length - 1;
        else return;
        e.preventDefault();
        selectPreset(PRESETS[j]);
        $("tab-" + PRESETS[j].id).focus();
      });
      wrap.appendChild(b);
    });
  }

  function selectPreset(p, opts) {
    opts = opts || {};
    state.preset = p;
    state.variant = opts.variant == null ? null : opts.variant;
    state.seed = opts.seed || p.seed;
    if (!opts.keepView) {
      state.colourBy = p.colourBy;
      state.histGene = p.histogram;
      state.speedIndex = nearestSpeed(p.simSpeed);
      state.ffFrom = null;
    }
    for (const q of PRESETS) {
      const tab = $("tab-" + q.id);
      const on = q === p;
      tab.setAttribute("aria-selected", on ? "true" : "false");
      tab.tabIndex = on ? 0 : -1;
      if (on) {
        // On narrow screens the tab strip scrolls sideways: bring this tab into view
        // (without scrolling the page itself).
        const strip = tab.parentElement;
        const sr = strip.getBoundingClientRect();
        const tr = tab.getBoundingClientRect();
        if (tr.left < sr.left) strip.scrollLeft -= sr.left - tr.left + 8;
        else if (tr.right > sr.right) strip.scrollLeft += tr.right - sr.right + 8;
      }
    }
    renderCard();
    start();
    if (!opts.fromUrl) announce(`${p.title} loaded. ${p.lead}`);
  }

  function renderCard() {
    const p = state.preset;
    const i = PRESETS.indexOf(p);
    $("exp-card").setAttribute("aria-labelledby", "exp-title");
    $("exp-eyebrow").textContent = p.id === "sandbox" ? "Free play" : `Experiment ${i} of ${PRESETS.length - 1}`;
    $("exp-title").textContent = p.title;
    $("exp-lead").textContent = p.lead;
    $("exp-body").textContent = p.body;
    $("exp-watch").textContent = p.watch;
    $("exp-try").textContent = p.tryThis;
    const box = $("exp-variants");
    box.replaceChildren();
    (p.variants || []).forEach((v, vi) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn small";
      const active = state.variant === vi;
      b.textContent = active ? "Back to the original start" : v.label;
      b.addEventListener("click", () => {
        selectPreset(p, { variant: active ? null : vi, keepView: true });
        announce(active ? "Back to the original start" : v.label);
      });
      box.appendChild(b);
    });
    box.hidden = !box.children.length;
  }

  function nearestSpeed(s) {
    let best = 0;
    SPEEDS.forEach((v, i) => {
      if (Math.abs(v - s) < Math.abs(SPEEDS[best] - s)) best = i;
    });
    return best;
  }

  /** (Re)start the current experiment with the current seed. */
  function start() {
    const setup = Evo.presetSetup(state.preset, state.variant, state.seed);
    const w = new Evo.World(setup);
    w.fxOn = !view.reducedMotion;
    w.onTimeline = (ev) => {
      syncControls();
      if (ev.label) announce(`${ev.label}, at ${fmtTime(w.time)}.`);
    };
    state.world = w;
    view.setWorld(w);
    state.selected = null;
    state.relatives = new Set();
    state.acc = 0;
    state.extinctShown = false;
    state.lastHistLen = -1;
    $("extinct").hidden = true;
    syncControls();
    renderInspector();
    updateUrl();
    setRunning(true);
    refreshUi(performance.now(), true);
  }

  // ---------------------------------------------------------------------------
  // Controls
  // ---------------------------------------------------------------------------
  const sliders = {
    foodRate: { input: $("food-range"), out: $("food-out"), fmt: (v) => `${v} per second` },
    hunters: { input: $("hunter-range"), out: $("hunter-out"), fmt: (v) => `${v}` },
    mutationRate: { input: $("mutrate-range"), out: $("mutrate-out"), fmt: (v) => `${Math.round(v * 100)}%` },
    mutationStrength: { input: $("mutsize-range"), out: $("mutsize-out"), fmt: (v) => `${Math.round(v * 100)}%` },
  };

  function wireControls() {
    for (const key in sliders) {
      const sdef = sliders[key];
      sdef.input.addEventListener("input", () => {
        const v = key === "hunters" ? parseInt(sdef.input.value, 10) : parseFloat(sdef.input.value);
        state.world.setParam(key, v);
        sdef.out.textContent = sdef.fmt(v);
        sdef.input.setAttribute("aria-valuetext", sdef.fmt(v));
      });
    }

    document.querySelectorAll(".chips input[data-gene]").forEach((cb) => {
      cb.addEventListener("change", () => {
        state.world.setEvolve(cb.dataset.gene, cb.checked);
        updateLegends();
      });
    });

    document.querySelectorAll('input[name="colour-by"]').forEach((r) => {
      r.addEventListener("change", () => {
        if (r.checked) {
          state.colourBy = r.value;
          updateColourKey();
        }
      });
    });

    $("hist-gene").addEventListener("change", (e) => {
      state.histGene = e.target.value;
      refreshCharts(true);
      updateLegends();
    });

    $("play-btn").addEventListener("click", () => setRunning(!state.running));
    $("step-btn").addEventListener("click", stepOnce);
    $("speed-range").addEventListener("input", (e) => {
      state.speedIndex = parseInt(e.target.value, 10);
      state.ffFrom = null;
      syncSpeed();
    });
    $("ff-btn").addEventListener("click", toggleFastForward);
    $("restart-btn").addEventListener("click", () => {
      start();
      announce("Restarted with the same seed.");
    });
    $("seed-btn").addEventListener("click", newSeed);
    $("seed-input").addEventListener("change", (e) => {
      const v = e.target.value.trim();
      state.seed = v || Evo.randomSeed();
      start();
      announce(`Restarted with seed ${state.seed}.`);
    });
    $("link-btn").addEventListener("click", copyLink);

    $("pick-btn").addEventListener("click", pickRandom);
    $("clear-btn").addEventListener("click", () => select(null));

    document.querySelectorAll("#extinct [data-action]").forEach((b) => {
      b.addEventListener("click", () => (b.dataset.action === "restart" ? start() : newSeed()));
    });

    const canvas = $("world");
    canvas.addEventListener("click", (e) => {
      const p = view.toWorld(e.clientX, e.clientY);
      const c = state.world.creatureAt(p.x, p.y, 8 / view.scale);
      select(c);
    });
    canvas.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        pickRandom();
      }
    });

    // A short hint for first-time visitors. Once closed, it stays closed.
    let started = false;
    try {
      started = !!localStorage.getItem("evolvarium-started");
    } catch (e) {}
    $("start-here").hidden = started;
    $("start-ok").addEventListener("click", () => {
      $("start-here").hidden = true;
      $("play-btn").focus();
      try {
        localStorage.setItem("evolvarium-started", "1");
      } catch (e) {}
    });

    $("theme-toggle").addEventListener("click", () => {
      const dark = document.documentElement.getAttribute("data-theme") !== "dark";
      setTheme(dark ? "dark" : "light");
      try {
        localStorage.setItem("evolvarium-theme", dark ? "dark" : "light");
      } catch (e) {}
    });
    if (window.matchMedia) {
      matchMedia("(prefers-color-scheme: dark)").addEventListener("change", (e) => {
        let saved = null;
        try {
          saved = localStorage.getItem("evolvarium-theme");
        } catch (err) {}
        if (!saved) setTheme(e.matches ? "dark" : "light");
      });
    }

    $("data-table").addEventListener("toggle", () => {
      if ($("data-table").open) renderTable();
    });
    $("csv-btn").addEventListener("click", downloadCsv);

    document.addEventListener("keydown", onKey);
  }

  function onKey(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = (e.target.tagName || "").toLowerCase();
    if (tag === "input" || tag === "select" || tag === "textarea" || e.target.isContentEditable) return;
    // Space presses a focused button, except the open experiment's tab, where
    // pressing it would do nothing: there it pauses, like everywhere else.
    const openTab = e.target.getAttribute("role") === "tab" && e.target.getAttribute("aria-selected") === "true";
    const onButton = (tag === "button" || tag === "summary") && !openTab;
    const k = e.key;
    if (k === " " && !onButton) {
      e.preventDefault();
      setRunning(!state.running);
    } else if (k === ".") stepOnce();
    else if (k === "f" || k === "F") toggleFastForward();
    else if (k === "r" || k === "R") {
      start();
      announce("Restarted with the same seed.");
    } else if (k === "n" || k === "N") newSeed();
    else if (k === "i" || k === "I") pickRandom();
    else if (k === "Escape") select(null);
    else if (/^[1-9]$/.test(k) && PRESETS[+k - 1] && PRESETS[+k - 1] !== state.preset) selectPreset(PRESETS[+k - 1]);
  }

  function setTheme(name) {
    document.documentElement.setAttribute("data-theme", name);
    state.theme = Colors.readTheme();
    view.setTheme(state.theme);
    labelThemeToggle(name);
    updateColourKey();
    refreshCharts(true);
    view.draw(1, drawOpts());
    if (state.selected) renderInspector();
  }

  /** The toggle names the theme it switches *to*; the browser bar colour follows the theme. */
  function labelThemeToggle(name) {
    $("theme-toggle").setAttribute("aria-label", name === "dark" ? "Switch to light theme" : "Switch to dark theme");
    document.querySelector('meta[name="theme-color"]').setAttribute("content", name === "dark" ? "#0d0f0e" : "#f3f5f1");
  }

  function setRunning(on) {
    state.running = on;
    const b = $("play-btn");
    b.classList.toggle("paused", !on);
    b.querySelector(".label").textContent = on ? "Pause" : "Play";
    b.setAttribute("aria-label", on ? "Pause" : "Play");
    state.lastFrame = performance.now();
  }

  function stepOnce() {
    if (state.running) setRunning(false);
    if (state.world.extinctAt !== null) return;
    for (let i = 0; i < 3; i++) state.world.step();
    view.draw(1, drawOpts());
    refreshUi(performance.now(), true);
  }

  function toggleFastForward() {
    if (state.ffFrom == null) {
      state.ffFrom = state.speedIndex;
      state.speedIndex = SPEEDS.length - 1;
    } else {
      state.speedIndex = state.ffFrom;
      state.ffFrom = null;
    }
    if (!state.running) setRunning(true);
    syncSpeed();
  }

  function newSeed() {
    state.seed = Evo.randomSeed();
    start();
    announce(`New seed: ${state.seed}.`);
  }

  function copyLink() {
    const url = location.href;
    const done = () => announce("Link to this run copied.");
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(done, () => prompt("Copy this link:", url));
    } else {
      prompt("Copy this link:", url);
    }
  }

  function syncSpeed() {
    const r = $("speed-range");
    r.value = String(state.speedIndex);
    const label = fmtSpeedLabel(SPEEDS[state.speedIndex]);
    $("speed-out").textContent = label;
    r.setAttribute("aria-valuetext", `${label} speed`);
    $("ff-btn").setAttribute("aria-pressed", state.ffFrom != null ? "true" : "false");
  }

  /** Put every control in step with the world's current settings. */
  function syncControls() {
    const P = state.world.params;
    for (const key in sliders) {
      const sdef = sliders[key];
      sdef.input.value = String(P[key]);
      sdef.out.textContent = sdef.fmt(P[key]);
      sdef.input.setAttribute("aria-valuetext", sdef.fmt(P[key]));
    }
    document.querySelectorAll(".chips input[data-gene]").forEach((cb) => {
      cb.checked = !!P.evolve[cb.dataset.gene];
    });
    document.querySelectorAll('input[name="colour-by"]').forEach((r) => {
      r.checked = r.value === state.colourBy;
    });
    $("hist-gene").value = state.histGene;
    $("seed-input").value = state.seed;
    syncSpeed();
    updateColourKey();
    updateLegends();
  }

  // ---------------------------------------------------------------------------
  // URL: ?exp=hunters&seed=ember-764&v=0
  // ---------------------------------------------------------------------------
  function readUrl() {
    const q = new URLSearchParams(location.search);
    const p = PRESETS.find((x) => x.id === q.get("exp"));
    if (p) state.preset = p;
    state.seed = q.get("seed") || state.preset.seed;
    const v = parseInt(q.get("v"), 10);
    state.variant = Number.isInteger(v) && state.preset.variants && state.preset.variants[v] ? v : null;
  }

  function updateUrl() {
    const q = new URLSearchParams();
    q.set("exp", state.preset.id);
    q.set("seed", state.seed);
    if (state.variant != null) q.set("v", String(state.variant));
    try {
      history.replaceState(null, "", "?" + q.toString());
    } catch (e) {
      /* file:// pages may refuse; the seed box still works */
    }
  }

  // ---------------------------------------------------------------------------
  // The loop: simulate a fixed number of ticks for the chosen speed, then draw.
  // ---------------------------------------------------------------------------
  function frame(now) {
    const w = state.world;
    let dt = (now - state.lastFrame) / 1000;
    state.lastFrame = now;
    if (!(dt > 0)) dt = 1 / 60;
    if (dt > 1) dt = 1; // back from a hidden tab: don't try to catch up on minutes of time
    let steps = 0;
    if (state.running && w.extinctAt === null) {
      state.acc += (dt * SPEEDS[state.speedIndex]) / RULES.dt;
      const t0 = performance.now();
      state.lagging = false;
      while (state.acc >= 1) {
        w.step();
        state.acc -= 1;
        steps++;
        if (w.extinctAt !== null) break;
        if ((steps & 3) === 0 && performance.now() - t0 > FRAME_BUDGET_MS) {
          state.acc = 0; // can't keep up: run as fast as possible instead
          state.lagging = true;
          break;
        }
      }
    }
    state.measure.ticks += steps;
    view.draw(state.running ? Math.min(1, state.acc) : 1, drawOpts());
    if (now - state.lastUi >= UI_EVERY_MS) refreshUi(now, false);
    requestAnimationFrame(frame);
  }

  function drawOpts() {
    return { colourBy: state.colourBy, selected: state.selected, relatives: state.relatives, speed: SPEEDS[state.speedIndex] };
  }

  // ---------------------------------------------------------------------------
  // Everything that updates a few times a second
  // ---------------------------------------------------------------------------
  function refreshUi(now, force) {
    const w = state.world;
    const m = state.measure;
    if (now - m.t >= 1000) {
      m.speed = m.t ? (m.ticks * RULES.dt) / ((now - m.t) / 1000) : 0;
      m.t = now;
      m.ticks = 0;
    }
    state.lastUi = now;
    const s = w.snapshot();
    renderHud(s);
    refreshCharts(force, s);
    if (state.selected) {
      if (now - state.relativesAt > 500 || force) {
        state.relatives = new Set(w.descendants(state.selected));
        state.relativesAt = now;
      }
      updateInspector();
    }
    if ($("data-table").open && now - state.lastTable > 2000) renderTable();
    if (now - state.lastAria > 3000 || force) {
      state.lastAria = now;
      $("world").setAttribute(
        "aria-label",
        `Simulation world after ${fmtTime(w.time)}: ${s.pop} creatures and ${s.hunters} hunters. ` +
          `Average speed ${fmtX(s.speed)}, size ${fmtX(s.size)}, sensing ${fmtX(s.sense)}. Press Enter to inspect a random creature.`
      );
    }
    if (w.extinctAt !== null && !state.extinctShown) {
      state.extinctShown = true;
      $("extinct-text").textContent = `Every creature had died by ${fmtTime(w.extinctAt)}. Too little food, too many hunters, or just bad luck? Try again, or change the settings first.`;
      $("extinct").hidden = false;
      setRunning(false);
      announce(`Extinct: every creature had died by ${fmtTime(w.extinctAt)}.`);
    }
  }

  function renderHud(s) {
    const w = state.world;
    const hud = $("hud");
    const target = SPEEDS[state.speedIndex];
    const parts = [
      ["Time", fmtTime(w.time)],
      ["Generation", s.gen === s.gen ? Math.round(s.gen) : "–"],
      ["Creatures", fmtInt(s.pop)],
      ["Hunters", String(s.hunters)],
      ["Food", fmtInt(s.food)],
    ];
    hud.replaceChildren();
    for (const [k, v] of parts) {
      const span = document.createElement("span");
      span.append(k + " ");
      const b = document.createElement("b");
      b.textContent = v;
      span.appendChild(b);
      hud.appendChild(span);
    }
    const sp = document.createElement("span");
    if (!state.running) sp.textContent = "Paused";
    else if (state.lagging && state.measure.speed > 0 && state.measure.speed < target * 0.85) {
      sp.className = "lag";
      sp.textContent = `×${Math.max(1, Math.round(state.measure.speed))} (max for this computer)`;
    } else sp.textContent = fmtSpeedLabel(target);
    hud.appendChild(sp);
  }

  function updateColourKey() {
    const key = $("colour-key");
    key.replaceChildren();
    const t = state.theme;
    if (state.colourBy === "family") {
      const line = document.createElement("div");
      line.textContent = "Colour = the colour gene. Close relatives look alike.";
      key.appendChild(line);
      return;
    }
    const g = GENE_LABEL[state.colourBy];
    const title = document.createElement("div");
    title.textContent = `${g}: grey = normal (1×)`;
    const bar = document.createElement("div");
    bar.className = "bar";
    bar.style.background = Colors.divergingGradient(t, 0.25, 4);
    const ends = document.createElement("div");
    ends.className = "ends";
    for (const txt of ["¼× less", "1×", "4× more"]) {
      const sp = document.createElement("span");
      sp.textContent = txt;
      ends.appendChild(sp);
    }
    key.append(title, bar, ends);
  }

  function updateLegends() {
    const t = state.theme;
    const P = state.world ? state.world.params : null;
    const make = (fig, items) => {
      const host = document.querySelector(`#${fig} [data-legend]`);
      host.replaceChildren();
      for (const it of items) {
        const span = document.createElement("span");
        span.className = "item";
        const k = document.createElement("span");
        k.className = "key" + (it.wash ? " wash" : "") + (it.dashed ? " dashed" : "");
        if (it.dashed) k.style.borderColor = t.ref;
        else k.style.background = t[it.color];
        span.append(k, it.label);
        host.appendChild(span);
      }
    };
    make("pop-chart", [
      { color: "series-7", label: "Creatures" },
      { color: "series-8", label: "Founding families still alive" },
    ]);
    const lock = (g) => (P && !P.evolve[g] ? " (locked)" : "");
    const items = [
      { color: "series-1", label: "Speed" + lock("speed") },
      { color: "series-2", label: "Size" + lock("size") },
      { color: "series-3", label: "Sensing" + lock("sense") },
    ];
    if (state.histGene !== "hue") {
      const c = { speed: "series-1", size: "series-2", sense: "series-3" }[state.histGene];
      items.push({ color: c, label: `spread of ${GENE_LABEL[state.histGene].toLowerCase()}`, wash: true });
    }
    items.push({ dashed: true, label: "1× = normal" });
    make("gene-chart", items);
  }

  function refreshCharts(force, snap) {
    const w = state.world;
    if (!w) return;
    const H = w.history;
    const s = snap || w.snapshot();
    if (force || H.length !== state.lastHistLen || w.markers.length !== state.lastMarkers) {
      state.lastHistLen = H.length;
      state.lastMarkers = w.markers.length;
      H.every = H.every; // (kept for the tooltip's marker matching)
      popChart.update(H, w.markers, state.theme);
      geneChart.update(H, w.markers, state.theme);
      $("pop-desc").textContent =
        `Now ${fmtInt(s.pop)} creatures from ${fmtInt(s.families)} of the ${w.founders} founding families. ` +
        `Deaths so far: ${fmtInt(w.totals.starved)} starved, ${fmtInt(w.totals.oldAge)} old age, ${fmtInt(w.totals.eaten)} eaten.`;
      const locked = ["speed", "size", "sense"].filter((g) => !w.params.evolve[g]).map((g) => GENE_LABEL[g].toLowerCase());
      $("gene-desc").textContent =
        `Now: speed ${fmtX(s.speed)}, size ${fmtX(s.size)}, sensing ${fmtX(s.sense)}.` + (locked.length ? ` Locked (can't evolve): ${locked.join(", ")}.` : "");
    }
    const gene = state.histGene;
    const data = w.histogram(gene, BINS[gene]);
    hist.update(data, histConfig(gene, s), state.theme);
    const n = s.pop;
    if (gene === "hue") {
      $("hist-desc").textContent = `${fmtInt(n)} creatures. Colour has no effect on survival. ${fmtInt(s.families)} founding families are left.`;
    } else {
      const peak = data.counts.indexOf(Math.max(...data.counts));
      const bw = (data.hi - data.lo) / data.counts.length;
      $("hist-desc").textContent = n
        ? `${fmtInt(n)} creatures. Average ${GENE_LABEL[gene].toLowerCase()} ${fmtX(s[gene])}; most common ${(data.lo + peak * bw).toFixed(1)}–${(data.lo + (peak + 1) * bw).toFixed(1)}×.`
        : "No creatures left.";
    }
  }

  function histConfig(gene, s) {
    const t = state.theme;
    if (gene === "hue") {
      return {
        key: "hue",
        hueStrip: true,
        colorOf: (i) => Colors.family(t, (i + 0.5) * 10),
        fmtRange: (a, b) => `Colour ${Math.round(a)}°–${Math.round(b)}°`,
        refs: [],
      };
    }
    const refs = [];
    if (s[gene] === s[gene]) refs.push({ x: s[gene], label: `avg ${s[gene].toFixed(2)}×` });
    if (gene === "size" && state.world.hunters.length) refs.push({ x: RULES.hunter.biteLimit, label: `bite limit ${RULES.hunter.biteLimit}×` });
    return {
      key: gene,
      color: t.gene[gene],
      fmtX: (v) => (Math.round(v * 10) / 10) + "×",
      fmtRange: (a, b, i, n) => (i === 0 ? `below ${b.toFixed(1)}×` : i === n - 1 ? `${a.toFixed(1)}× or more` : `${a.toFixed(1)}×–${b.toFixed(1)}×`),
      refs,
    };
  }

  // ---------------------------------------------------------------------------
  // Inspector
  // ---------------------------------------------------------------------------
  function pickRandom() {
    const list = state.world.creatures;
    if (!list.length) return;
    select(list[Math.floor(Math.random() * list.length)]);
  }

  function select(c) {
    state.selected = c || null;
    state.relatives = c ? new Set(state.world.descendants(c)) : new Set();
    state.relativesAt = performance.now();
    renderInspector();
    view.draw(state.running ? Math.min(1, state.acc) : 1, drawOpts());
    if (c) announce(`Selected creature number ${c.id}.`);
  }

  let insRefs = null;

  function renderInspector() {
    const body = $("inspector-body");
    const c = state.selected;
    $("clear-btn").hidden = !c;
    body.replaceChildren();
    insRefs = null;
    if (!c) {
      const p = document.createElement("p");
      p.className = "empty";
      p.textContent = "Click a creature in the world (or press I) to see its genes, its family line and how many of its descendants are still alive.";
      body.appendChild(p);
      return;
    }
    const t = state.theme;
    const w = state.world;
    const mk = (tag, cls, text) => {
      const e = document.createElement(tag);
      if (cls) e.className = cls;
      if (text != null) e.textContent = text;
      return e;
    };

    const top = mk("div", "ins-top");
    const dot = mk("span", "ins-dot");
    dot.style.background = Colors.family(t, c.hue);
    const names = mk("div");
    const nameEl = mk("div", "ins-name", `Creature #${c.id}`);
    nameEl.tabIndex = -1;
    names.append(nameEl);
    const status = mk("div", "ins-status");
    names.appendChild(status);
    top.append(dot, names);

    const grid = mk("div", "ins-grid");
    const left = mk("div");
    left.appendChild(mk("h3", null, "Genes"));
    const s = w.snapshot();
    for (const g of ["speed", "size", "sense"]) {
      const row = mk("div", "gene-row");
      const lab = mk("span", null, GENE_LABEL[g]);
      if (!w.params.evolve[g]) lab.appendChild(mk("span", "lockmark", " locked"));
      const v = mk("span", "v", fmtX(c[g]));
      const bar = mk("div", "gbar");
      const [lo, hi] = GENES[g].chart;
      const pct = (x) => Math.max(0, Math.min(100, ((x - lo) / (hi - lo)) * 100));
      const fill = mk("div", "fill");
      fill.style.width = pct(c[g]) + "%";
      fill.style.background = t.gene[g];
      const avg = mk("div", "avg");
      avg.style.left = pct(s[g]) + "%";
      avg.title = `population average ${fmtX(s[g])}`;
      bar.append(fill, avg);
      bar.setAttribute("role", "img");
      bar.setAttribute("aria-label", `${GENE_LABEL[g]} ${fmtX(c[g])}; the population average is ${fmtX(s[g])}`);
      row.append(lab, v, bar);
      left.appendChild(row);
    }
    const hueRow = mk("div", "gene-row");
    const sw = mk("span", "swatch");
    sw.style.background = Colors.family(t, c.hue);
    const hv = mk("span", "v");
    hv.append(sw, ` ${Math.round(c.hue)}°`);
    hueRow.append(mk("span", null, "Colour"), hv, mk("span", "hint", "no effect on survival"));
    left.appendChild(hueRow);
    left.appendChild(mk("p", "ins-note", "The upright tick on each bar marks the population average."));

    const facts = mk("dl", "ins-facts");
    const fact = (k) => {
      facts.append(mk("dt", null, k));
      const dd = mk("dd");
      facts.appendChild(dd);
      return dd;
    };
    left.appendChild(mk("h3", null, "Life"));
    const refs = {
      status,
      energy: fact("Energy"),
      cost: fact("Burns"),
      meals: fact("Food eaten"),
      kids: fact("Babies"),
      desc: fact("Living descendants"),
      fam: fact("Founding family"),
    };
    left.appendChild(facts);

    const right = mk("div");
    right.appendChild(mk("h3", null, "Family line"));
    const table = mk("table", "family");
    const thead = mk("thead");
    const hr = mk("tr");
    for (const h of ["Who", "Gen", "Speed", "Size", "Sensing", "Babies"]) {
      const th = mk("th", null, h);
      th.scope = "col";
      hr.appendChild(th);
    }
    thead.appendChild(hr);
    table.appendChild(thead);
    const tbody = mk("tbody");
    const line = [c].concat(w.ancestors(c, 8));
    const names2 = ["This one", "Parent", "Grandparent", "Great-grandparent"];
    line.forEach((a, i) => {
      const tr = mk("tr", i === 0 ? "me" : null);
      const who = mk("td");
      const md = mk("span", "mini-dot");
      md.style.background = Colors.family(t, a.hue);
      who.appendChild(md);
      const label = names2[i] || `${i - 2}× great-grandparent`;
      if (i === 0) who.append(label);
      else {
        const b = mk("button", "linkish", label);
        b.type = "button";
        b.title = `Inspect creature #${a.id}` + (a.alive ? "" : " (no longer alive)");
        b.addEventListener("click", () => {
          select(a);
          // The inspector was rebuilt under the focused button: keep keyboard users in place.
          const name = document.querySelector("#inspector .ins-name");
          if (name) name.focus();
        });
        who.appendChild(b);
      }
      tr.append(who, mk("td", null, String(a.gen)), mk("td", null, fmtX(a.speed)), mk("td", null, fmtX(a.size)), mk("td", null, fmtX(a.sense)), mk("td", null, String(a.kids)));
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    const tableWrap = mk("div", "family-wrap");
    tableWrap.appendChild(table);
    right.appendChild(tableWrap);
    const more = c.gen - (line.length - 1);
    right.appendChild(
      mk(
        "p",
        "ins-note",
        (more > 0 ? `…and ${more} more generations back to one of the first creatures. ` : "") +
          "Click an ancestor to inspect it: rings on the map show all of its living descendants."
      )
    );
    grid.append(left, right);
    body.append(top, grid);
    insRefs = refs;
    updateInspector();
  }

  function updateInspector() {
    const c = state.selected, r = insRefs, w = state.world;
    if (!c || !r) return;
    if (c.alive) r.status.textContent = `Generation ${c.gen} · ${Math.round(c.age)} s old · alive`;
    else {
      r.status.replaceChildren();
      const sp = document.createElement("span");
      sp.className = "dead";
      const how = c.cause === "eaten" ? "eaten by a hunter" : c.cause === "starved" ? "starved" : "died of old age";
      sp.textContent = `${how[0].toUpperCase() + how.slice(1)} at ${fmtTime(c.died)}`;
      r.status.append(`Generation ${c.gen} · `, sp);
    }
    r.energy.textContent = c.alive ? `${c.energy.toFixed(2)} (has a baby at ${RULES.reproduceAt})` : "–";
    r.cost.textContent = `${c.cost.toFixed(3)} energy per second`;
    r.meals.textContent = `${c.meals} pellet${c.meals === 1 ? "" : "s"}`;
    r.kids.textContent = String(c.kids);
    r.desc.textContent = `${state.relatives.size} (ringed on the map)`;
    let fam = 0;
    for (const x of w.creatures) if (x.founder === c.founder) fam++;
    const pct = w.creatures.length ? Math.round((100 * fam) / w.creatures.length) : 0;
    r.fam.textContent = `#${c.founder}: ${fam} alive (${pct}% of everyone)`;
  }

  // ---------------------------------------------------------------------------
  // Data table + CSV
  // ---------------------------------------------------------------------------
  function renderTable() {
    state.lastTable = performance.now();
    const H = state.world.history;
    const tb = document.querySelector("#data-table tbody");
    tb.replaceChildren();
    const n = H.length;
    const rows = Math.min(n, 40);
    const seen = new Set();
    for (let k = 0; k < rows; k++) {
      const i = rows === 1 ? n - 1 : Math.round((k * (n - 1)) / (rows - 1));
      if (seen.has(i)) continue;
      seen.add(i);
      const tr = document.createElement("tr");
      const cells = [
        fmtTime(H.t[i]),
        fmtInt(H.cols.pop[i]),
        fmtInt(H.cols.families[i]),
        fmtInt(H.cols.hunters[i]),
        fmtX(H.cols.speed[i]),
        fmtX(H.cols.size[i]),
        fmtX(H.cols.sense[i]),
      ];
      cells.forEach((v, j) => {
        const td = document.createElement(j === 0 ? "th" : "td");
        if (j === 0) td.scope = "row";
        td.textContent = v;
        tr.appendChild(td);
      });
      tb.appendChild(tr);
    }
  }

  function downloadCsv() {
    const w = state.world, H = w.history;
    const cols = ["pop", "families", "hunters", "food", "gen", "speed", "speedSd", "size", "sizeSd", "sense", "senseSd"];
    const head = ["time_s", "creatures", "families", "hunters", "food", "avg_generation", "avg_speed", "sd_speed", "avg_size", "sd_size", "avg_sensing", "sd_sensing"];
    const lines = [head.join(",")];
    for (let i = 0; i < H.length; i++) {
      const row = [H.t[i].toFixed(1)];
      for (const c of cols) {
        const v = H.cols[c][i];
        row.push(v === v ? (Number.isInteger(v) ? String(v) : v.toFixed(4)) : "");
      }
      lines.push(row.join(","));
    }
    const blob = new Blob([lines.join("\n") + "\n"], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `evolvarium-${state.preset.id}-${state.seed}.csv`.replace(/[^\w.-]+/g, "_");
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // For the curious (and for tests): window.evolvarium gives console access.
  window.evolvarium = {
    get world() {
      return state.world;
    },
    state,
    select,
    setRunning,
    selectPreset: (id, opts) => selectPreset(PRESETS.find((p) => p.id === id), opts),
    /** Simulate `seconds` of time right now (paused or not), then redraw everything. */
    advance(seconds) {
      const w = state.world;
      const n = Math.round(seconds / RULES.dt);
      for (let i = 0; i < n && w.extinctAt === null; i++) w.step();
      state.acc = 0;
      hist.yMax = 0; // time jumped: let the histogram rescale at once
      view.draw(1, drawOpts());
      refreshUi(performance.now(), true);
      return w.time;
    },
  };

  init();
})();
