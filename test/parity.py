"""Byte-parity of site/js/filters.js against the Python reference (nc_ref).

    python -I test/parity.py --ref path/to/reference --pdf a.pdf:1 --pdf b.pdf:19 --light-pdf light.pdf:1

--light-pdf pages are already light (white-background slides). Smart Invert in "auto" mode leaves
them un-inverted, so their expected output is the reference run without "invert"; cases that set
invertMode explicitly (force/skip/keep) still match the reference exactly.
"""
import argparse, json, os, shutil, subprocess, sys, tempfile
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))

def expected_message(m, light):
    """The reference message whose output the site must reproduce for this page."""
    m = json.loads(json.dumps(m))
    if light and (m.get("finalTouch") or {}).get("invertMode", "auto") == "auto":
        m["filters"] = [f for f in m["filters"] if f != "invert"]
    return m

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--ref", required=True, help="folder containing nc_ref and tests/compare_worker.py")
    ap.add_argument("--pdf", action="append", required=True, help="path.pdf:page[:scale]")
    ap.add_argument("--light-pdf", action="append", default=[], help="path.pdf:page[:scale] of an already-light page")
    a = ap.parse_args()
    sys.path.insert(0, a.ref)
    from nc_ref.filters import process_page
    from tests.compare_worker import CASES, render, synthetic_blank
    work = tempfile.mkdtemp(prefix="parity-", dir=HERE)
    total = bad = 0
    try:
        sources = []
        for spec, light in [(s, False) for s in a.pdf] + [(s, True) for s in a.light_pdf]:
            p, page, *sc = spec.rsplit(":", 2) if spec.count(":") >= 2 and not spec[1:3] == ":\\" else (spec.rsplit(":", 1) + [])
            sources.append((f"{'light:' if light else ''}{os.path.basename(p)}#{page}", render(p, int(page), float(sc[0]) if sc else 1.0), light))
        sources.append(("blank", synthetic_blank(), False))
        for name, page, light in sources:
            h, w = page.shape[:2]
            page.tofile(os.path.join(work, "in.rgba"))
            job = {"cases": [{"input": "in.rgba", "output": f"{c}.rgba", "width": w, "height": h, "message": m} for c, m in CASES.items()]}
            with open(os.path.join(work, "job.json"), "w") as f: json.dump(job, f)
            subprocess.run(["node", os.path.join(HERE, "run_filters.mjs"), os.path.join(work, "job.json")], check=True)
            ms = {r["output"]: r["ms"] for r in json.load(open(os.path.join(work, "js_results.json")))}
            for c, m in CASES.items():
                ref = process_page(page.copy(), expected_message(m, light))
                got = np.fromfile(os.path.join(work, f"{c}.rgba"), np.uint8).reshape(h, w, 4)
                diff = np.abs(ref.astype(int) - got.astype(int)).max(-1)
                n = int((diff > 0).sum()); total += 1; bad += n > 0
                print(f"{'OK ' if n == 0 else 'DIFF'} {name:28s} {c:24s} mismatched={n:>7} max={int(diff.max()):>3} js={ms[f'{c}.rgba']:7.1f}ms")
    finally:
        shutil.rmtree(work, ignore_errors=True)
    print(f"\n{total - bad}/{total} cases byte-identical")
    return 1 if bad else 0

if __name__ == "__main__":
    sys.exit(main())
