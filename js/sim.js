/*
 * The simulation. No drawing code in here, so it can also run "headless"
 * (see dev/lab.html), which is how the experiments were tuned.
 *
 * The world in one paragraph:
 *   Food pellets appear at random. Creatures wander, steer to the nearest
 *   pellet they can sense, and eat it for energy. Every second alive costs
 *   energy, and the cost depends on their genes. A creature with enough
 *   energy splits off a baby whose genes are copied with small random
 *   mistakes (mutations). Creatures that run out of energy starve; the rest
 *   die of old age. Optional hunters chase and swallow creatures that are
 *   smaller than their bite limit. Nobody designs the creatures: whatever
 *   genes leave the most babies simply become more common.
 */
(function () {
  "use strict";
  const Evo = (window.Evo = window.Evo || {});
  const Rng = Evo.Rng;

  // ---------------------------------------------------------------------------
  // Rules of the world. Distances are in world units (the world is 1000 x 640),
  // times in seconds, energy in "pellets" (one food pellet = 1 energy).
  // ---------------------------------------------------------------------------
  const RULES = {
    worldW: 1000,
    worldH: 640,
    dt: 1 / 30, // one simulation tick

    baseSpeed: 40, // units per second when the speed gene is 1.0
    baseRadius: 6, // body radius when the size gene is 1.0
    baseSense: 60, // how far it can sense food when the sensing gene is 1.0
    wanderTurn: 6, // how wiggly the random walk is (radians per second, max)

    foodRadius: 2.5,
    foodEnergy: 1,
    maxFood: 900,

    // Energy cost per second = costMove * speed^2    (running: twice as fast costs 4x)
    //                        + costBody * size^3     (body upkeep: grows with volume)
    //                        + costSense * sensing   (running the senses)
    costMove: 0.05,
    costBody: 0.02,
    costSense: 0.03,

    birthEnergy: 1, // a newborn starts with this much
    reproduceAt: 2.2, // a creature splits when it has this much...
    reproduceCost: 1.2, // ...and loses this much doing it (the baby's 1.0 + 0.2 effort)
    lifespan: 60, // seconds, +-15% per creature
    maxCreatures: 1500, // safety cap so a huge food rate can't freeze the page

    hunter: {
      speed: 1.6, // x baseSpeed, faster than a normal creature
      size: 1.8, // x baseRadius (just for drawing and touching)
      sense: 1.8, // x baseSense
      biteLimit: 1.3, // can't swallow creatures whose size gene is at or above this...
      sureBite: 0.5, // ...always swallows ones this small, and in between the odds fall off evenly
      digest: 2, // seconds of rest after a meal
      missRest: 0.8, // seconds of rest after the prey wriggles free
      maxChase: 6, // seconds before it gives up on a chase...
      tiredRest: 1.5, // ...and rests this long
    },

    sampleEvery: 0.5, // seconds between chart samples (doubles as history grows)
    maxSamples: 1200,
  };

  /** The genes every creature carries. Speed, size and sensing are multipliers: 1.0 = "normal". */
  const GENES = {
    speed: { label: "Speed", min: 0.2, max: 4, unit: "x", chart: [0, 3] },
    size: { label: "Size", min: 0.5, max: 3, unit: "x", chart: [0.4, 2.4] },
    sense: { label: "Sensing", min: 0.2, max: 4, unit: "x", chart: [0, 3] },
    hue: { label: "Colour", min: 0, max: 360, unit: "°", chart: [0, 360], circular: true },
  };
  const TRAITS = ["speed", "size", "sense"];

  /** Knobs the user (or an experiment's timeline) can turn while it runs. */
  const DEFAULT_PARAMS = {
    foodRate: 30, // new pellets per second
    mutationRate: 0.25, // chance that each gene of a baby changes
    mutationStrength: 0.1, // typical size of a change (0.1 = about 10%)
    hunters: 0,
    evolve: { speed: true, size: true, sense: true, hue: true }, // which genes may mutate
  };

  const PARAM_INFO = {
    foodRate: { label: "Food", fmt: (v) => `${round(v)}/s` },
    mutationRate: { label: "Mutation chance", fmt: (v) => `${round(v * 100)}%` },
    mutationStrength: { label: "Mutation size", fmt: (v) => `${round(v * 100)}%` },
    hunters: { label: "Hunters", fmt: (v) => `${v}` },
  };

  function round(v) {
    return Math.round(v * 10) / 10;
  }

  function clampGene(name, v) {
    const g = GENES[name];
    return v < g.min ? g.min : v > g.max ? g.max : v;
  }

  /** Energy a creature burns per second, from its genes. */
  function energyCost(speed, size, sense) {
    return RULES.costMove * speed * speed + RULES.costBody * size * size * size + RULES.costSense * sense;
  }

  /** Chance that a hunter manages to swallow a creature of this size once it catches it. */
  function biteChance(size) {
    const H = RULES.hunter;
    if (size >= H.biteLimit) return 0;
    if (size <= H.sureBite) return 1;
    return (H.biteLimit - size) / (H.biteLimit - H.sureBite);
  }

  // ---------------------------------------------------------------------------
  // Creatures and hunters
  // ---------------------------------------------------------------------------
  class Creature {
    constructor(world, x, y, genes, parent, energy) {
      this.id = world.nextId++;
      this.parent = parent; // kept for the family line (null for the first creatures)
      this.founder = parent ? parent.founder : this.id;
      this.gen = parent ? parent.gen + 1 : 0;
      this.born = world.time;

      this.speed = genes.speed;
      this.size = genes.size;
      this.sense = genes.sense;
      this.hue = genes.hue;

      this.x = x;
      this.y = y;
      this.px = x; // position at the start of the tick (for smooth drawing)
      this.py = y;
      const d = world.rng.direction();
      this.dx = d[0];
      this.dy = d[1];

      this.energy = energy;
      this.age = 0;
      this.lifespan = RULES.lifespan * world.rng.range(0.85, 1.15);
      this.kids = 0;
      this.meals = 0;
      this.alive = true;
      this.cause = "";
      this.died = 0;

      this.target = null; // the food pellet it is heading for
      this.think = 0; // ticks until it looks around again
      this.fleeing = false;

      // Derived from the genes once, at birth.
      this.r = RULES.baseRadius * this.size;
      this.v = RULES.baseSpeed * this.speed;
      this.senseR = Math.max(RULES.baseSense * this.sense, this.r + RULES.foodRadius + 2);
      this.cost = energyCost(this.speed, this.size, this.sense);
      this.edible = this.size < RULES.hunter.biteLimit;
    }
  }

  class Hunter {
    constructor(world, x, y) {
      this.id = world.nextHunterId++;
      this.x = x;
      this.y = y;
      this.px = x;
      this.py = y;
      const d = world.rng.direction();
      this.dx = d[0];
      this.dy = d[1];
      this.prey = null;
      this.chase = 0;
      this.rest = 0;
      this.think = 0;
      this.kills = 0;
      this.misses = 0;
      this.ignore = null; // the last creature that wriggled free (left alone for a few seconds)
      this.ignoreUntil = 0;
      this.r = RULES.baseRadius * RULES.hunter.size;
      this.v = RULES.baseSpeed * RULES.hunter.speed;
      this.senseR = RULES.baseSense * RULES.hunter.sense;
    }
  }

  // ---------------------------------------------------------------------------
  // Food lives in a spatial grid, so "nearest pellet" only checks nearby cells
  // instead of every pellet in the world. This is what keeps it fast with
  // hundreds of creatures.
  // ---------------------------------------------------------------------------
  class FoodGrid {
    constructor(w, h, cell) {
      this.cell = cell;
      this.cols = Math.ceil(w / cell);
      this.rows = Math.ceil(h / cell);
      this.cells = [];
      for (let i = 0; i < this.cols * this.rows; i++) this.cells.push([]);
      this.count = 0;
    }

    cellOf(x, y) {
      const cx = Math.min(this.cols - 1, Math.max(0, (x / this.cell) | 0));
      const cy = Math.min(this.rows - 1, Math.max(0, (y / this.cell) | 0));
      return cy * this.cols + cx;
    }

    add(f) {
      f.cell = this.cellOf(f.x, f.y);
      this.cells[f.cell].push(f);
      this.count++;
    }

    remove(f) {
      const arr = this.cells[f.cell];
      const i = arr.indexOf(f);
      if (i < 0) return;
      arr[i] = arr[arr.length - 1];
      arr.pop();
      this.count--;
    }

    /** Nearest pellet within maxR of (x, y), searching rings of cells outward. */
    nearest(x, y, maxR) {
      const cs = this.cell, cols = this.cols, rows = this.rows;
      const cx = Math.min(cols - 1, Math.max(0, (x / cs) | 0));
      const cy = Math.min(rows - 1, Math.max(0, (y / cs) | 0));
      let best = null;
      let bestD2 = maxR * maxR;
      const maxRing = Math.ceil(maxR / cs);
      for (let ring = 0; ring <= maxRing; ring++) {
        if (best !== null && ring > 1) {
          const minD = (ring - 1) * cs; // nothing in this ring can be closer than this
          if (minD * minD >= bestD2) break;
        }
        const y0 = cy - ring, y1 = cy + ring, x0 = cx - ring, x1 = cx + ring;
        for (let gy = y0; gy <= y1; gy++) {
          if (gy < 0 || gy >= rows) continue;
          const fullRow = gy === y0 || gy === y1;
          const stride = fullRow || ring === 0 ? 1 : x1 - x0; // middle rows: only the two ends
          for (let gx = x0; gx <= x1; gx += stride) {
            if (gx < 0 || gx >= cols) continue;
            const arr = this.cells[gy * cols + gx];
            for (let k = 0; k < arr.length; k++) {
              const f = arr[k];
              const dx = f.x - x, dy = f.y - y;
              const d2 = dx * dx + dy * dy;
              if (d2 < bestD2) {
                bestD2 = d2;
                best = f;
              }
            }
          }
        }
      }
      return best;
    }

    forEach(fn) {
      for (const arr of this.cells) for (let k = 0; k < arr.length; k++) fn(arr[k]);
    }
  }

  // ---------------------------------------------------------------------------
  // Chart history: one sample every `every` seconds. When it gets long, pairs
  // of samples are averaged so the whole run always fits in memory.
  // ---------------------------------------------------------------------------
  class History {
    constructor(every, max) {
      this.every = every;
      this.max = max;
      this.nextAt = 0;
      this.t = [];
      this.cols = {};
    }

    push(t, sample) {
      this.t.push(t);
      for (const k in sample) (this.cols[k] || (this.cols[k] = [])).push(sample[k]);
      this.nextAt = t + this.every;
      if (this.t.length >= this.max) this.halve();
    }

    halve() {
      const half = (arr) => {
        const out = [];
        let i = 0;
        for (; i + 1 < arr.length; i += 2) {
          const a = arr[i], b = arr[i + 1];
          out.push(a !== a ? b : b !== b ? a : (a + b) / 2); // NaN-safe average
        }
        if (i < arr.length) out.push(arr[i]);
        return out;
      };
      this.t = half(this.t);
      for (const k in this.cols) this.cols[k] = half(this.cols[k]);
      this.every *= 2;
    }

    get length() {
      return this.t.length;
    }
  }

  // ---------------------------------------------------------------------------
  // The world
  // ---------------------------------------------------------------------------
  class World {
    /**
     * setup = {
     *   seed:     any string; same seed + same settings = same run
     *   params:   overrides for DEFAULT_PARAMS
     *   init:     { count, food, genes: { speed, size, sense: number | [mean, spread], hue } }
     *   timeline: [{ t: seconds, set: { param: value }, label }]  (scripted changes)
     * }
     */
    constructor(setup) {
      setup = setup || {};
      this.seed = String(setup.seed == null ? "evolvarium" : setup.seed);
      this.rng = new Rng(this.seed);
      this.params = mergeParams(setup.params);
      this.W = RULES.worldW;
      this.H = RULES.worldH;
      this.tick = 0;
      this.time = 0;
      this.nextId = 1;
      this.nextHunterId = 1;
      this.creatures = [];
      this.hunters = [];
      this.food = new FoodGrid(this.W, this.H, 40);
      this.foodAcc = 0;
      this.totals = { born: 0, starved: 0, oldAge: 0, eaten: 0, escaped: 0, childless: 0 };
      this.fx = []; // recent births and deaths, for the renderer's little animations
      this.fxOn = false;
      this.markers = []; // labelled moments on the charts
      this.timeline = (setup.timeline || []).slice().sort((a, b) => a.t - b.t);
      this.timelineAt = 0;
      this.onTimeline = null; // callback(event) when the timeline changes a setting
      this.history = new History(RULES.sampleEvery, RULES.maxSamples);
      this.extinctAt = null;
      this.founders = 0;
      populate(this, setup.init || {});
      this.syncHunters();
      this.record();
    }

    /** Advance the world by one tick (1/30 s). */
    step() {
      const dt = RULES.dt;
      this.runTimeline();
      this.growFood(dt);
      this.moveHunters(dt);
      this.moveCreatures(dt);
      this.tick++;
      this.time = this.tick * dt;
      if (this.time >= this.history.nextAt - 1e-9) this.record();
      if (this.creatures.length === 0 && this.extinctAt === null) this.extinctAt = this.time;
    }

    runTimeline() {
      while (this.timelineAt < this.timeline.length && this.timeline[this.timelineAt].t <= this.time + 1e-9) {
        const ev = this.timeline[this.timelineAt++];
        const set = ev.set || {};
        for (const k in set) {
          if (k === "evolve") Object.assign(this.params.evolve, set[k]);
          else this.params[k] = set[k];
        }
        if ("hunters" in set) this.syncHunters();
        if (ev.label) this.markers.push({ t: this.time, label: ev.label, kind: "preset" });
        if (this.onTimeline) this.onTimeline(ev);
      }
    }

    growFood(dt) {
      this.foodAcc += this.params.foodRate * dt;
      while (this.foodAcc >= 1) {
        this.foodAcc -= 1;
        if (this.food.count < RULES.maxFood) this.spawnFood();
      }
    }

    spawnFood() {
      const m = 6;
      this.food.add({ x: this.rng.range(m, this.W - m), y: this.rng.range(m, this.H - m), alive: true, cell: 0 });
    }

    moveHunters(dt) {
      const HR = RULES.hunter;
      const list = this.creatures;
      for (const h of this.hunters) {
        h.px = h.x;
        h.py = h.y;
        if (h.rest > 0) {
          h.rest -= dt;
          this.wander(h, dt, h.v * 0.35);
          continue;
        }
        let p = h.prey;
        if (p && (!p.alive || h.chase > HR.maxChase)) {
          if (p.alive) h.rest = HR.tiredRest; // it got away
          h.prey = p = null;
          h.chase = 0;
          if (h.rest > 0) continue;
        }
        if (!p && --h.think <= 0) {
          h.think = 3;
          let bestD2 = h.senseR * h.senseR;
          const skip = this.time < h.ignoreUntil ? h.ignore : null;
          for (let i = 0; i < list.length; i++) {
            const c = list[i];
            if (!c.alive || !c.edible || c === skip) continue;
            const dx = c.x - h.x, dy = c.y - h.y;
            const d2 = dx * dx + dy * dy;
            if (d2 < bestD2) {
              bestD2 = d2;
              p = c;
            }
          }
          h.prey = p;
          h.chase = 0;
        }
        if (p) {
          const dx = p.x - h.x, dy = p.y - h.y;
          const d = Math.sqrt(dx * dx + dy * dy) || 1e-6;
          h.dx = dx / d;
          h.dy = dy / d;
          const stepLen = h.v * dt;
          if (d <= h.r + p.r + stepLen) {
            h.x += h.dx * Math.max(0, d - h.r - p.r);
            h.y += h.dy * Math.max(0, d - h.r - p.r);
            if (this.rng.next() < biteChance(p.size)) {
              this.kill(p, "eaten");
              h.kills++;
              h.rest = HR.digest;
            } else {
              // Too big to get down in one go: it wriggles free.
              h.misses++;
              this.totals.escaped++;
              h.rest = HR.missRest;
              h.ignore = p;
              h.ignoreUntil = this.time + 3;
              if (this.fxOn) this.pushFx("escape", p);
            }
            h.prey = null;
            h.chase = 0;
          } else {
            h.x += h.dx * stepLen;
            h.y += h.dy * stepLen;
            h.chase += dt;
          }
          this.keepInside(h);
        } else {
          this.wander(h, dt, h.v * 0.55);
        }
      }
    }

    moveCreatures(dt) {
      const list = this.creatures;
      const n = list.length; // babies born this tick start moving next tick
      const hunters = this.hunters;
      const reach = RULES.foodRadius;
      for (let i = 0; i < n; i++) {
        const c = list[i];
        if (!c.alive) continue; // swallowed by a hunter this tick
        c.px = c.x;
        c.py = c.y;
        const stepLen = c.v * dt;

        // 1. Danger first: run from the nearest hunter it can sense (if it is small enough to be eaten).
        let threat = null;
        if (c.edible && hunters.length) {
          let bestD2 = c.senseR * c.senseR;
          for (let k = 0; k < hunters.length; k++) {
            const h = hunters[k];
            const dx = c.x - h.x, dy = c.y - h.y;
            const d2 = dx * dx + dy * dy;
            if (d2 < bestD2) {
              bestD2 = d2;
              threat = h;
            }
          }
        }

        if (threat) {
          const dx = c.x - threat.x, dy = c.y - threat.y;
          const d = Math.sqrt(dx * dx + dy * dy) || 1e-6;
          c.dx = dx / d;
          c.dy = dy / d;
          c.x += c.dx * stepLen;
          c.y += c.dy * stepLen;
          this.keepInside(c);
          c.fleeing = true;
          c.target = null;
          c.think = 0;
        } else {
          // 2. Otherwise food: head for the nearest pellet it can sense, or wander.
          c.fleeing = false;
          if (c.target && !c.target.alive) {
            c.target = null;
            c.think = 0;
          }
          if (--c.think <= 0) {
            c.target = this.food.nearest(c.x, c.y, c.senseR);
            c.think = c.target ? 10 : 4;
          }
          const f = c.target;
          if (f) {
            const dx = f.x - c.x, dy = f.y - c.y;
            const d = Math.sqrt(dx * dx + dy * dy) || 1e-6;
            c.dx = dx / d;
            c.dy = dy / d;
            if (d <= c.r + reach + stepLen) {
              const move = Math.max(0, d - c.r);
              c.x += c.dx * Math.min(move, stepLen);
              c.y += c.dy * Math.min(move, stepLen);
              this.eat(c, f);
            } else {
              c.x += c.dx * stepLen;
              c.y += c.dy * stepLen;
            }
            this.keepInside(c);
          } else {
            this.wander(c, dt, c.v);
          }
        }

        // 3. Living costs energy. Out of energy = starved; too old = dies.
        c.energy -= c.cost * dt;
        c.age += dt;
        if (c.energy <= 0) {
          this.kill(c, "starved");
          continue;
        }
        if (c.age >= c.lifespan) {
          this.kill(c, "old age");
          continue;
        }

        // 4. Enough energy: have a baby.
        if (c.energy >= RULES.reproduceAt && list.length < RULES.maxCreatures) this.reproduce(c);
      }

      // Remove the dead (keeping the order, so runs stay repeatable).
      let w = 0;
      for (let i = 0; i < list.length; i++) if (list[i].alive) list[w++] = list[i];
      list.length = w;
    }

    eat(c, f) {
      this.food.remove(f);
      f.alive = false;
      c.energy += RULES.foodEnergy;
      c.meals++;
      c.target = null;
      c.think = 0;
    }

    reproduce(parent) {
      parent.energy -= RULES.reproduceCost;
      parent.kids++;
      const genes = {
        speed: this.mutate("speed", parent.speed),
        size: this.mutate("size", parent.size),
        sense: this.mutate("sense", parent.sense),
        hue: this.mutateHue(parent.hue),
      };
      const d = this.rng.direction();
      const child = new Creature(this, parent.x + d[0] * parent.r, parent.y + d[1] * parent.r, genes, parent, RULES.birthEnergy);
      this.keepInside(child);
      child.px = child.x;
      child.py = child.y;
      this.creatures.push(child);
      this.totals.born++;
      if (this.fxOn) this.pushFx("birth", child);
    }

    /** Copy a gene with a possible mistake: multiply by a random factor around 1. */
    mutate(name, value) {
      const P = this.params;
      if (P.evolve[name] && this.rng.next() < P.mutationRate) {
        value *= Math.exp(P.mutationStrength * this.rng.gauss());
      }
      return clampGene(name, value);
    }

    mutateHue(hue) {
      const P = this.params;
      if (P.evolve.hue && this.rng.next() < P.mutationRate) {
        hue += P.mutationStrength * 120 * this.rng.gauss();
        hue = ((hue % 360) + 360) % 360;
      }
      return hue;
    }

    kill(c, cause) {
      c.alive = false;
      c.cause = cause;
      c.died = this.time;
      c.target = null;
      if (cause === "starved") this.totals.starved++;
      else if (cause === "eaten") this.totals.eaten++;
      else this.totals.oldAge++;
      if (c.kids === 0) this.totals.childless++;
      if (this.fxOn) this.pushFx(cause === "eaten" ? "eaten" : "death", c);
    }

    pushFx(type, c) {
      this.fx.push({ type, x: c.x, y: c.y, r: c.r, hue: c.hue, t: this.time });
      if (this.fx.length > 400) this.fx.splice(0, this.fx.length - 400);
    }

    wander(a, dt, speed) {
      const turn = (this.rng.next() * 2 - 1) * RULES.wanderTurn * dt;
      const cos = 1 - (turn * turn) / 2, sin = turn; // small-angle rotation
      const nx = a.dx * cos - a.dy * sin;
      const ny = a.dx * sin + a.dy * cos;
      const len = Math.sqrt(nx * nx + ny * ny);
      a.dx = nx / len;
      a.dy = ny / len;
      a.x += a.dx * speed * dt;
      a.y += a.dy * speed * dt;
      this.keepInside(a);
    }

    keepInside(a) {
      const r = a.r;
      if (a.x < r) {
        a.x = r;
        if (a.dx < 0) a.dx = -a.dx;
      } else if (a.x > this.W - r) {
        a.x = this.W - r;
        if (a.dx > 0) a.dx = -a.dx;
      }
      if (a.y < r) {
        a.y = r;
        if (a.dy < 0) a.dy = -a.dy;
      } else if (a.y > this.H - r) {
        a.y = this.H - r;
        if (a.dy > 0) a.dy = -a.dy;
      }
    }

    syncHunters() {
      const want = Math.max(0, Math.round(this.params.hunters));
      while (this.hunters.length < want) {
        this.hunters.push(new Hunter(this, this.rng.range(40, this.W - 40), this.rng.range(40, this.H - 40)));
      }
      while (this.hunters.length > want) this.hunters.pop();
    }

    /** Change a setting from the UI. It is marked on the charts so you can see its effect. */
    setParam(key, value) {
      const old = this.params[key];
      if (old === value) return;
      this.params[key] = value;
      if (key === "hunters") this.syncHunters();
      const info = PARAM_INFO[key];
      if (info) this.markUser(key, `${info.label} ${info.fmt(value)}`);
    }

    setEvolve(gene, on) {
      if (this.params.evolve[gene] === on) return;
      this.params.evolve[gene] = on;
      this.markUser("evolve-" + gene, `${GENES[gene].label} ${on ? "unlocked" : "locked"}`);
    }

    /** User changes close together (dragging a slider) share one chart marker. */
    markUser(key, label) {
      const last = this.markers[this.markers.length - 1];
      if (last && last.kind === "user" && last.key === key && this.time - last.t < 3) {
        last.label = label;
        return;
      }
      this.markers.push({ t: this.time, label, kind: "user", key });
    }

    record() {
      this.history.push(this.time, this.snapshot());
    }

    /** Averages and spreads of the living population, used by the charts and the stats line. */
    snapshot() {
      const list = this.creatures;
      const n = list.length;
      const s = { pop: n, hunters: this.hunters.length, food: this.food.count, families: 0, gen: 0 };
      const founders = new Set();
      let gen = 0;
      const sum = { speed: 0, size: 0, sense: 0 };
      const sq = { speed: 0, size: 0, sense: 0 };
      for (let i = 0; i < n; i++) {
        const c = list[i];
        founders.add(c.founder);
        gen += c.gen;
        sum.speed += c.speed; sq.speed += c.speed * c.speed;
        sum.size += c.size; sq.size += c.size * c.size;
        sum.sense += c.sense; sq.sense += c.sense * c.sense;
      }
      s.families = founders.size;
      s.gen = n ? gen / n : NaN;
      for (const g of TRAITS) {
        const mean = n ? sum[g] / n : NaN;
        s[g] = mean;
        s[g + "Sd"] = n ? Math.sqrt(Math.max(0, sq[g] / n - mean * mean)) : NaN;
      }
      return s;
    }

    /** Counts of living creatures per bin of one gene. Values outside the range land in the end bins. */
    histogram(gene, bins) {
      const [lo, hi] = GENES[gene].chart;
      const counts = new Array(bins).fill(0);
      const w = (hi - lo) / bins;
      for (const c of this.creatures) {
        let b = Math.floor((c[gene] - lo) / w);
        if (b < 0) b = 0;
        else if (b >= bins) b = bins - 1;
        counts[b]++;
      }
      return { lo, hi, counts };
    }

    /** The creature under a point (for clicking), or null. */
    creatureAt(x, y, slop) {
      let best = null;
      let bestD2 = Infinity;
      for (const c of this.creatures) {
        const dx = c.x - x, dy = c.y - y;
        const d2 = dx * dx + dy * dy;
        const lim = c.r + slop;
        if (d2 <= lim * lim && d2 < bestD2) {
          bestD2 = d2;
          best = c;
        }
      }
      return best;
    }

    /** Parent, grandparent, ... (up to `max` steps back). */
    ancestors(c, max) {
      const out = [];
      let p = c.parent;
      while (p && out.length < max) {
        out.push(p);
        p = p.parent;
      }
      return out;
    }

    /** Living creatures that descend from c (children, grandchildren, ...). */
    descendants(c) {
      const out = [];
      for (const x of this.creatures) {
        const steps = x.gen - c.gen;
        if (steps <= 0 || steps > 500) continue;
        let p = x;
        for (let k = 0; k < steps && p; k++) p = p.parent;
        if (p === c) out.push(x);
      }
      return out;
    }

    stats() {
      return this.snapshot();
    }
  }

  function mergeParams(over) {
    const p = Object.assign({}, DEFAULT_PARAMS, over || {});
    p.evolve = Object.assign({}, DEFAULT_PARAMS.evolve, (over && over.evolve) || {});
    return p;
  }

  /** Create the first creatures and some food. */
  function populate(world, init) {
    const rng = world.rng;
    const count = init.count == null ? 60 : init.count;
    const g = init.genes || {};
    const pick = (spec) => {
      if (spec == null) spec = [1, 0.15];
      if (typeof spec === "number") return spec;
      return spec[0] * Math.exp(spec[1] * rng.gauss());
    };
    for (let i = 0; i < count; i++) {
      const genes = {
        speed: clampGene("speed", pick(g.speed)),
        size: clampGene("size", pick(g.size)),
        sense: clampGene("sense", pick(g.sense)),
        hue: pickHue(g.hue, i, count, rng),
      };
      const x = rng.range(20, world.W - 20);
      const y = rng.range(20, world.H - 20);
      const c = new Creature(world, x, y, genes, null, RULES.birthEnergy + rng.range(0, 1));
      c.age = rng.range(0, c.lifespan * 0.5); // mixed ages, so they don't all die at once
      world.creatures.push(c);
    }
    world.founders = count;
    const food = init.food == null ? 200 : init.food;
    for (let i = 0; i < food; i++) world.spawnFood();
  }

  function pickHue(spec, i, count, rng) {
    if (spec == null || spec === "rainbow") return rng.range(0, 360);
    if (spec === "spectrum") return ((i + rng.range(0, 0.6)) * 360) / count; // evenly spread colours
    if (typeof spec === "number") return (spec + 8 * rng.gauss() + 360) % 360;
    return (spec[0] + spec[1] * rng.gauss() + 360) % 360;
  }

  Evo.RULES = RULES;
  Evo.GENES = GENES;
  Evo.TRAITS = TRAITS;
  Evo.DEFAULT_PARAMS = DEFAULT_PARAMS;
  Evo.PARAM_INFO = PARAM_INFO;
  Evo.energyCost = energyCost;
  Evo.biteChance = biteChance;
  Evo.World = World;
})();
