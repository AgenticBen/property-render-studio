#!/usr/bin/env python3
"""
onboard.py - one command from "here is the listing" to "here is the 3D world".

    python3 scripts/onboard.py --lat 34.996359 --lon -81.416416 --acres 154 \
        --name "Hickory Grove" --out ./hickory-grove

    python3 scripts/onboard.py --address "Hickory Grove, SC 29717" --acres 154 \
        --name "Hickory Grove"

    python3 scripts/onboard.py --kml boundary.kml --name "Kings Creek"

It works out the download window from the acreage, lays down a placeholder
property line you can drag into place, pulls the terrain / trees / roads /
creeks, and bundles the viewer. Output is one HTML file you double-click.

ON LISTING LINKS
----------------
This script deliberately does NOT scrape land.com, LandWatch, Zillow or the
rest. Those pages sit behind bot protection and their markup changes monthly,
so a scraper here would be a support burden that breaks silently.

The agent running this skill should open the listing itself (WebFetch or a
browser), read three things off the page - LATITUDE, LONGITUDE and ACREAGE -
and pass them in as flags. Every major listing site puts a lat/lon in the page
for its own map widget, so this is a reliable read even though scraping is not.

If the page has no coordinates, fall back to --address with the listing's town
and ZIP. That lands you in the right square mile, and you then drag the
property line onto the parcel with Edit boundary switched on.
"""
import argparse, json, math, subprocess, sys, urllib.parse, urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import fetch_parcel

HERE = Path(__file__).resolve().parent
FT_PER_DEG_LAT = 364000.0


def geocode(address):
    """Place name -> lat/lon. Nominatim is keyless and handles a town + ZIP,
    which the Census geocoder will not (it wants a street address)."""
    u = "https://nominatim.openstreetmap.org/search?" + urllib.parse.urlencode(
        {"q": address, "format": "json", "limit": 1, "countrycodes": "us"})
    req = urllib.request.Request(u, headers={"User-Agent": "property-render-studio/1.0"})
    try:
        j = json.load(urllib.request.urlopen(req, timeout=40))
    except Exception as e:
        sys.exit(f"Geocoding failed ({e}). Pass --lat and --lon instead.")
    if not j:
        sys.exit(f"Could not find '{address}'. Pass --lat and --lon instead.")
    print(f"  '{address}' -> {j[0]['display_name']}")
    return float(j[0]["lat"]), float(j[0]["lon"])


def bbox_for(lat, lon, acres, pad):
    """A download window sized to the parcel plus a margin.

    The margin is not cosmetic. Public roads, creeks and the neighbouring
    treeline all have to come from OUTSIDE the property line, because a road
    that stops dead at the boundary looks wrong and an image model will
    faithfully render it stopping dead."""
    side_ft = math.sqrt(max(acres, 1.0) * 43560.0) * (1.0 + 2.0 * pad)
    dlat = side_ft / FT_PER_DEG_LAT
    dlon = side_ft / (FT_PER_DEG_LAT * math.cos(math.radians(lat)))
    return (round(lon - dlon / 2, 6), round(lat - dlat / 2, 6),
            round(lon + dlon / 2, 6), round(lat + dlat / 2, 6))


def bbox_around_ring(ring, pad):
    """Once the real boundary is known, frame the download on IT rather than on
    a square guessed from the acreage. A long river-front tract and a square
    block of the same acreage need very different windows."""
    xs = [p[0] for p in ring]; ys = [p[1] for p in ring]
    w, e, s, n = min(xs), max(xs), min(ys), max(ys)
    lat0 = (s + n) / 2
    mx, my = (e - w) * pad, (n - s) * pad
    m = max(mx * math.cos(math.radians(lat0)), my)   # equal margin on the ground
    return (round(w - m / math.cos(math.radians(lat0)), 6), round(s - m, 6),
            round(e + m / math.cos(math.radians(lat0)), 6), round(n + m, 6))


def placeholder_ring(lat, lon, acres):
    """Four corners enclosing the stated acreage, centred on the pin.

    Four, not forty. A smooth many-sided blob would imply a survey we do not
    have; a rectangle reads as exactly what it is - a starting point you drag.
    Every edge has a midpoint handle in the viewer, so you add corners where
    the real line actually bends."""
    side_ft = math.sqrt(max(acres, 1.0) * 43560.0)
    dlat = side_ft / FT_PER_DEG_LAT / 2
    dlon = side_ft / (FT_PER_DEG_LAT * math.cos(math.radians(lat))) / 2
    return [[round(lon - dlon, 6), round(lat - dlat, 6)],
            [round(lon + dlon, 6), round(lat - dlat, 6)],
            [round(lon + dlon, 6), round(lat + dlat, 6)],
            [round(lon - dlon, 6), round(lat + dlat, 6)]]


def ring_from_kml(path):
    import re
    text = Path(path).read_text(errors="ignore")
    pts = [[float(a), float(b)] for a, b in
           re.findall(r"(-?\d+\.\d+),(-?\d+\.\d+)(?:,-?[\d.]+)?", text)]
    if len(pts) < 4:
        sys.exit("That KML has no polygon in it. If the Land id map showed a "
                 "boundary but the export did not, the boundary was an overlay "
                 "layer rather than a drawn shape - see references/data-pipeline.md.")
    return pts


def ring_acres(ring):
    lat0 = sum(p[1] for p in ring) / len(ring)
    k = math.cos(math.radians(lat0))
    a = 0.0
    for i in range(len(ring)):
        x1, y1 = ring[i]; x2, y2 = ring[(i + 1) % len(ring)]
        a += (x1 * FT_PER_DEG_LAT * k) * (y2 * FT_PER_DEG_LAT) - \
             (x2 * FT_PER_DEG_LAT * k) * (y1 * FT_PER_DEG_LAT)
    return abs(a) / 2 / 43560


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--lat", type=float)
    ap.add_argument("--lon", type=float)
    ap.add_argument("--address")
    ap.add_argument("--acres", type=float)
    ap.add_argument("--kml", help="Land id / Google Earth export with a real boundary")
    ap.add_argument("--name", default="Property")
    ap.add_argument("--out", help="data folder (default: a slug of --name)")
    ap.add_argument("--html", help="output HTML (default: <slug>-3d.html)")
    ap.add_argument("--pad", type=float, default=0.16,
                    help="margin beyond the parcel, as a fraction of its width")
    ap.add_argument("--want",
                    help="comma-separated structures from the library, e.g. "
                         "\"main_house,pond,horse_barn,paddock,pool,driveway\"")
    ap.add_argument("--custom",
                    help="structures not in the library, as name:WxDxH in feet, e.g. "
                         "\"Chapel:40x28x30, Helipad:60x60x2\"")
    ap.add_argument("--no-parcel", action="store_true",
                    help="skip the county parcel lookup and use a placeholder box")
    ap.add_argument("--tree-spacing", type=float, default=9.0)
    ap.add_argument("--downsample", type=int, default=4)
    a = ap.parse_args()

    slug = "".join(c if c.isalnum() else "-" for c in a.name.lower()).strip("-")
    while "--" in slug:
        slug = slug.replace("--", "-")
    out = Path(a.out or f"./{slug}")
    html = a.html or f"{slug}-3d.html"

    print(f"\n=== {a.name} ===")

    ring, placeholder, parcel = None, True, None
    if a.kml:
        ring = ring_from_kml(a.kml)
        placeholder = False
        lon = sum(p[0] for p in ring) / len(ring)
        lat = sum(p[1] for p in ring) / len(ring)
        acres = ring_acres(ring)
        print(f"  real boundary from KML: {len(ring)} points, {acres:.1f} ac")
    else:
        if a.lat is not None and a.lon is not None:
            lat, lon = a.lat, a.lon
        elif a.address:
            lat, lon = geocode(a.address)
        else:
            sys.exit("Give me --lat/--lon (read them off the listing page), "
                     "or --address, or --kml.")
        if not a.acres:
            sys.exit("I need --acres to size the download window and the "
                     "placeholder property line. It is on the listing.")
        acres = a.acres
        print(f"  pin {lat:.6f}, {lon:.6f} · listed {acres:.0f} ac")

        # Try the county assessor before falling back to a guessed rectangle.
        # A real property line is the whole point of the exercise.
        parcel = None
        if not a.no_parcel:
            county, state = None, None
            try:
                u = f"https://geo.fcc.gov/api/census/area?lat={lat}&lon={lon}&format=json"
                r = json.load(urllib.request.urlopen(u, timeout=30))["results"][0]
                county, state = r["county_name"], r["state_code"]
            except Exception:
                pass
            if county:
                parcel = fetch_parcel.fetch(lon, lat, acres, state, county)
        if parcel:
            ring = parcel["ring"]
            placeholder = False
            acres = parcel["acres"]
        else:
            ring = placeholder_ring(lat, lon, acres)
            print("  .. placeholder rectangle — drag the corners onto the real line")

    if placeholder:
        bbox = bbox_for(lat, lon, acres, a.pad)
    else:
        bbox = bbox_around_ring(ring, a.pad)
    wft = (bbox[2] - bbox[0]) * FT_PER_DEG_LAT * math.cos(math.radians(lat))
    hft = (bbox[3] - bbox[1]) * FT_PER_DEG_LAT
    print(f"  window {wft:.0f} x {hft:.0f} ft  ({a.pad:.0%} margin each side "
          f"so the roads and creeks outside the line come in too)")

    out.mkdir(parents=True, exist_ok=True)
    bj = {"ring": ring, "gates": [], "cabin": None, "placeholder": placeholder}
    if not placeholder and parcel:
        bj["parcel"] = parcel
    (out / "boundary.json").write_text(json.dumps(bj))

    cmd = [sys.executable, str(HERE / "fetch_property.py"),
           "--bbox", *[str(v) for v in bbox], "--out", str(out), "--name", a.name,
           "--tree-spacing", str(a.tree_spacing), "--downsample", str(a.downsample)]
    if subprocess.call(cmd) != 0:
        sys.exit("Data fetch failed. Most often that is a parcel outside the "
                 "USGS 3DEP 1 m coverage - check the coverage map before "
                 "promising a client a render.")

    # The client's structure list, straight from intake. The viewer gets a
    # "build my list" button that sites exactly these and nothing else.
    wish = [s.strip() for s in (a.want or "").split(",") if s.strip()]
    custom = {}
    for part in (a.custom or "").split(","):
        part = part.strip()
        if not part or ":" not in part:
            continue
        label, dims = part.split(":", 1)
        try:
            w, d, h = [float(v) for v in dims.lower().replace(" ", "").split("x")]
        except ValueError:
            print(f"  ! could not read '{part}' - use name:WxDxH in feet. Skipped.")
            continue
        key = "custom_" + "".join(c if c.isalnum() else "_" for c in label.lower()).strip("_")
        custom[key] = {"label": label.strip(), "w": w, "d": d, "h": h}
        wish.append(key)
    if wish:
        (out / "wishlist.json").write_text(json.dumps({"wish": wish, "custom": custom}))
        print(f"  Wishlist -> {len(wish)} structures"
              + (f", {len(custom)} custom" if custom else ""))

    cmd = [sys.executable, str(HERE / "build_viewer.py"),
           "--data", str(out), "--out", html]
    if subprocess.call(cmd) != 0:
        sys.exit("Viewer build failed.")

    print(f"\n  DONE -> {html}")
    print("  Double-click it. Nothing to install, no web server, works offline.")
    if placeholder:
        print("\n  The property line is a PLACEHOLDER rectangle sized to the listed")
        print("  acreage. Tick 'Edit boundary', drag the white corners onto the real")
        print("  line, and double-click a small midpoint dot to add a corner where")
        print("  the line bends. Or drop the KML on the window if you get one.")


if __name__ == "__main__":
    main()
