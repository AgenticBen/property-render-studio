# The viewer

A Vite + React + React Three Fiber app. One property at a time, loaded from the
JSON that `fetch_property.py` produced.

## Stack

| Package | Version verified Aug 2026 |
|---|---|
| `three` | 0.185.1 |
| `@react-three/fiber` | 9.7.0 (actively maintained) |
| `@react-three/drei` | 10.7.8 |
| `vite` + `react` | current |

`geotiff` 3.0.5 only if you decide to parse the DEM in-browser. You usually should
not — `fetch_property.py` already emits a small JSON grid, and shipping a 5.9 MB
GeoTIFF to the browser to re-parse it is work for no gain.

## Scene graph

```
<Canvas gl={{ preserveDrawingBuffer: true }} shadows>
  <Sky /> <directionalLight castShadow />   // one strong sun, ~40° elevation
  <Terrain />          // displaced plane from terrain.json
  <Trees />            // InstancedMesh from trees.json
  <Boundary />         // the property line, drawn from client geometry
  <Elements />         // placed buildings, ponds, ribbons
  <CameraRig />        // constrained orbit
</Canvas>
```

## Terrain

`PlaneGeometry(widthFt, depthFt, cols-1, rows-1)`, then write each elevation into
`geometry.attributes.position.array[i*3 + 2]`, set `needsUpdate = true`, and call
`computeVertexNormals()`.

Keep the grid near the ~300 × 275 that `--downsample 4` gives you. Flat shading
(`meshStandardMaterial` with `flatShading`) is what produces the faceted low-poly
look — do not smooth it.

Vertical exaggeration of 1.0 is correct. Resist the urge to exaggerate relief; the
render will inherit the lie and the client is making a decision from it.

## Trees

One `InstancedMesh` per tree model, scaled per instance from each tree's
`height_ft`. A few thousand instances is trivial; comfortable up to ~100k.

**Set `frustumCulled = false` on the InstancedMesh, or compute a correct
`boundingSphere`.** The default bounding volume comes from the source geometry, not
the instances, so the renderer will conclude your entire forest is off-screen and
cull it. This will look like the trees failing to load and it wastes hours.

Use the CC0 Kenney Nature Kit or Quaternius Stylized Nature GLBs. Two or three
species with slight random rotation and ±15% scale jitter is plenty of variety.

## Camera

Constrain to **150–250 m above ground, 35–45° pitch**. This is not an arbitrary
preference:

- Below ~100 m the draped detail falls apart and everything vertical smears.
- That band is the aerial-oblique framing the client actually wants, and it is the
  framing the image model handles best.

Give them free heading and a dolly along the constrained band. Do not give them a
free-fly camera; they will fly to ground level, the scene will look bad, and they
will conclude the product is bad.

## Element placement

Read `assets/elements.json`. Every footprint is in real feet, so an element is
placed at a lon/lat, sampled onto the terrain surface for its ground elevation, and
extruded to its real height. Nothing scales.

- Buildings: box + simple roof prism, one or two greys. No textures.
- Ponds: a flat translucent plane at a chosen elevation, clipped to a polygon.
- Ribbons (driveway, trail): extrude the path with a width, draped on the surface.
- Polygons (paddock, food plot): drape onto the surface with a slight offset so they
  do not z-fight.

**Clear trees under new elements.** When an element lands, remove tree instances
inside its footprint plus a margin — 20 ft for buildings, 10 ft for ribbons. A barn
sitting inside a stand of timber is the most obvious tell that the scene is fake, and
in practice the client will point at it first.

## Screenshot

Two ways, both fine:

1. `<Canvas gl={{ preserveDrawingBuffer: true }}>` then `gl.domElement.toBlob()`.
   Simple, costs some memory and blocks a few driver optimisations.
2. Call `gl.render(scene, camera)` immediately before `toDataURL()` in the same
   frame. Works without the flag.

The capture must also emit the camera state and the visible element list, because
that is what becomes the prompt:

```json
{
  "heading": "NNE", "altitude_ft": 620, "pitch_deg": 41,
  "visible": ["lodge", "pond", "dock", "driveway"],
  "property": "Kings Creek"
}
```

Hand that to `scripts/make_prompt.py`.

## What to build first

A vertical slice, in this order, checking each one visually:

1. Terrain mesh from `terrain.json`, orbit camera. Does it look like the parcel?
2. Trees. Do they hug the timber edges?
3. Boundary line. Is it in the right place?
4. Two hard-coded elements. Do they sit on the ground at believable size?
5. Screenshot button. Does the PNG come out clean?
6. Only then: the element palette, drag-to-place, and auto-placement.

Steps 1–5 are the risky part and they are worth about a day. Steps 6 onward are
ordinary UI work.
