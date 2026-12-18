"""Run experiments headlessly in Microsoft Edge and print the results.

Usage:
    python dev/run_lab.py '{"runs":[{"preset":"speed","seed":"a","T":600,"every":60}]}'
    python dev/run_lab.py spec.json            # same, from a file
    python dev/run_lab.py --check              # every experiment on several seeds

It opens dev/lab.html with the spec in the URL hash, lets the page run the
simulations (no drawing), and reads the JSON summary back with --dump-dom.
Only the Python standard library is needed.
"""
import html
import json
import os
import pathlib
import re
import subprocess
import sys
import tempfile
import urllib.parse

EDGE = os.environ.get("BROWSER", r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe")
LAB = pathlib.Path(__file__).resolve().parent / "lab.html"


def run(spec, timeout=900):
    url = LAB.as_uri() + "#" + urllib.parse.quote(json.dumps(spec, separators=(",", ":")))
    with tempfile.TemporaryDirectory() as profile:
        proc = subprocess.run(
            [EDGE, "--headless=new", "--disable-gpu", "--no-first-run", f"--user-data-dir={profile}",
             "--allow-file-access-from-files", "--virtual-time-budget=1000", "--dump-dom", url],
            capture_output=True, text=True, timeout=timeout, encoding="utf-8")
    m = re.search(r'<pre id="out">(.*?)</pre>', proc.stdout, re.S)
    if not m:
        raise RuntimeError("no output from lab.html:\n" + proc.stdout[-2000:] + proc.stderr[-2000:])
    text = html.unescape(m.group(1))
    data = json.loads(text)
    if isinstance(data, dict) and data.get("error"):
        raise RuntimeError(data["error"])
    return data


def show(results, cols=("t", "pop", "food", "fam", "gen", "speed", "size", "sense", "speedSd", "sizeSd", "eaten", "esc", "starved", "old")):
    for r in results:
        print(f"== {r['name']} seed={r['seed']}  {r['msPerTick']} ms/tick  maxPop={r['maxPop']}  extinct={r['extinctAt']}")
        if r.get("markers"):
            print("   markers:", ", ".join(r["markers"]))
        print("   " + " ".join(f"{c:>7}" for c in cols))
        for row in r["rows"]:
            print("   " + " ".join(f"{row.get(c, ''):>7}" for c in cols))


if __name__ == "__main__":
    arg = sys.argv[1] if len(sys.argv) > 1 else '{"runs":[{"preset":"sandbox","seed":"a","T":300,"every":30}]}'
    if os.path.exists(arg):
        arg = pathlib.Path(arg).read_text()
    show(run(json.loads(arg)))
