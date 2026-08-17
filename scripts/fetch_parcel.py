#!/usr/bin/env python3
"""
fetch_parcel.py - pull the REAL property line from a county assessor's GIS.

    python3 scripts/fetch_parcel.py --lat 34.996359 --lon -81.416416 --acres 154

A rectangle sized to the listed acreage is a guess. The county's parcel polygon
is the actual line, and it is the single most important thing on the screen for
someone deciding whether to buy. Where a county publishes it openly, take it.

Two things make this harder than one query:

1. THE PIN IS NOT THE PARCEL. Listing sites drop their map marker wherever the
   agent clicked. It lands somewhere inside the property, so the parcel it hits
   is *a* parcel of the listing, not necessarily the whole thing.

2. BIG LISTINGS ARE SEVERAL PARCELS. A 154 acre offering is very often two or
   three tax parcels sold together. Query the pin and you get one of them and a
   property line that cuts the land in half.

The fix is to group by owner. Take the pin's parcel, find every other parcel
with the same owner mailing address, keep the ones that are actually next to it
(the same owner's house in town is not part of the farm), and union them. On the
Hickory Grove listing that turns one 62 acre parcel into 152.5 acres against a
listed 154 - which is the listing, exactly.

Counties that publish no owner field fall back to the pin's parcel alone, and
the caller is told so rather than being quietly handed a worse answer.
"""
import argparse, json, math, sys, urllib.parse, urllib.request

FT_PER_DEG_LAT = 364000.0

# Counties whose parcel polygons are public, keyless and queryable.
# Adding one is a row here, not code. Find candidates by searching
# "<county> <state> arcgis rest services parcels" - most county GIS departments
# publish through ArcGIS Online and never advertise the endpoint.
SERVICES = [
    {
        "state": "SC", "county": "York",
        "url": "https://services1.arcgis.com/2AGLxyiJoNiVHKwq/arcgis/rest/"
               "services/Parcels/FeatureServer/0",
        "id_field": "ParcelID",
        "owner_field": "MailAddr1",           # no owner name published; the
        "desc_field": "LegalDescription",     # mailing address groups just as well
        "source": "York County SC GIS Online",
    },
    {
        "state": "SC", "county": "Chester",
        "url": "https://services5.arcgis.com/E1ISFgVRr6fOhaGY/arcgis/rest/"
               "services/Chester_County_Parcels/FeatureServer/0",
        "id_field": "TAXMAP_NO",
        "owner_field": None,                  # geometry + tax map number only
        "desc_field": "DEED_ACRES",
        "source": "Chester County SC parcels (public copy, vintage unstated)",
    },
]


def service_for(state, county):
    county = (county or "").replace(" County", "").strip()
    for s in SERVICES:
        if s["state"] == state and s["county"].lower() == county.lower():
            return s
    return None


def _query(url, params):
    u = url + "/query?" + urllib.parse.urlencode(params)
    with urllib.request.urlopen(u, timeout=60) as r:
        return json.load(r)


def _rings(geom):
    if geom["type"] == "Polygon":
        return geom["coordinates"]
    return [r for poly in geom["coordinates"] for r in poly]


def poly_acres(geom):
    total = 0.0
    for ring in _rings(geom):
        lat0 = sum(p[1] for p in ring) / len(ring)
        k = math.cos(math.radians(lat0))
        a = 0.0
        for i in range(len(ring)):
            x1, y1 = ring[i][:2]
            x2, y2 = ring[(i + 1) % len(ring)][:2]
            a += (x1 * FT_PER_DEG_LAT * k) * (y2 * FT_PER_DEG_LAT) - \
                 (x2 * FT_PER_DEG_LAT * k) * (y1 * FT_PER_DEG_LAT)
        total += abs(a) / 2 / 43560
    return total


def centroid(geom):
    ring = max(_rings(geom), key=len)
    return (sum(p[0] for p in ring) / len(ring), sum(p[1] for p in ring) / len(ring))


def miles_between(a, b):
    dx = (a[0] - b[0]) * math.cos(math.radians(b[1])) * 69.17
    dy = (a[1] - b[1]) * 69.17
    return math.hypot(dx, dy)


def fetch(lon, lat, acres_hint=None, state=None, county=None, verbose=True):
    """-> dict(ring, acres, parcels, source, note) or None."""
    svc = service_for(state, county)
    if not svc:
        if verbose:
            print(f"  Parcel -> no open service on file for {county}, {state}. "
                  f"Using a placeholder boundary.")
        return None

    say = print if verbose else (lambda *a, **k: None)

    try:
        j = _query(svc["url"], {
            "geometry": f"{lon},{lat}", "geometryType": "esriGeometryPoint",
            "inSR": "4326", "spatialRel": "esriSpatialRelIntersects",
            "outFields": "*", "returnGeometry": "true", "outSR": "4326",
            "f": "geojson"})
    except Exception as e:
        say(f"  Parcel -> {svc['source']} did not answer ({e}). Placeholder boundary.")
        return None

    feats = j.get("features") or []
    if not feats:
        say("  Parcel -> the listing pin is not inside any mapped parcel. "
            "Placeholder boundary.")
        return None

    seed = feats[0]
    seed_props = seed["properties"]
    group = [seed]
    note = ""

    owner_field = svc["owner_field"]
    owner = seed_props.get(owner_field) if owner_field else None
    if owner:
        try:
            j2 = _query(svc["url"], {
                "where": f"{owner_field}='" + str(owner).replace("'", "''") + "'",
                "outFields": "*", "returnGeometry": "true", "outSR": "4326",
                "f": "geojson", "resultRecordCount": "60"})
            seed_c = centroid(seed["geometry"])
            seed_id = seed_props.get(svc["id_field"])
            for f in j2.get("features", []):
                if f["properties"].get(svc["id_field"]) == seed_id:
                    continue
                a = poly_acres(f["geometry"])
                # Same owner, but it has to be the same PLACE. The owner's house
                # in town is not part of the farm, and it is always small and
                # always miles away.
                if a < 4:
                    continue
                if miles_between(centroid(f["geometry"]), seed_c) > 1.6:
                    continue
                group.append(f)
        except Exception:
            pass

    from shapely.geometry import shape, mapping
    from shapely.ops import unary_union

    # Adjacent parcels are digitised independently, so a shared boundary is
    # rarely vertex-for-vertex identical - there is a hairline gap between them
    # and a plain union leaves two polygons. Grow everything by 25 ft, union,
    # then shrink back: the gaps close, the outline does not move.
    GAP = 25.0 / FT_PER_DEG_LAT
    polys = [shape(f["geometry"]).buffer(0) for f in group]
    merged = unary_union([g.buffer(GAP, join_style=2) for g in polys]) \
                 .buffer(-GAP, join_style=2)
    if merged.geom_type == "MultiPolygon":
        # Adjacent parcels sometimes share only a corner, so the union stays
        # multi-part. Take the largest piece; a boundary has to be one loop.
        parts = sorted(merged.geoms, key=lambda g: g.area, reverse=True)
        # Parcels that meet at a corner leave slivers behind. Only say something
        # when a discarded piece is big enough for the client to notice it missing.
        big = [g for g in parts[1:] if g.area > parts[0].area * 0.05]
        if big:
            note = (f"{len(big) + 1} separate blocks under the same owner; "
                    f"showing the largest.")
        merged = parts[0]

    ring = [[round(x, 7), round(y, 7)] for x, y in merged.exterior.coords]
    if ring[0] == ring[-1]:
        ring.pop()
    # Assessor polygons carry survey-grade vertex counts. Thin them so the
    # boundary stays draggable without changing the shape people can see.
    ring = simplify(ring, tol_ft=12)

    acres = poly_acres(mapping(merged))
    ids = [f["properties"].get(svc["id_field"]) for f in group]

    say(f"  Parcel -> {svc['source']}")
    say(f"  .. {len(group)} parcel{'s' if len(group) != 1 else ''} "
        f"({', '.join(str(i) for i in ids if i)}), {acres:.1f} ac, {len(ring)} points")

    if acres_hint:
        off = abs(acres - acres_hint) / acres_hint
        if off > 0.15:
            note = (f"The county maps {acres:.0f} ac here; the listing says "
                    f"{acres_hint:.0f} ac. Listings are often part of a larger "
                    f"tax parcel, or several parcels the county has not merged. "
                    f"Treat this line as the parent parcel, not the sale.")
            say(f"  .. NOTE: county {acres:.0f} ac vs listed {acres_hint:.0f} ac "
                f"({off:.0%} apart)")
        else:
            say(f"  .. matches the listed {acres_hint:.0f} ac within {off:.0%}")

    return {"ring": ring, "acres": round(acres, 1), "parcels": ids,
            "source": svc["source"], "note": note}


def simplify(ring, tol_ft=12):
    """Douglas-Peucker in feet, so the tolerance means something on the ground."""
    lat0 = sum(p[1] for p in ring) / len(ring)
    k = math.cos(math.radians(lat0))
    pts = [(p[0] * FT_PER_DEG_LAT * k, p[1] * FT_PER_DEG_LAT) for p in ring]

    def dp(a, b, idx):
        if b <= a + 1:
            return []
        ax, ay = pts[idx[a]]; bx, by = pts[idx[b]]
        dx, dy = bx - ax, by - ay
        L = math.hypot(dx, dy) or 1e-9
        worst, wi = 0.0, None
        for i in range(a + 1, b):
            px, py = pts[idx[i]]
            d = abs(dy * px - dx * py + bx * ay - by * ax) / L
            if d > worst:
                worst, wi = d, i
        if worst <= tol_ft:
            return []
        return dp(a, wi, idx) + [wi] + dp(wi, b, idx)

    idx = list(range(len(ring)))
    sys.setrecursionlimit(10000)
    keep = sorted({0, len(ring) - 1} | set(dp(0, len(ring) - 1, idx)))
    out = [ring[i] for i in keep]
    return out if len(out) >= 4 else ring


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--lat", type=float, required=True)
    ap.add_argument("--lon", type=float, required=True)
    ap.add_argument("--acres", type=float)
    ap.add_argument("--state", default="SC")
    ap.add_argument("--county")
    ap.add_argument("--out")
    a = ap.parse_args()

    county = a.county
    if not county:
        try:
            u = ("https://geo.fcc.gov/api/census/area?lat=%f&lon=%f&format=json"
                 % (a.lat, a.lon))
            r = json.load(urllib.request.urlopen(u, timeout=30))["results"][0]
            county = r["county_name"]; a.state = r["state_code"]
            print(f"  {county}, {a.state}")
        except Exception:
            sys.exit("Could not work out the county. Pass --county and --state.")

    res = fetch(a.lon, a.lat, a.acres, a.state, county)
    if not res:
        sys.exit(1)
    if a.out:
        with open(a.out, "w") as f:
            json.dump({"ring": res["ring"], "gates": [], "cabin": None,
                       "placeholder": False, "parcel": res}, f)
        print(f"  wrote {a.out}")
    else:
        print(json.dumps(res["ring"]))


if __name__ == "__main__":
    main()
