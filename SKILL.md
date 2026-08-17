---
name: property-render-studio
description: Turn a US land listing into a 3D property world - real LiDAR terrain, real trees, real roads and creeks, a draggable property line, and a screenshot that becomes a photoreal AI drone render. Use this skill whenever someone gives a land listing link (land.com, LandWatch, Zillow, LandSearch, Realtree, Whitetail Properties, a Land id / land.id share or KML) and wants to see it, or asks to visualise raw land before buying it, mentions property renders, site plans in 3D, "what would this property look like with a lodge and a pond", gentleman's farm / equestrian village / hunting preserve / food plot layouts, or asks to scaffold, extend or debug the Property Render Studio app. Also use it when someone needs elevation, terrain or tree-canopy data for a US parcel, or asks which map data is safe to feed into an image model.
---

# Property Render Studio · v1.7.0

Turn a parcel of raw land into a stylised 3D world the client can move around, drop
buildings and ponds onto, and export as a photoreal drone render.

The product exists because image models have no coordinate system. Ask one for "a
lodge overlooking a pond" and it paints a blue blob wherever the composition wants
one, often on a ridge. The fix is not a better prompt - it is to **show** the model
the composition. A screenshot of a 3D massing view is that composition, which is why
the screenshot button, not the renderer, is the heart of this product.

## Start here: onboarding a new property

This is the common case. Someone pastes a link and wants to see the land.

### 1. Ask these questions, and only these

Ask them in one message. Nothing here needs a GIS answer, and nobody should have to
know what a shapefile is to get a picture of their land.

1. **The listing link, or the address.** Any of land.com, LandWatch, Zillow,
   LandSearch, a Land id share link, or just "400 acres off Ore Bank Rd, York
   County SC".
2. **What is it for?** Family compound / gentleman's farm, equestrian, hunting,
   golf-and-guests, or just the land as it is. This picks the starting kit.
3. **What should we call it?** Goes on the window and the file name.
4. **Which structures do you want to see on it?** Give them the list below as a
   tick list, and finish with an open box. This is the question that decides what
   the render is actually of, so do not skip it or guess.

   ```
   HOUSE & LIVING          WORKING                  WATER & LAND
   [ ] Main house          [ ] Equipment barn       [ ] Pond
   [ ] Lodge / barndo      [ ] Horse barn           [ ] Dock
   [ ] Guest cabin         [ ] Hay barn             [ ] Boat ramp
   [ ] Bunkhouse           [ ] Garage / shop        [ ] Food plots
   [ ] Pavilion            [ ] Workshop             [ ] Paddocks
   [ ] Fire pit            [ ] Greenhouse           [ ] Orchard
                           [ ] Chicken coop         [ ] Kitchen garden

   SPORT & LEISURE         HUNTING                  ACCESS
   [ ] Pool                [ ] Deer stand           [ ] Driveway
   [ ] Putting green       [ ] Skinning shed        [ ] Trails
   [ ] Tennis court        [ ] Shooting range       [ ] Entry gate
   [ ] Pickleball court    [ ] Observation tower
   [ ] Riding arena
   [ ] Covered arena

   Anything else you want to see? ______________________________
   (name it and roughly how big, e.g. "a chapel, about 40 x 28 ft")
   ```

5. **Do you have a KML or a Land id export?** If yes, the property line is exact. If
   no, say so plainly - the line comes from the county parcel map, or falls back to a
   placeholder rectangle they drag into place. Do not stall onboarding over this.

Do not ask about coordinate systems, DEM resolution, tree spacing, render models or
API keys. Every one of those has a working default.

### 2. Read the listing yourself

**Do not write a scraper for the listing site.** Those pages sit behind bot
protection and their markup changes monthly, so a scraper is a support burden that
breaks silently and blames the data.

Open the page with WebFetch (or a browser tool) and read three things off it:

- **latitude and longitude** - every listing site embeds a lat/lon for its own map widget
- **acreage**
- **county and state** (a sanity check; the pipeline resolves this itself)

If the page has no coordinates, fall back to the town and ZIP from the listing.

### 3. Run one command

```bash
# from the listing page, with their structure list
python3 scripts/onboard.py --lat 34.996359 --lon -81.416416 --acres 154 \
    --name "Hickory Grove" \
    --want "main_house,garage_shop,pond,dock,horse_barn,paddock,pool,food_plot,deer_stand,driveway,trail" \
    --custom "Chapel:40x28x30"

# no coordinates on the page
python3 scripts/onboard.py --address "Hickory Grove, SC 29717" --acres 154 \
    --name "Hickory Grove" --want "lodge,pond,driveway"

# they have a real boundary
python3 scripts/onboard.py --kml boundary.kml --name "Kings Creek" --want "..."
```

`--want` takes library keys, comma-separated. `--custom` takes anything they typed
in the open box, as `Name:WidthxDepthxHeight` in feet - you pick the dimensions from
what the thing actually is, because a grey volume of the right size in the right
place is all an image model needs. It does not need us to have modelled a chapel.

The full key list is in `assets/elements.json` and at the top of
`assets/viewer/app.js`. If they name something close to an existing key, use the key -
"shop" is `garage_shop`, "stables" is `horse_barn`, "cabin" is `guest_cabin`.

Two to five minutes, no API key, and it writes one self-contained HTML file. They
double-click it. No install, no web server, works offline and works from a USB stick.

### 3b. Where the property line comes from

`onboard.py` tries the county assessor's GIS before it falls back to a guess, and
this is the part worth understanding because the line is the client's most important
single piece of data.

Two things make it harder than one query:

- **The pin is not the parcel.** Listing sites drop their marker wherever the agent
  clicked. It lands somewhere inside the property, so the parcel it hits is *a*
  parcel of the listing, not necessarily the whole thing.
- **Big listings are several parcels.** A 154 acre offering is usually two or three
  tax parcels sold together. Query the pin alone and you get a property line that
  cuts the land in half.

So the lookup takes the pin's parcel, finds every parcel with the same owner mailing
address, drops the ones that are small or more than 1.6 miles away (the owner's house
in town is not part of the farm), and unions the rest. Adjacent parcels are digitised
independently and rarely share vertices exactly, so it grows each polygon 25 ft before
the union and shrinks it back after — otherwise the hairline gap between them leaves
you with two polygons and a warning about missing land that is not missing.

`scripts/fetch_parcel.py` carries the county registry. **Adding a county is a row in
that list, not code.** Find candidates by searching "<county> <state> arcgis rest
services parcels"; most county GIS departments publish through ArcGIS Online and never
advertise the endpoint. Confirmed working today: York County SC (full attributes,
owner grouping) and Chester County SC (geometry and tax map number only — a public
third-party copy, so no owner field and therefore no grouping).

**Always check the acreage the county reports against the listing.** When they differ
by more than 15% the script says so on the page, because a listing is very often a
piece being carved out of a larger tax parcel. That line is the parent parcel, not
the sale, and telling a buyer otherwise is the one mistake in this whole product that
actually costs money.

Counties with no open service fall back to a placeholder rectangle sized to the listed
acreage. Say the word *placeholder* out loud when you hand that over.

### 3b-2. How the structure list gets built on the ground

The list becomes a **BUILD MY LIST** button at the top of the app's left panel, and
that button runs `autoSiteWish()`. It is a scoring pass, not a table of offsets,
which is the only way an arbitrary list works instead of the five arrangements
somebody thought of in advance.

The order is deliberate:

1. **Water first**, because everything with a view orients to it and it is the one
   element the terrain can refuse outright. If nothing on the parcel will hold a
   pond, it says so instead of drawing one on a hillside.
2. **The main building**, scored over the whole parcel for slope, elevation above
   the water and a view.
3. **The drive**, routed from the nearest real public road by A* with a grade
   penalty, the way a farm road actually gets built.
4. **Everything else, biggest first** - a covered arena needs the one big flat bench
   and a fire pit will fit anywhere left over.

Every element carries a preferred distance band from what it belongs near: a pool
sits 80-220 ft from the house, food plots 600-2,600 ft out, a deer stand right beside
the plot it watches, a dock on the water, an entry gate on the road. Elements you
would naturally have several of - paddocks, food plots - scale with the acreage.
Nothing lands on top of anything else, and nothing lands outside the line.

### 3c. Everything the app proposes stays inside the line

Auto-siting only considers ground that is inside the boundary with a 90 ft inset, so a
building's footprint does not hang over the line. Programme elements that would land
outside are walked back toward the middle of the parcel rather than clamped to the
edge of the downloaded tile. Ponds are stepped down until no more than 12% of the pool
floods past the boundary, and whatever remains is labelled with the percentage — a dam
that floods the neighbour is a real problem on real land, not a rendering artefact.

The driveway is the deliberate exception. It has to start at a real public road, which
is outside the property by definition.

The download window is the parcel plus a 16% margin on every side, on purpose.
Public roads, creeks and the neighbouring treeline all live **outside** the property
line, and a road that stops dead at the boundary looks wrong - the image model will
faithfully render it stopping dead.

### 4. Hand it over with the right expectations

Say all three of these:

- The **ground is real** - LiDAR, so every ridge, draw and creek is their actual land.
- The **buildings are invented** and every one is draggable.
- If the property line is a placeholder, say the word *placeholder*, and walk them
  through the **Property line** card at the top of the right panel: tick **Edit the
  property line**, drag the big white balls to move a corner, **press a small yellow
  dot** on any edge and it becomes a new corner you are already dragging,
  double-click a corner to delete it. **Undo** and **Reset line** sit right there,
  which is what makes people willing to touch it at all.

  The dots used to require a double-click on a tiny sphere, and grabbing one wrote
  to `ring[undefined]` and did nothing. If someone reports that the middle balls
  "aren't moving", they are on a build before 1.6.0.

## The one rule that shapes everything

**Real terrain, invented buildings.** The ground comes from LiDAR, so ridges, creek
valleys and tree lines are the client's actual land. Everything the client is
considering *building* is a grey box until the image model dresses it.

That split is what makes the output useful for a buy/no-buy decision. A synthetic
world would be prettier to build and worthless to decide from, because the land is
the thing being evaluated. It also removes the hardest problem in the spec: nothing
needs auto-scaling, because a barn is 100 x 60 ft and the parcel is georeferenced.
Both are already in feet, on the ground, in the right place.

## Data sources - this part is not a preference

Use **only** these. All are free, keyless, and licensed for commercial use.

| Layer | Source | Licence |
|---|---|---|
| Elevation | USGS 3DEP 1 m LiDAR DEM | US federal public domain |
| Tree canopy | Meta / WRI Canopy Height Model v2 | CC-BY-4.0 (one attribution line) |
| Roads | US Census TIGER/Line | US federal public domain |
| Creeks and ponds | USGS 3DHP (the maintained replacement for NHD) | US federal public domain |

**Do not build terrain from Google or Mapbox data, and do not feed their imagery to
an image model.** This is not caution, it is the explicit text of both agreements -
Google's terms name "build terrain models based on elevation values" and "create 3D
building models" as worked examples of prohibited derivative content. Read
`references/data-sources-and-legal.md` before anyone suggests a shortcut, because
the shortcut is usually "just grab it off Google Earth" and it would sink the
product. The open path is also higher resolution, so there is no trade to make.

## Build order

Work in this sequence. Each step produces something you can look at, which is how
you avoid discovering at the end that the renders were never going to be good enough.

### 1. Get the ground

`scripts/onboard.py` calls this for you. Run it directly when you already have a bbox:

```bash
python3 scripts/fetch_property.py --bbox W S E N --out ./<slug> --name "<Property>"
python3 scripts/fetch_property.py --kml boundary.kml --out ./<slug>
```

Writes `terrain.json` (elevation grid in feet), `trees.json` (instances with real
per-tree height), `context.json` (roads, creeks, waterbodies), `meta.json` and the
source `dem.tif`.

Sanity-check it before moving on: render a quick hillshade PNG from `terrain.json`
and confirm the drainages and open fields look like the parcel. If the terrain is
wrong, everything downstream is decoration.

Read `references/data-pipeline.md` for the Land id gotchas - the export silently
drops overlay parcel boundaries, and large maps fail to download at all. Those two
account for most onboarding failures.

### 2. Build the viewer

**There is already a working one.** `assets/viewer/app.js` is a complete, tested
three.js viewer: displaced terrain, instanced trees with per-tree height, the
property line drawn as a boundary curtain with draggable corners and double-click
vertex insertion, real roads and creeks, an element palette, double-click placement,
tree clearing, a live scale bar, auto-siting, and the screenshot-to-render loop.

```bash
python3 scripts/build_viewer.py --data ./<slug> --out <slug>-3d.html
```

That bundles three.js, the app and the property data into one self-contained HTML
file - no CDN, no npm install, no web server. Extend it rather than starting over;
a build step is where a tool stops getting used.

If you do rebuild it as a Vite + React + React Three Fiber app, the full
component-by-component spec is in `references/viewer-spec.md` - including the camera
constraints and the instancing gotcha that will otherwise make your entire forest
silently disappear.

Use **three / React Three Fiber**, not Cesium. Cesium is the better globe engine in
the abstract, but this scene is one property, not a planet, and three has roughly
fifty times the ecosystem presence - which matters a great deal when a coding agent
is writing the code, because it will get three right first try and hallucinate
Cesium's API surface.

`window.PRS` on the built page exposes the scene, the camera, the placed list and
the siting functions, so an agent can drive the viewer headlessly (Playwright) to
batch out views without a person clicking.

### 3. Place elements

`assets/elements.json` holds the element library - every footprint in real feet,
grouped into concepts (gentleman's farm, equestrian village, hunting preserve,
family compound, golf retreat, backyard putting green). Adding a concept is a block
of JSON, not new code. That is the whole generalisation mechanism.

Placement has three modes and all three should exist:

- **Auto-site**, one button per concept. It picks the water first because everything
  else orients to it, then scores the lodge over the whole parcel, then routes the
  drive from the nearest real public road, then scales the rest of the programme to
  the acreage.
- **Kit drop**, which places a whole concept around a point you click.
- **Drag to adjust**, because auto-placement will be roughly right and the client
  will always want to nudge it. Snap to the terrain surface on drag.

When an element lands, **clear the trees underneath it** - remove instances whose
footprint intersects the new object plus a small margin. Buildings sitting inside a
stand of timber is the single most obvious tell that the scene is fake.

Two algorithms in there are worth knowing about before you touch them:

- **Ponds are dams, not basins.** A closed natural bowl barely exists on a hillside,
  so an unconstrained flood fill either finds nothing or drowns the county. The point
  you click is the dam; the fill goes upstream from it and never below the dam base.
- **The drive is A\* with a grade penalty**, over a *closed* set. The heuristic never
  over-estimates, so a node is final the first time it leaves the heap. Drop the
  closed set and the search burns its whole budget re-expanding stale duplicates and
  never reaches the target - which reads as "auto-site hangs", not as a routing bug.

### 4. Screenshot and render

The capture button grabs the canvas *and* the camera state (heading, altitude above
ground, pitch) and the list of elements currently in frame. Those become the render
prompt.

It produces **three** pictures from one capture, chosen from a dropdown:

- **Names + arrows** - every element numbered, in small type, each pill joined by a
  thin white line to a white dot sitting on the thing it names. This is the default
  and the one to use.
- **Names only** - the same numbered pills without the leader lines.
- **Clean** - the massing study, no words.

Use a labelled one by default. An image model reads text in a reference image and
uses it to decide what a grey box is meant to become; a barn and a lodge are the same
volume otherwise. The arrows matter because a label near two grey boxes is ambiguous
and the model will guess. The prompt then has to explicitly order all of it removed
from the output, and it does - that clause is added only in the labelled modes, and
it names the leader lines and dots as well as the text.

Label placement is a real layout pass, not a nudge loop: candidate positions on
expanding rings around each anchor, first non-colliding one wins, then leader lines
drawn before the pills so a tail never crosses its own label. Type is image height /
72. It was /46 and the captions buried the property.

**And two prompt depths:**

- **Standard** - the composition, the constraints, and what each visible element
  should look like.
- **Highly detailed placement** - all of that plus a numbered inventory keyed to the
  numbers in the picture, each with where it sits in the frame ("left of centre,
  lower middle, 27% across, 60% down") and where it sits on the ground ("1,504 ft
  east of the main building, 46 ft above it, 559 ft elevation").

Reach for the detailed one the moment a render starts moving things. A model told
only "a barn and a pond" will slide the barn up the hill to balance its composition;
a model told exactly where the barn is in the frame will not. It roughly doubles the
prompt length, which is the point.

The prompt also states **where in the world the property is** (county, state, region),
how wooded it is and how much relief it has, all read from the data rather than from
memory. Vegetation, light and architecture all hang off that, and it is the cheapest
accuracy a prompt can buy.

**There is no API key and no renderer in the page.** That was tried and taken back
out. A static HTML file that asks a client for an API key is a support conversation,
not a product, and the client is not the person who should be holding a billing key
for a render they are looking at once.

Instead the capture screen is an instruction sheet. It gives them the two PNGs, the
prompt, and a **How to make the photo** screen with click-by-click steps for two
tools, both of which have a free tier and neither of which needs anything technical:

| Tool | Where | Why |
|---|---|---|
| Google Gemini (Nano Banana) | gemini.google.com | Best at keeping the terrain, tree lines and building positions exactly where they were put. Start here. |
| ChatGPT (GPT Image) | chatgpt.com | Slightly cleaner materials and light, slightly looser about the layout. Check the buildings did not wander. |

The guide also carries the two rescue prompts that fix the common failures - a model
that ignores the reference image, and a model that redraws instead of editing.

Cap the refinement loop at eight generations per view. An unbounded loop is how the
economics die and how a repeatable workflow quietly turns back into a person.

## Do not chase photorealism in the 3D view

The instinct is to make the WebGL scene look real so the image model has less work
to do. It is backwards, and it costs weeks.

Satellite imagery is draped top-down, so below roughly 100 m the trees are painted
flat on the ground and every vertical surface smears. More importantly, a clean
flat-shaded massing pass is a *better* prompt: it states position, footprint and
height unambiguously and leaves the model free to do the only thing it is good at,
which is materials, light and mood. Grey boxes, one strong sun angle so shadows read
as form, 35-45 degree pitch, 150-250 m above ground.

## Moving around

Orbit controls swing around one pivot, which is right for looking at a property and
useless for looking at a corner of one. The answer is to make the pivot a thing you
set, not a thing you work around:

- **Set view point** turns the cursor into a crosshair. Click any spot on the land
  and the whole view slides over so that spot is the centre - same angle, same
  height, so nothing jumps. From there dragging circles it and the wheel zooms into
  it. **Reset to the middle** appears alongside and puts it back.
- **The scroll wheel zooms toward the cursor**, not toward the pivot, so you can
  creep in on a detail without re-centring at all.
- **Shift-click** does the same as the button, for anyone who finds it.

An earlier version of this was a WASD fly mode. It was more powerful and much worse:
it asked people to learn a control scheme in order to answer the question "what does
it look like from over there". If someone asks for free flight again, the honest
answer is that the pivot picker covers the actual need at a fraction of the
explaining. The moves glide over 0.7 s rather than cutting, and the progress comes
from the clock rather than from accumulated frame time - on a big parcel the frame
rate drops far enough that a per-frame counter turns a 0.7 s move into a crawl.

## When the trees do not match the aerial photo

They will not always, and the client will notice. Say why rather than adjusting until
it looks right: the canopy model has a survey date and the ground does not stand
still. Timber gets cut, fields grow in, storms open holes.

The **Tree fill** slider handles both directions:

- **Below 100%** thins the surveyed trees. Use it when the parcel has been logged
  since the survey.
- **Above 100%** plants new ones on open ground, up to a fully wooded property at the
  far right. Use it when the parcel reads too bare against current imagery, or when
  the client wants to see it as timber.

Planted trees only ever go **inside the property line**, and they take their heights
from the distribution of the real trees on that same parcel, so filled-in ground
matches the timber next to it. Density feathers out over the last 130 ft so the new
forest fades into the boundary rather than stopping at it in a dead straight line -
trees do not know where a property line is, and a render that says otherwise reads as
fake instantly.

The stat line shows the split (`21,056 (+3,038)`) so it is always visible how many
trees are surveyed and how many are invented. Moving the slider is a judgement call,
not a correction - say so if the render is going to a lender or a seller.

## Honesty rules that ship with every render

These are cheap to honour and expensive to retrofit, and the client is showing these
images to sellers, partners and lenders.

- Every exported render carries **"Conceptual illustration. AI-generated. Not a
  survey."** in the corner.
- Never put a number, dimension or scale bar on a render. The 3D view may show
  measurements; the render never does, because a number on a render is a promise the
  render cannot keep.
- The property line is the client's most important single piece of data. Draw it from
  their supplied geometry, never inferred from imagery, and **say which it is** - the
  app colours a placeholder line amber and a real one red for exactly this reason.
- Canopy data needs its CC-BY line: *Canopy data (c) Meta / World Resources Institute,
  CC-BY-4.0. Elevation: USGS 3DEP.*

## Reference files

| File | Read it when |
|---|---|
| `references/data-sources-and-legal.md` | Before choosing any map or imagery source, or if anyone proposes Google/Mapbox |
| `references/data-pipeline.md` | Onboarding a property, or a Land id import came back empty |
| `references/viewer-spec.md` | Building or extending the 3D app |
| `references/render-loop.md` | Wiring the screenshot -> prompt -> render loop, or auto-placement |

## Scripts

| Script | Does |
|---|---|
| `scripts/onboard.py` | listing link or address -> the finished HTML, one command |
| `scripts/fetch_parcel.py` | lat/lon -> the county's real property line, owner-grouped |
| `scripts/fetch_property.py` | bbox or KML -> terrain + trees + roads + creeks + place |
| `scripts/make_prompt.py` | camera state + visible elements -> render prompt |
| `scripts/build_viewer.py` | property data + viewer source -> one self-contained HTML file |

## Version history

The version lives in one file, `VERSION`, which `build_viewer.py` reads and stamps
into the top bar of every HTML it builds. **Bump it and add a line here in the same
commit as any change to the app, the scripts or this brief** - otherwise a client
sends back a screenshot and nobody can tell which build it came from.

| Version | What changed |
|---|---|
| **1.7.0** | Capture screen rebuilt. Labels are numbered, much smaller (image height / 72, was / 46) and laid out by a real collision pass instead of a nudge loop. New **Names + arrows** mode draws a leader line from each label to a dot on the thing it names. New **Highly detailed placement** prompt lists every numbered element with its position in the frame and on the ground. |
| **1.6.0** | Property line editing rebuilt: press a midpoint dot and it becomes a corner you are already dragging (it used to be an unhittable double-click that silently wrote to `ring[undefined]`). Undo and Reset line. Handles scale with the parcel. The property line moved into its own card at the top of the right panel. The render prompt's tree-cover wording now follows the tree fill slider and says when it no longer matches the survey. |
| **1.5.0** | Fly mode replaced with the view point picker - crosshair, click a spot, the view glides over and turns around it, with Reset to the middle. Glides timed off the clock rather than frame count. |
| **1.4.0** | Structure checklist at intake, `--want` / `--custom`, and `autoSiteWish()` - a scoring pass that arranges an arbitrary list. API key and in-page renderer removed, replaced with the How to make the photo guide. Zoom toward the cursor. |
| **1.3.0** | Tree fill slider: below 100% thins the survey, above 100% plants inside the line, feathered at the boundary. |
| **1.2.0** | Real county parcel boundaries with owner grouping. Everything auto-placed constrained inside the line. Ponds confined so they stop flooding the neighbour. |
| **1.1.0** | Onboarding from a listing link, labelled capture PNG, A* closed set (auto-site went from hanging for two minutes to 0.3 s). |
| **1.0.0** | First build: terrain, trees, roads, creeks, element library, screenshot to prompt. |
