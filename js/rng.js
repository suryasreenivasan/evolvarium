/*
 * Seeded random numbers.
 *
 * Math.random() gives a different run every time. This generator (sfc32) is
 * fed from a seed string instead, so the same seed + the same settings always
 * replays the exact same run: same food, same mutations, same winners.
 */
(function () {
  "use strict";
  const Evo = (window.Evo = window.Evo || {});

  // Turn any string into two 32-bit numbers (cyrb53-style string hash).
  function hashString(str) {
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return [h1 >>> 0, h2 >>> 0];
  }

  class Rng {
    constructor(seed) {
      const s = String(seed);
      const [a, b] = hashString(s);
      const [c, d] = hashString(s + "/evolvarium");
      this.a = a; this.b = b; this.c = c; this.d = d;
      for (let i = 0; i < 12; i++) this.next(); // mix the state a little
    }

    /** Uniform number in [0, 1). */
    next() {
      let a = this.a, b = this.b, c = this.c, d = this.d;
      const t = (((a + b) | 0) + d) | 0;
      d = (d + 1) | 0;
      a = b ^ (b >>> 9);
      b = (c + (c << 3)) | 0;
      c = (c << 21) | (c >>> 11);
      c = (c + t) | 0;
      this.a = a; this.b = b; this.c = c; this.d = d;
      return (t >>> 0) / 4294967296;
    }

    range(lo, hi) { return lo + (hi - lo) * this.next(); }

    /** Integer in [0, n). */
    int(n) { return Math.floor(this.next() * n); }

    /** Bell-curve number: mean 0, standard deviation 1 (Marsaglia polar method). */
    gauss() {
      let u, v, s;
      do {
        u = this.next() * 2 - 1;
        v = this.next() * 2 - 1;
        s = u * u + v * v;
      } while (s >= 1 || s === 0);
      return u * Math.sqrt((-2 * Math.log(s)) / s);
    }

    /** Random unit vector, without trig. */
    direction() {
      let x, y, s;
      do {
        x = this.next() * 2 - 1;
        y = this.next() * 2 - 1;
        s = x * x + y * y;
      } while (s > 1 || s < 1e-4);
      s = Math.sqrt(s);
      return [x / s, y / s];
    }
  }

  /** A short, friendly random seed like "maple-482". */
  const WORDS = ["maple", "otter", "comet", "fern", "pebble", "ember", "tidal", "moss", "lumen", "drift",
    "coral", "spore", "quartz", "willow", "nova", "brook", "cinder", "plume", "kelp", "aster"];
  function randomSeed() {
    return WORDS[Math.floor(Math.random() * WORDS.length)] + "-" + (100 + Math.floor(Math.random() * 900));
  }

  Evo.Rng = Rng;
  Evo.randomSeed = randomSeed;
})();
