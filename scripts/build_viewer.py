#!/usr/bin/env python3
"""
build_viewer.py - bundle the 3D viewer into ONE self-contained HTML file.

Everything is inlined: three.js, OrbitControls, the app, and the property data.
No CDN, no npm install, no web server. The client double-clicks the file and it
opens. That matters more than it sounds - a build step is where a tool stops
getting used.

    # once, to grab the library (only needed the first time):
    curl -sL -o vendor/three.core.js   https://unpkg.com/three@0.185.1/build/three.core.js
    curl -sL -o vendor/three.module.js https://unpkg.com/three@0.185.1/build/three.module.js
    curl -sL -o vendor/orbit.js        https://unpkg.com/three@0.185.1/examples/jsm/controls/OrbitControls.js

    python3 build_viewer.py --data ./kings-creek --out kings-creek-3d.html
"""
import argparse, json, math, os
from pathlib import Path

HERE = Path(__file__).resolve().parent
VIEWER = HERE.parent / "assets" / "viewer"
VENDOR = HERE.parent / "vendor"
VERSION_FILE = HERE.parent / "VERSION"
VERSION = VERSION_FILE.read_text().strip() if VERSION_FILE.exists() else "0.0.0"


def pack(data_dir, name):
    t = json.load(open(Path(data_dir) / "terrain.json"))
    tr = json.load(open(Path(data_dir) / "trees.json"))
    bp = Path(data_dir) / "boundary.json"
    cp = Path(data_dir) / "context.json"
    m = t["meta"]
    H = t["heights_ft"]
    w, s, e, n = m["bbox"]
    flat = [int(round(v)) for row in H for v in row]
    tu = [round((x["lon"] - w) / (e - w), 4) for x in tr]
    tv = [round((n - x["lat"]) / (n - s), 4) for x in tr]
    th = [round(x["height_ft"], 1) for x in tr]
    ring, gates, cabin, placeholder, parcel = [], [], None, True, None
    if bp.exists():
        b = json.load(open(bp))
        ring = b.get("ring", []); gates = b.get("gates", [])
        cabin = b.get("cabin"); placeholder = b.get("placeholder", True)
        parcel = b.get("parcel")
    if not ring:   # fall back to the bounding box so the app still runs
        ring = [[w, s], [e, s], [e, n], [w, n]]
    ctx = json.load(open(cp)) if cp.exists() else {"roads": [], "streams": [], "waterbodies": []}
    wp = Path(data_dir) / "wishlist.json"
    wish, custom = [], {}
    if wp.exists():
        w = json.load(open(wp))
        wish = w.get("wish", []); custom = w.get("custom", {})
    return ctx, {
        "name": name or m["name"], "bbox": m["bbox"], "rows": len(H), "cols": len(H[0]),
        "extent_ft": m["extent_ft"], "elev": m["elevation_ft"],
        "place": m.get("place", {}), "canopy_pct": m.get("canopy_pct"),
        "h": flat, "tu": tu, "tv": tv, "th": th,
        "ring": ring, "gates": gates, "cabin": cabin, "placeholder": placeholder,
        "parcel": parcel, "wish": wish, "custom": custom,
        "attr": m.get("attribution", ""),
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", required=True, help="folder written by fetch_property.py")
    ap.add_argument("--out", default="property-3d.html")
    ap.add_argument("--name")
    a = ap.parse_args()

    for f in ("three.core.js", "three.module.js", "orbit.js"):
        if not (VENDOR / f).exists():
            raise SystemExit(f"Missing {VENDOR/f}. See the header of this file for the three curl commands.")

    core = (VENDOR / "three.core.js").read_text()
    three = (VENDOR / "three.module.js").read_text().replace("from './three.core.js'", "from '__CORE__'")
    orbit = (VENDOR / "orbit.js").read_text().replace("from 'three'", "from '__THREE__'")
    app = (VIEWER / "app.js").read_text()
    for cdn, tok in (("https://unpkg.com/three@0.185.1/build/three.module.js", "__THREE__"),
                     ("https://unpkg.com/three@0.185.1/examples/jsm/controls/OrbitControls.js", "__ORBIT__")):
        app = app.replace(f"from '{cdn}'", f"from '{tok}'")

    for label, src in (("core", core), ("three", three), ("orbit", orbit), ("app", app)):
        if "</script" in src:
            raise SystemExit(f"{label} contains a literal </script and cannot be inlined as-is")

    sources = (f'<script id="src-core" type="text/plain">{core}</script>\n'
               f'<script id="src-three" type="text/plain">{three}</script>\n'
               f'<script id="src-orbit" type="text/plain">{orbit}</script>\n'
               f'<script id="src-app" type="text/plain">{app}</script>')

    ctx, data = pack(a.data, a.name)
    html = (VIEWER / "shell.html").read_text()
    html = html.replace("__SOURCES__", sources)
    html = html.replace("__DATA__",
        "window.PROPERTY=" + json.dumps(data, separators=(",", ":")) + ";\n" +
        "window.CONTEXT=" + json.dumps(ctx, separators=(",", ":")) + ";")
    html = html.replace("__VERSION__", VERSION)\
           .replace("__NAME__", data["name"])
    Path(a.out).write_text(html)
    print(f"{a.out}  {os.path.getsize(a.out)//1024} KB  "
          f"({data['rows']}x{data['cols']} grid, {len(data['tu'])} trees)")


if __name__ == "__main__":
    main()
