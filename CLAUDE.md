# Property Render Studio — instructions for Claude Code

Read `SKILL.md` first. It is the whole brief. This file is the operating manual for
working *inside* this folder.

## What this is

A land listing goes in. A single self-contained HTML file comes out: the client's
actual terrain in 3D, their actual roads and creeks, their property line, buildings
they can drag around, and a screenshot button that turns the view into a photoreal
render.

Everything here runs offline. **There is no API key anywhere in this product** and
there should not be one. A static HTML file that asks a client for a billing key is a
support conversation, not a product. The capture screen hands over two PNGs, the
prompt, and click-by-click instructions for Gemini and ChatGPT; the person pastes
them in themselves.

## Run it

```bash
# the normal path: someone pasted a listing link
#   -> open the page yourself, read lat/lon/acres off it, then:
python3 scripts/onboard.py --lat 34.996359 --lon -81.416416 --acres 154 \
    --name "Hickory Grove" \
    --want "main_house,pond,dock,horse_barn,paddock,pool,driveway,trail" \
    --custom "Chapel:40x28x30"

# no coordinates on the page
python3 scripts/onboard.py --address "Hickory Grove, SC 29717" --acres 154 --name "Hickory Grove"

# they sent a real boundary
python3 scripts/onboard.py --kml boundary.kml --name "Kings Creek"
```

Two to five minutes. Writes `<slug>/` (the data) and `<slug>-3d.html` (the thing you
send). Double-click the HTML — no server, no install.

Requires `numpy`, `rasterio` and `shapely`. `pip install numpy rasterio shapely`.

## Layout

```
SKILL.md                    the brief - read this first
scripts/onboard.py          listing -> finished HTML, one command
scripts/fetch_parcel.py     lat/lon -> the county's real property line
scripts/fetch_property.py   bbox or KML -> terrain, trees, roads, creeks, place
scripts/build_viewer.py     data + app -> one self-contained HTML
scripts/make_prompt.py      camera state -> render prompt (standalone copy)
assets/viewer/app.js        THE 3D APP. All viewer behaviour lives here.
assets/viewer/shell.html    the UI chrome around the canvas
assets/elements.json        element library - footprints in real feet
VERSION                     one line, stamped into every built HTML
<slug>/wishlist.json        the client's structure list, written by onboard.py
vendor/                     three.js 0.185.1, inlined at build time
references/                 the deep detail, one file per subject
```

## The edit loop

`assets/viewer/app.js` is the file you will actually change. It is plain ES-module
JavaScript, no build step, no TypeScript, no framework.

```bash
# edit assets/viewer/app.js, then:
node --check assets/viewer/app.js          # catch syntax errors before the browser does
python3 scripts/build_viewer.py --data ./kings-creek --out kings-creek-3d.html
```

**Always `node --check` before rebuilding.** The app is loaded as a module inside a
blob URL, so a syntax error anywhere silently aborts everything below it — the page
still renders terrain, and then nothing else works and the console is your only clue.

## Testing it without a person

The built page exposes `window.PRS` — scene, camera, controls, the `placed` array,
and the siting functions. Drive it with Playwright:

```js
await page.goto('file:///abs/path/kings-creek-3d.html');
await page.waitForTimeout(5000);                      // terrain + trees build
await page.evaluate(() => PRS.autoSite('gentlemans_farm'));
console.log(await page.evaluate(() => PRS.placed.map(p => p.key)));
```

Watch for `pageerror` events. That is how you catch the module-abort failure above.

## Things that will bite you

Each of these cost real time to find. They are load-bearing, not style.

**Instanced meshes must have `frustumCulled = false`.** Instance bounds come from the
source geometry, so the moment the origin leaves frame the renderer culls the entire
forest at once. It looks like the trees failed to load.

**The pin is not the parcel, and one parcel is not the listing.** Listing sites drop
their marker anywhere inside the property, and a 150 acre offering is usually two or
three tax parcels. `fetch_parcel.py` groups by owner mailing address and unions, with
a 25 ft grow/shrink so hairline gaps between independently-digitised neighbours close.
Skip that buffer and you get two polygons and a false "some land is missing" warning.

**Everything auto-placed must pass `fits(x, z, inset)`.** Inside the ring AND at least
`inset` feet from the nearest edge, because a 100 ft barn centred 20 ft inside the line
still hangs over it. `INMASK` is the per-cell version for the flood fill; it is
invalidated in `drawBoundary()` and rebuilt lazily, so dragging a corner re-solves.

**`autoSiteWish()` is a scoring pass, not a table of offsets.** That is what lets an
arbitrary intake list arrange itself instead of only the five stock concepts. Every
`LIB` entry carries `near: [minFt, maxFt]` and `anchor: 'house'|'water'|'road'|'plot'|'none'`;
add those two fields and a new element sites itself. Order is water → main building →
drive from a real road → everything else biggest-first, because the big flat bench is
the scarce resource. Structures the client named that are not in `LIB` arrive through
`P.custom` as grey volumes with real dimensions - do not try to model them.

**Camera moves are timed off the clock, not off frame dt.** `stepGlide(now)` takes
the rAF timestamp and divides by 700 ms. An accumulated per-frame counter looks fine
on a small parcel and turns into a five second crawl on a big one in software
rendering, because the frame rate collapses. Any glide object must carry
`start: null` or the first subtraction is `now - undefined` and every coordinate
downstream becomes NaN.

**There is no fly mode, on purpose.** It existed, worked, and was replaced by the
pivot picker because it made people learn a control scheme to answer "what does it
look like from over there". Don't reintroduce it without a real reason.

**The picture and the prompt read from one plan.** `labelPlan()` computes every
visible element's frame position once; `drawLabelledPNG()` and `placementBlock()` both
consume it, and `LASTPLAN` holds it between the capture and the prompt. Two passes
that each project their own positions is how the numbers in the image stop matching
the numbers in the text.

**Leader lines need a minimum offset.** The label ring used to start at 1.6 × font
size, which put the pill on top of its own anchor and hid the line underneath it -
arrow mode and plain mode rendered identically. It starts at 3.0 now.

**Ponds are dams, not basins.** A closed natural bowl barely exists on a hillside.
Measured on Kings Creek: zero natural closed basins, 3,234 once you model a dam. The
point the user clicks is the dam; fill upstream from it, never below the dam base.

**The driveway A\* needs its closed set.** The heuristic never over-estimates, so a
node is final the first time it leaves the heap. Without closing them, stale heap
duplicates get re-expanded, the search burns its entire 400k budget without reaching
the target, and it presents as "auto-site hangs for two minutes", not as a routing bug.

**Flood fill reuses one scratch buffer, stamped with a generation counter.** The pond
search runs thousands of fills. Allocating a fresh `Uint8Array(COLS*ROWS)` inside each
one is the difference between 0.4 s and two minutes.

**The tree slider is two features on one control.** Below 100% it strides the
surveyed array; above 100% it appends from `FILLPTS`, a jittered grid of open spots
inside the ring built once per boundary. The shuffle is deterministic so raising the
slider ADDS trees rather than rearranging the forest under the client, and `buildTrees`
re-applies clearings for everything in `placed` or the next nudge drops a forest on
the lodge.

**Trees come from grid sampling, not `ndimage.label`.** Labelling connected canopy
merges a solid forest into a handful of giant blobs — 812 "trees" on a parcel that
has 7,159. The sampler uses a fixed RNG seed so reruns are byte-identical.

**The DEM request needs `imageSR=<UTM EPSG>`.** Ask 3DEP in Web Mercator and it hands
back 1.22 m pixels at this latitude instead of 1 m, silently.

**three 0.185 ships a split build.** `three.module.js` imports `./three.core.js`, so
`build_viewer.py` has to inline both and rewire the specifier. If you bump the
version, check that the import rewriting still matches.

## Versioning

`VERSION` at the root is the single source of truth. `build_viewer.py` reads it and
stamps it into the top bar of every HTML, so any screenshot a client sends back
identifies its own build. **Every change to the app, the scripts or SKILL.md bumps
`VERSION` and adds a row to the version history table at the bottom of SKILL.md.**
Patch for a fix, minor for anything a user would notice.

## Rules that are not negotiable

- **No Google or Mapbox data.** Not for terrain, not for imagery, not as a render
  reference. Both agreements name terrain models and 3D building models built from
  their data as prohibited examples. `references/data-sources-and-legal.md` has the
  citations. The open sources are also higher resolution.
- **Real terrain, invented buildings.** Never let a building's geometry come from
  data, and never let the ground come from imagination.
- **Say when the property line is a placeholder.** It is the single most important
  number on the screen for a buyer. The app colours a placeholder amber and a real
  boundary red; keep that.
- **Renders carry "Conceptual illustration. AI-generated. Not a survey."** and never
  carry a dimension or a scale bar.
- **Keep the CC-BY line** for the Meta/WRI canopy data.
