# Onboarding a property

## The happy path

```bash
python3 scripts/fetch_property.py \
  --bbox -81.474 35.040 -81.462 35.051 \
  --out ./kings-creek --name "Kings Creek" \
  --tree-spacing 9 --downsample 4
```

Roughly a minute. Outputs:

| File | Contents |
|---|---|
| `terrain.json` | elevation grid in feet + metadata (bbox, extent, relief) |
| `trees.json` | one instance per tree: lon, lat, ground elevation, canopy height |
| `meta.json` | just the metadata, for the app's property picker |
| `dem.tif` | the source GeoTIFF, kept for provenance |

`--downsample 4` turns the 1 m grid into roughly 9 ft cells. That is deliberate: it
gives a genuine low-poly silhouette *and* keeps the mesh at a few hundred thousand
vertices instead of 1.4 million. Use `--downsample 1` only if someone needs to see
fine detail; it will not look better in a stylised render.

`--tree-spacing` is the density dial, in metres between instances inside canopy.
9 m is a good default. Lower it for dense timber, raise it for a sparser look.

## Verify before you build

Render a hillshade from `terrain.json` and look at it. Drainages should read as dark
creases, open pasture as smooth light areas, and the tree scatter should hug the
timber edges rather than covering fields. If those three things look right, the
geometry is right.

This takes two minutes and it is the difference between finding a problem now and
finding it after the viewer is built.

## Land id imports — the two failures that actually happen

Both are documented by Land id themselves and both look like your bug.

**1. Overlay boundaries do not export.** From their own help:
*"Information contained in map overlays (including parcel boundaries and data) is not
included in downloaded files."* If the boundary was displayed from the parcel layer
rather than traced with the Boundary tool, the export comes back with markers, lines
and **no property line**.

Handle this as a first-class error state with a plain-language message, not a crash.
The upload screen should say, before they upload: *"In Land id, confirm your property
line was drawn with the Boundary tool, not just shown from the parcel overlay —
overlays don't export."*

**2. Large maps silently fail.** *"Maps with a significant amount of content will
result in a GIS file that is too large to download."* The workaround is splitting into
multiple maps. Detect a truncated or zero-polygon import and say so.

Two smaller ones: export requires **Premium or higher and a desktop browser**, and
there is **no native GeoJSON** — KML needs converting, and shapefiles arrive as a
multi-file zip whose `.prj` must be read and reprojected to EPSG:4326.

## When the client has no vector boundary at all

The property line is the most important single piece of data in the product, so
degrade honestly rather than guessing:

1. **Best** — a drawn Land id boundary, a recorded plat with metes and bounds, or a
   county parcel download. Exact geometry.
2. **Acceptable** — county GIS parcel service or a commercial parcel API. 10–30 ft.
3. **Last resort** — trace it from a georeferenced screenshot of their own map. Label
   it as approximate everywhere it appears, and never state acreage from it.

Reading dimensions off a screenshot with vision is a fallback, not a strategy. When
the vector data exists, use the vector data: it is exact, it is already in the file,
and pixel-measuring a map with a scale bar introduces error for no benefit. Vision is
genuinely useful for the things that are *only* visual — reading labels and
annotations, or judging where tree lines and open fields sit — and for onboarding a
property when a screenshot is all anyone has.

## Adding a new property

Nothing changes but the bbox. That is the point of this shape: property #2 is a
script run, not a rebuild.
