"""Check that every experiment shows the trend its explanation promises, on many seeds.

    python dev/check_presets.py            # 6 seeds per experiment
    python dev/check_presets.py 12         # more seeds

Each experiment runs headlessly (dev/lab.html in Edge) and is tested against
the claim in its text, for example "speed falls to a sweet spot" or "size
climbs while the hunters are around and shrinks after they leave".
"""
import sys

import run_lab


def at(rows, t):
    """The row closest to time t."""
    return min(rows, key=lambda r: abs(r["t"] - t))


def rate(rows, key, t0, t1):
    """How much a running total grew per second between t0 and t1."""
    a, b = at(rows, t0), at(rows, t1)
    return (b[key] - a[key]) / max(1, b["t"] - a["t"])


def check_sandbox(r):
    rows, end = r["rows"], r["rows"][-1]
    return [
        ("never goes extinct", r["extinctAt"] is None),
        ("population settles between 100 and 600", 100 <= end["pop"] <= 600),
        ("no gene runs off to an extreme", all(0.6 <= end[g] <= 2.0 for g in ("speed", "size", "sense"))),
    ]


def check_speed_fast(r):
    rows = r["rows"]
    s0, s300, end = rows[0]["speed"], at(rows, 300)["speed"], rows[-1]["speed"]
    return [
        ("speed falls by a quarter within 300 s", s300 < 0.75 * s0),
        ("ends at a sweet spot between 1.1 and 1.9", 1.1 <= end <= 1.9),
        ("population grows as they get efficient", rows[-1]["pop"] > at(rows, 60)["pop"]),
    ]


def check_speed_slow(r):
    rows = r["rows"]
    s0, end = rows[0]["speed"], rows[-1]["speed"]
    return [
        ("speed more than doubles", end > 2.5 * s0),
        ("ends at the same sweet spot (1.1 to 1.9)", 1.1 <= end <= 1.9),
    ]


def check_mutation(r):
    rows = r["rows"]
    z = lambda t: at(rows, t)["size"]
    return [
        ("nothing changes while mutation is off", abs(z(60) - z(0)) < 0.01),
        ("size climbs once mutation is on (+0.25)", z(480) - z(60) > 0.25),
        ("too much mutation loses the gain (-0.15)", z(720) < z(480) - 0.15),
        ("hunters catch more again afterwards", rate(rows, "eaten", 600, 720) > rate(rows, "eaten", 360, 480)),
    ]


def check_hunters(r):
    rows = r["rows"]
    z = lambda t: at(rows, t)["size"]
    return [
        ("size climbs while hunters hunt (+0.35)", z(480) - z(0) > 0.35),
        ("size shrinks after they leave (-0.15)", z(900) < z(480) - 0.15),
    ]


def check_drift(r):
    rows = r["rows"]
    return [
        ("families drop below 20 by 300 s", at(rows, 300)["fam"] < 20),
        ("6 or fewer families left at the end", rows[-1]["fam"] <= 6),
        ("population stays steady (60-200)", all(60 <= row["pop"] <= 200 for row in rows[2:])),
    ]


EXPERIMENTS = [
    ("sandbox", None, 900, check_sandbox),
    ("speed", None, 900, check_speed_fast),
    ("speed", 0, 900, check_speed_slow),
    ("mutation", None, 720, check_mutation),
    ("hunters", None, 900, check_hunters),
    ("drift", None, 900, check_drift),
]


def main():
    n = int(sys.argv[1]) if len(sys.argv) > 1 else 6
    only = sys.argv[2] if len(sys.argv) > 2 else None
    seeds = ["preset"] + [f"check-{i}" for i in range(1, n)]
    failures = 0
    for preset, variant, T, check in EXPERIMENTS:
        if only and preset != only:
            continue
        runs = []
        for s in seeds:
            run = {"preset": preset, "T": T, "every": 30, "seed": s}
            if variant is not None:
                run["variant"] = variant
            runs.append(run)
        # The preset's own seed is looked up by lab.html when seed == "preset".
        results = run_lab.run({"runs": runs, "presetSeed": True})
        name = preset + (f" (variant {variant})" if variant is not None else "")
        passed = 0
        lines = []
        for r in results:
            outcome = check(r)
            ok = all(v for _, v in outcome)
            passed += ok
            if not ok:
                bad = "; ".join(label for label, v in outcome if not v)
                lines.append(f"    seed {r['seed']}: FAILED {bad}")
        print(f"{name:22} {passed}/{len(results)} seeds pass")
        for line in lines:
            print(line)
        failures += len(results) - passed
    print("ALL GOOD" if failures == 0 else f"{failures} failing runs")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
