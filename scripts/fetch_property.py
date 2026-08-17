#!/usr/bin/env python3
"""
fetch_property.py - one command turns a bounding box into everything the
3D viewer needs: a terrain heightmap and a list of tree instances.

Both data sources are free, keyless, and licensed for commercial use:
  * Elevation : USGS 3DEP 1 m LiDAR-derived DEM  (US federal public domain)
  * Tree cover: Meta / WRI Canopy Height Model v2 (CC-BY-4.0, attribution required)

Nothing here touches Google or Mapbox data, which matters - see
references/legal-and-data-sources.md for why that is not optional.

Usage:
    python3 fetch_property.py --bbox -81.474 35.040 -81.462 35.051 --out ./kings-creek
    python3 fetch_property.py --kml boundary.kml --out ./kings-creek
"""
import argparse, json, math, os, sys, urllib.request, urllib.parse
from pathlib import Path

os.environ.setdefault("AWS_NO_SIGN_REQUEST", "YES")
os.environ.setdefault("GDAL_DISABLE_READDIR_ON_OPEN", "EMPTY_DIR")

DEM_SERVICE = ("https://elevation.nationalmap.gov/arcgis/rest/services/"
               "3DEPElevation/ImageServer/exportImage")
CHM_TEMPLATE = ("/vsis3/dataforgood-fb-data/forests/v2/global/"
                "dinov3_global_chm_v2_ml3/chm/{qk}.tif")
M_PER_FT = 0.3048


def utm_epsg(lon, lat):
    """UTM zone EPSG for a lon/lat. Using UTM (not Web Mercator) matters:
    Web Mercator would hand back 1.22 m pixels at this latitude, not 1 m."""
    zone = int((lon + 180) / 6) + 1
    return (32600 if lat >= 0 else 32700) + zone


def quadkey(lon, lat, zoom=10):
    """Slippy-map quadkey - how the Meta CHM tiles are named."""
    n = 2 ** zoom
    x = int((lon + 180.0) / 360.0 * n)
    lat_r = math.radians(lat)
    y = int((1.0 - math.asinh(math.tan(lat_r)) / math.pi) / 2.0 * n)
    qk = ""
    for i in range(zoom, 0, -1):
        digit, mask = 0, 1 << (i - 1)
        if x & mask: digit += 1
        if y & mask: digit += 2
        qk += str(digit)
    return qk


def bbox_from_kml(path):
    """Pull a bbox out of a Land id KML export without any GIS dependency."""
    import re
    text = Path(path).read_text(errors="ignore")
    coords = re.findall(r"(-?\d+\.\d+),(-?\d+\.\d+)(?:,-?\d+(?:\.\d+)?)?", text)
    if not coords:
        sys.exit("No coordinates found in that KML. If the export has markers but "
                 "no polygon, the boundary was an overlay, not a drawn shape - "
                 "see references/data-pipeline.md.")
    lons = [float(c[0]) for c in coords]
    lats = [float(c[1]) for c in coords]
    return min(lons), min(lats), max(lons), max(lats)


def fetch_dem(bbox, out_dir, target_px=1100):
    import rasterio
    from rasterio.io import MemoryFile
    w, s, e, n = bbox
    epsg = utm_epsg((w + e) / 2, (s + n) / 2)
    aspect = (n - s) / (e - w) if (e - w) else 1.0
    width = min(target_px, 4000)
    height = min(int(width * aspect * 1.25), 4000)
    q = {"bbox": f"{w},{s},{e},{n}", "bboxSR": 4326,
         "size": f"{width},{height}", "imageSR": epsg,
         "format": "tiff", "pixelType": "F32",
         "interpolation": "RSP_BilinearInterpolation", "f": "image"}
    url = DEM_SERVICE + "?" + urllib.parse.urlencode(q)
    print(f"  DEM   -> 3DEP ImageServer, {width}x{height}px, EPSG:{epsg}")
    with urllib.request.urlopen(url, timeout=180) as r:
        raw = r.read()
    if raw[:2] not in (b"II", b"MM"):
        sys.exit(f"3DEP returned something that is not a GeoTIFF:\n{raw[:400]!r}")
    (out_dir / "dem.tif").write_bytes(raw)
    with MemoryFile(raw) as mem, mem.open() as ds:
        arr = ds.read(1)
        return arr, ds.transform, ds.crs, epsg


SPACING_M = 9.0   # metres between tree instances inside canopy


def fetch_trees(bbox, dem_arr, dem_transform, dem_crs, min_h=3.0, max_trees=25000):
    """Canopy height -> one tree instance per crown, with a real height for each."""
    import numpy as np, rasterio
    from rasterio.windows import from_bounds
    from rasterio.warp import transform_bounds, transform as warp_transform

    w, s, e, n = bbox
    qk = quadkey((w + e) / 2, (s + n) / 2)
    url = CHM_TEMPLATE.format(qk=qk)
    print(f"  Trees -> Meta/WRI CHM v2 tile {qk}")
    try:
        with rasterio.open(url) as src:
            b = transform_bounds("EPSG:4326", src.crs, w, s, e, n)
            chm = src.read(1, window=from_bounds(*b, src.transform))
            win = from_bounds(*b, src.transform)
            wt = rasterio.windows.transform(win, src.transform)
            chm_crs = src.crs
    except Exception as ex:
        print(f"  !! canopy fetch failed ({ex}); continuing with no trees")
        return []

    mask = chm > min_h
    if not mask.any():
        print("  .. no canopy above threshold here")
        return []
    cover = 100 * mask.mean()
    globals()["LAST_COVER"] = round(float(cover), 1)

    # Grid-sample the canopy mask rather than labelling blobs. Blob labelling
    # collapses a solid stand of timber into ONE object, which is exactly wrong
    # for a wooded property - you want a believable density of trunks, not one
    # tree per forest. Sampling every `spacing_px` with a little jitter gives a
    # natural-looking scatter and lets you dial density with one number.
    px_m = abs(wt.a)                       # metres per CHM pixel (~1.19)
    spacing_px = max(1, int(round(SPACING_M / px_m)))
    rr, cc = np.mgrid[0:mask.shape[0]:spacing_px, 0:mask.shape[1]:spacing_px]
    rr = rr.ravel(); cc = cc.ravel()
    rng = np.random.default_rng(42)        # fixed seed so reruns are identical
    jitter = spacing_px // 3
    if jitter:
        rr = np.clip(rr + rng.integers(-jitter, jitter + 1, rr.size), 0, mask.shape[0] - 1)
        cc = np.clip(cc + rng.integers(-jitter, jitter + 1, cc.size), 0, mask.shape[1] - 1)
    keep = mask[rr, cc]
    rows, cols = rr[keep], cc[keep]
    heights = chm[rows, cols].astype(float)
    print(f"  .. {cover:.1f}% canopy cover, {len(rows)} trees at {SPACING_M} m spacing")

    xs, ys = rasterio.transform.xy(wt, rows, cols)
    lon, lat = warp_transform(chm_crs, "EPSG:4326", list(xs), list(ys))

    inv = ~dem_transform
    dx, dy = warp_transform("EPSG:4326", dem_crs, lon, lat)
    trees = []
    H, W = dem_arr.shape
    for i in range(len(lon)):
        c, r = inv * (dx[i], dy[i])
        r, c = int(r), int(c)
        if not (0 <= r < H and 0 <= c < W):
            continue
        g = float(dem_arr[r, c])
        if not math.isfinite(g) or g < -1000:
            continue
        trees.append({"lon": round(float(lon[i]), 6), "lat": round(float(lat[i]), 6),
                      "ground_ft": round(g / M_PER_FT, 1),
                      "height_ft": round(float(heights[i]) / M_PER_FT, 1)})
    if len(trees) > max_trees:
        step = len(trees) / max_trees
        trees = [trees[int(i * step)] for i in range(max_trees)]
        print(f"  .. thinned to {max_trees} instances for render performance")
    return trees



# ---------------------------------------------------------------- vectors
ROADS_URL = ("https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/"
             "Transportation/MapServer/{layer}/query")
HYDRO_URL = ("https://hydro.nationalmap.gov/arcgis/rest/services/3DHP_all/"
             "MapServer/{layer}/query")
# TIGER road class -> how wide to draw it. MTFCC codes.
ROAD_W = {"S1100": 46, "S1200": 30, "S1400": 20, "S1500": 14, "S1630": 16,
          "S1640": 16, "S1730": 12, "S1740": 12, "S1780": 12}


def _esri(url, bbox, fields="*", pad=0.004):
    w, s, e, n = bbox
    q = {"geometry": f"{w-pad},{s-pad},{e+pad},{n+pad}",
         "geometryType": "esriGeometryEnvelope", "inSR": 4326, "outSR": 4326,
         "spatialRel": "esriSpatialRelIntersects", "outFields": fields,
         "returnGeometry": "true", "f": "geojson"}
    try:
        with urllib.request.urlopen(url + "?" + urllib.parse.urlencode(q), timeout=90) as r:
            return json.loads(r.read()).get("features", [])
    except Exception as ex:
        print(f"  !! {url.split('/')[-2]} query failed: {ex}")
        return []


def _lines(feats, name_keys):
    out = []
    for f in feats:
        g = f.get("geometry") or {}
        props = f.get("properties", {}) or {}
        nm = next((props[k] for k in name_keys if props.get(k)), None)
        parts = ([g["coordinates"]] if g.get("type") == "LineString"
                 else g.get("coordinates", []) if g.get("type") == "MultiLineString" else [])
        for pl in parts:
            if len(pl) > 1:
                out.append({"name": nm, "mtfcc": props.get("MTFCC"),
                            "pts": [[round(c[0], 6), round(c[1], 6)] for c in pl]})
    return out


def fetch_place(lon, lat):
    """State and county, so the render prompt can say where in the world this is.
    FCC's census area API is free, keyless and instant."""
    try:
        u = ("https://geo.fcc.gov/api/census/area?lat=%f&lon=%f&censusYear=2020&format=json" % (lat, lon))
        with urllib.request.urlopen(u, timeout=25) as r:
            d = json.loads(r.read())["results"][0]
        return {"state": d.get("state_name"), "state_code": d.get("state_code"),
                "county": d.get("county_name")}
    except Exception as ex:
        print(f"  !! place lookup failed: {ex}")
        return {}


def fetch_context(bbox):
    """Roads and water, pulled a little beyond the parcel so they run off the edge
    the way they do in life. Both sources are US federal public domain."""
    print("  Roads -> US Census TIGER/Line")
    roads = _lines(_esri(ROADS_URL.format(layer=8), bbox, "NAME,MTFCC"), ["NAME", "FULLNAME"])
    roads += _lines(_esri(ROADS_URL.format(layer=3), bbox, "NAME,MTFCC"), ["NAME", "FULLNAME"])
    for r in roads:
        r["width"] = ROAD_W.get(r.get("mtfcc"), 20)
    named = sorted({r["name"] for r in roads if r.get("name")})
    print(f"  .. {len(roads)} road segments" + (f": {', '.join(named[:5])}" if named else ""))

    print("  Water -> USGS 3DHP (the maintained replacement for NHD)")
    streams = _lines(_esri(HYDRO_URL.format(layer=50), bbox, "*"), ["gnis_name", "GNIS_NAME"])
    ponds = []
    for f in _esri(HYDRO_URL.format(layer=60), bbox, "*"):
        g = f.get("geometry") or {}
        rings = ([g["coordinates"]] if g.get("type") == "Polygon"
                 else g.get("coordinates", []) if g.get("type") == "MultiPolygon" else [])
        for ring in rings:
            r0 = ring[0] if ring and isinstance(ring[0][0], (list, tuple)) else ring
            if len(r0) > 3:
                ponds.append({"pts": [[round(c[0], 6), round(c[1], 6)] for c in r0]})
    wn = sorted({s["name"] for s in streams if s.get("name")})
    print(f"  .. {len(streams)} stream segments, {len(ponds)} waterbodies"
          + (f": {', '.join(wn[:4])}" if wn else ""))
    return roads, streams, ponds


def downsample(arr, factor):
    import numpy as np
    h = (arr.shape[0] // factor) * factor
    w = (arr.shape[1] // factor) * factor
    return arr[:h, :w].reshape(h // factor, factor, w // factor, factor).mean(axis=(1, 3))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--bbox", nargs=4, type=float, metavar=("W", "S", "E", "N"))
    ap.add_argument("--kml")
    ap.add_argument("--out", default="./property")
    ap.add_argument("--name", default="Property")
    ap.add_argument("--tree-spacing", type=float, default=9.0,
                    help="metres between trees inside canopy; lower = denser")
    ap.add_argument("--downsample", type=int, default=4,
                    help="4 gives a low-poly silhouette; 1 keeps full 1 m detail")
    a = ap.parse_args()

    global SPACING_M
    SPACING_M = a.tree_spacing
    bbox = tuple(a.bbox) if a.bbox else (bbox_from_kml(a.kml) if a.kml else None)
    if not bbox:
        sys.exit("Give me --bbox W S E N or --kml path/to/boundary.kml")

    out = Path(a.out); out.mkdir(parents=True, exist_ok=True)
    print(f"\n{a.name}  bbox={bbox}")

    import numpy as np
    dem, tr, crs, epsg = fetch_dem(bbox, out)
    dem = np.where(dem < -1000, np.nan, dem)
    small = downsample(dem, a.downsample)
    small = np.nan_to_num(small, nan=float(np.nanmin(dem)))

    trees = fetch_trees(bbox, dem, tr, crs)
    roads, streams, waterbodies = fetch_context(bbox)
    place = fetch_place((bbox[0]+bbox[2])/2, (bbox[1]+bbox[3])/2)
    if place.get("state"): print(f"  Place -> {place.get('county')}, {place['state']}")

    w, s, e, n = bbox
    mid_lat = (s + n) / 2
    width_ft = (e - w) * 364000 * math.cos(math.radians(mid_lat))
    height_ft = (n - s) * 364000

    meta = {
        "name": a.name, "bbox": list(bbox), "epsg": epsg,
        "grid": {"rows": small.shape[0], "cols": small.shape[1]},
        "extent_ft": {"width": round(width_ft), "height": round(height_ft)},
        "elevation_ft": {"min": round(float(np.nanmin(dem)) / M_PER_FT, 1),
                          "max": round(float(np.nanmax(dem)) / M_PER_FT, 1),
                          "relief": round((float(np.nanmax(dem)) - float(np.nanmin(dem))) / M_PER_FT, 1)},
        "place": place,
        "canopy_pct": globals().get("LAST_COVER"),
        "tree_count": len(trees),
        "road_count": len(roads),
        "stream_count": len(streams),
        "sources": {
            "elevation": "USGS 3DEP 1 m - US federal public domain",
            "canopy": "Meta / WRI Canopy Height Model v2 - CC-BY-4.0",
            "roads": "US Census TIGER/Line - public domain",
            "water": "USGS 3DHP - public domain",
        },
        "attribution": "Canopy data (c) Meta / World Resources Institute, CC-BY-4.0. Elevation: USGS 3DEP.",
    }
    (out / "terrain.json").write_text(json.dumps({
        "meta": meta,
        "heights_ft": [[round(float(v) / M_PER_FT, 1) for v in row] for row in small],
    }))
    (out / "trees.json").write_text(json.dumps(trees))
    (out / "context.json").write_text(json.dumps(
        {"roads": roads, "streams": streams, "waterbodies": waterbodies}))
    (out / "meta.json").write_text(json.dumps(meta, indent=2))

    print(f"\n  {small.shape[0]}x{small.shape[1]} terrain grid")
    print(f"  {meta['elevation_ft']['relief']} ft of relief "
          f"({meta['elevation_ft']['min']}-{meta['elevation_ft']['max']} ft)")
    print(f"  {meta['extent_ft']['width']} x {meta['extent_ft']['height']} ft")
    print(f"  {len(trees)} tree instances")
    print(f"  {len(roads)} road segments, {len(streams)} streams, {len(waterbodies)} waterbodies")
    print(f"\n  wrote {out}/terrain.json, trees.json, context.json, meta.json, dem.tif\n")


if __name__ == "__main__":
    main()
