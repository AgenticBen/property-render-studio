# Property Render Studio — an AI agent Skill

Turn a US land listing into a 3D property world — real LiDAR terrain, real trees,
real roads and creeks, a draggable property line — and a screenshot that becomes a
photoreal AI drone render.

Paste a listing link. Two to five minutes later you get **one self-contained HTML
file**: your actual ground in 3D, buildings you can drag around, and a capture button
that turns the view into a render prompt. No install, no web server, no API key, works
offline and works off a USB stick.

This repo is packaged as a **Skill** — the `SKILL.md` folder format that works in
Claude and in ChatGPT. Install it once and your assistant knows how to run the whole
pipeline for you.

---

## Install

### Claude Code (CLI)

```bash
git clone https://github.com/AgenticBen/property-render-studio.git \
  ~/.claude/skills/property-render-studio
```

Restart Claude Code. Run `/skills` to confirm it loaded. For a single project instead
of everywhere, clone into `.claude/skills/` inside that project.

### Claude (desktop / web)

1. Download **`property-render-studio.zip`** from the
   [latest release](https://github.com/AgenticBen/property-render-studio/releases/latest).
2. Claude → **Settings → Capabilities → Skills → Upload skill**.
3. Select the zip.

### ChatGPT

1. Download the same **`property-render-studio.zip`** from the
   [latest release](https://github.com/AgenticBen/property-render-studio/releases/latest).
2. ChatGPT → profile icon → **Skills** → **Upload from your computer**.
3. Select the zip.

Skills in ChatGPT are available on Business, Enterprise, Edu and Healthcare plans, and
in Codex and the API.

### Codex / other SKILL.md-aware agents

Clone the folder wherever that tool reads skills from. The format is the same.

---

## Which host can actually run it?

The Skill is two things: **instructions** (`SKILL.md` + `references/`) and a **Python
pipeline** (`scripts/`) that downloads real elevation and canopy data. Hosts differ in
whether they can run the second part.

| Host | Reads the instructions | Runs the pipeline |
|---|---|---|
| Claude Code (CLI) | yes | **yes** — this is the intended home |
| Codex CLI | yes | yes, given the dependencies |
| Claude desktop / web | yes | no — sandbox has no outbound access to the USGS/Meta endpoints |
| ChatGPT | yes | no — same reason |

On the web hosts the Skill still earns its place: it knows the data-licensing rules,
the parcel-boundary pitfalls, the render-prompt recipe and the honesty rules, and it
will walk you through the workflow. But the one-command onboarding needs a real
machine. **Use Claude Code or Codex if you want the HTML file.**

### Requirements for the pipeline

```bash
pip install numpy rasterio shapely
```

Python 3.11+. Nothing else, and **no API key anywhere** — not for the data, and not
for the render either. See *Making the photo* below.

---

## Use it

Once installed, just say what you want:

> Here's a listing: https://www.land.com/property/… — show me this land in 3D.

The Skill asks a handful of plain-English questions — the link, what to call it,
whether you have a KML, and a **tick list of structures** you want to see on the land
(main house, pond, horse barn, putting green, deer stand, driveway…, plus an open box
for anything not on the list). Then it runs:

```bash
python3 scripts/onboard.py --lat 34.996359 --lon -81.416416 --acres 154 \
    --name "Hickory Grove" \
    --want "main_house,pond,dock,horse_barn,paddock,pool,driveway,trail" \
    --custom "Chapel:40x28x30"
```

Out comes `hickory-grove-3d.html`. Double-click it — no server, no install, works
offline. Hit **BUILD MY LIST** and it arranges your structures on the real terrain:
water first, then the main building, then the drive routed from a real public road,
then everything else biggest-first. Nothing lands on top of anything else and nothing
lands outside the property line.

Anything you named that isn't in the element library arrives as a grey volume of the
right size in the right place, which is all an image model needs.

### Making the photo

The capture button gives you two PNGs and a written prompt — it does **not** call a
render API, and the page never asks anyone for a key. A static HTML file that asks a
client for a billing key is a support conversation, not a product.

Instead you get click-by-click instructions for pasting the capture into
**Gemini** (best at keeping buildings and tree lines where they were put — start
here) or **ChatGPT** (slightly cleaner light, slightly looser about layout). Both have
free tiers. The guide includes two rescue prompts for the usual failures: a model that
ignores the reference image, and one that redraws instead of editing.

Labels come in three modes — *names + arrows* (default, each label leader-lined to a
dot on the thing it names), *names only*, and *clean* — and the prompt in two depths.
Reach for **highly detailed placement** the moment a render starts sliding buildings
around; it names every element's position in the frame and on the ground.

You can also drive the scripts directly — see `CLAUDE.md` for the developer loop and
`SKILL.md` for the full brief.

---

## What's in the box

```
SKILL.md                    the brief — the agent reads this first
CLAUDE.md                   operating manual for editing the code
VERSION                     one line, stamped into every built HTML
scripts/onboard.py          listing → finished HTML, one command
scripts/fetch_parcel.py     lat/lon → the county's real property line, owner-grouped
scripts/fetch_property.py   bbox or KML → terrain, trees, roads, creeks, place
scripts/build_viewer.py     data + app → one self-contained HTML file
scripts/make_prompt.py      camera state → render prompt
assets/viewer/app.js        the 3D app — all viewer behaviour lives here
assets/elements.json        element library, footprints in real feet
references/                 the deep detail, one file per subject
vendor/                     three.js 0.185.1, inlined at build time
```

Every built HTML carries its version in the top bar, so a screenshot a client sends
back identifies its own build. The version history is at the bottom of `SKILL.md`.

## Data sources

All free, keyless, and licensed for commercial use:

| Layer | Source | Licence |
|---|---|---|
| Elevation | USGS 3DEP 1 m LiDAR DEM | US federal public domain |
| Tree canopy | Meta / WRI Canopy Height Model v2 | CC-BY-4.0 |
| Roads | US Census TIGER/Line | US federal public domain |
| Creeks and ponds | USGS 3DHP | US federal public domain |

Google and Mapbox data are **not** used and must not be — both agreements name terrain
models and 3D building models built from their data as prohibited derivative content.
Citations are in `references/data-sources-and-legal.md`. The open sources are also
higher resolution, so there is no trade to make.

Renders carry *"Conceptual illustration. AI-generated. Not a survey."* and never carry
a dimension or a scale bar. Canopy data carries its CC-BY line.

---

## Known limits

This is a working tool, not a finished product. Honest list:

- **Parcel boundaries cover two counties so far** — York County SC and Chester County
  SC. Everywhere else falls back to a placeholder rectangle sized to the listed
  acreage, which the app colours amber and labels as a placeholder. Adding a county is
  a row in the registry in `scripts/fetch_parcel.py`, not code — PRs welcome.
- **US only.** The elevation, roads and hydrography sources are all US federal.
- **Canopy has a survey date and the ground does not stand still.** Timber gets cut,
  fields grow in. The Tree fill slider adjusts in both directions and the stat line
  always shows how many trees are surveyed versus invented.
- **The final render is a manual paste into Gemini or ChatGPT.** Deliberate — see
  *Making the photo*. It means the last step is not automated and not batchable from
  the page.
- **There is no fly mode.** It existed and was removed in 1.5.0 because it made people
  learn a control scheme to answer "what does it look like from over there". The view
  point picker — click a spot, the view glides over and orbits it — covers the need.

## Contributing

The highest-value contribution by a distance is **another county's parcel service**.
Search `"<county> <state> arcgis rest services parcels"` — most county GIS departments
publish through ArcGIS Online and never advertise the endpoint — then add a row to the
registry in `scripts/fetch_parcel.py` and open a PR.

## Licence

MIT — see [LICENSE](LICENSE). Bundled third-party code and data keep their own terms;
see [NOTICE](NOTICE).
