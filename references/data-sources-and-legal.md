# Data sources, and why the obvious ones are off limits

Verified 12 Aug 2026 against the primary agreements. If someone proposes a shortcut,
this is the file that answers them.

## The short version

The natural way to build this — grab Google Earth or Mapbox terrain, screenshot it,
feed it to an image model — is prohibited by both providers in writing. Building a
3D *replica* of their terrain is worse than screenshotting, not better, because it
creates a durable derivative dataset that self-documents the breach.

The open-data path costs nothing, is higher resolution, and removes the question.

## Google Maps Platform — the exact clauses

**§3.2.3(c) No Creating Content From Google Maps Content.** This is the one that
matters, and Google's own worked examples name this project almost precisely:

> "Customer will not create content based on Google Maps Content. For example,
> Customer will not: (i) trace or digitize roadways, building outlines, utility
> posts, or electrical lines from the Maps JavaScript API Satellite base map type;
> (ii) **create 3D building models from 45° Imagery**; (iii) **build terrain models
> based on elevation values from the Elevation API**; ... (vii) **use Google Maps
> Content to improve machine learning and artificial intelligence models, including
> to train, test, validate or fine-tune the models.**"

**§3.2.3(a) No Scraping** forbids pre-fetching, storing, resharing or rehosting Maps
Content outside the Services, and bulk downloading tiles or elevation values.

**§3.2.3(b) No Caching** forbids caching Maps Content beyond narrow carve-outs that
do not cover building a persistent terrain dataset.

**§3.2.3(d) No Re-Creating Google Products** requires that your product contain
"substantial, independent value and features beyond the Google products."

**Geo Guidelines, Google Earth section:**

> "You may not use output, or use third party tools to capture output, from Google
> Earth, Google Earth Pro, or Earth Studio to reconstruct 3D models or create similar
> content."

**Google Earth consumer Additional ToS §2** independently prohibits creating "a new
product or service based on Google Maps", mass downloading content, and using it "to
create or augment any other mapping-related dataset."

**Earth Studio** additionally has no commercial licence at all: "We currently do not
offer a license to use Google Earth imagery for commercial applications."

## Mapbox

Product Terms (1 Oct 2025): you "shall not use the Service Offerings to **train,
operate or improve** machine-learning or artificial intelligence technologies," and
separately shall not distribute Licensed Map Content "by using a **screenshot or
other static image**." Note *operate* — that covers inference, not just training.

## The comparison, plainly

| | Screenshot a Google map | Build a 3D replica of it |
|---|---|---|
| Status | The *sanctioned* path for adding your own graphics | Named by example as prohibited |
| Clauses hit | Attribution only | Scraping, caching, derivative content, substitute product, AI |
| Persistence | One transient image | A durable dataset that proves the breach |

A client who reasons "I'm not screenshotting, I'm building a replica, so I'm safer"
has it exactly backwards, and it is worth saying so directly and early.

## What to use instead

**Elevation — USGS 3DEP.** US federal public domain, no key, no metering. 1 m
LiDAR-derived coverage across most of the country, which is *better* than Cesium
World Terrain (1–30 m in the US) or Mapbox's global DEM.

Working endpoint, verified:

```
https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage
  ?bbox=W,S,E,N&bboxSR=4326&size=1100,1260&imageSR=<UTM EPSG>
  &format=tiff&pixelType=F32&interpolation=RSP_BilinearInterpolation&f=image
```

Request the image in **UTM**, not Web Mercator. At 35° N, Web Mercator returns
1.22 m pixels while claiming 1 m. `scripts/fetch_property.py` picks the zone for you.
`size` caps around 4100 × 4100; tile above that.

**Tree canopy — Meta / WRI Canopy Height Model v2.** CC-BY-4.0, commercial use fine
with one attribution line. 1.19 m resolution, and it returns canopy *height in
metres*, so every tree instance gets a real scale instead of a uniform blob.

```
/vsis3/dataforgood-fb-data/forests/v2/global/dinov3_global_chm_v2_ml3/chm/<quadkey>.tif
```

Anonymous read (`AWS_NO_SIGN_REQUEST=YES`), quadkey at zoom 10, roughly 2 MB per
windowed read.

Rejected alternatives, for the record: NAIP NDVI cannot distinguish trees from
pasture and would carpet open fields in timber; NLCD and LANDFIRE are 30 m, which is
about one pixel per four trees; 3DEP LiDAR point clouds work but need a PDAL
pipeline and the local tile is 2008-era.

**3D assets — Kenney.nl and Quaternius**, both CC0, glTF/GLB, no attribution
required. Nature Kit and Farm Buildings between them cover trees, fences, barns,
wells and stables. Poly Pizza aggregates both but its API needs a key, so download
the packs directly.

## Attribution line to ship

> Canopy data © Meta / World Resources Institute, CC-BY-4.0. Elevation: USGS 3DEP.
