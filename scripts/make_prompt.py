#!/usr/bin/env python3
"""
make_prompt.py - turn a capture (camera state + visible elements) into the
render prompt. The point of building the prompt from state rather than asking
the user to write one is that the camera already knows where it is looking.

    python3 make_prompt.py capture.json > prompt.txt
    python3 make_prompt.py capture.json --model pro   # 4K final wording
"""
import argparse, json, sys

LOOKS = {
  "lodge": "Lodge - board-and-batten or vertical metal siding in deep charcoal or weathered barn red, standing-seam dark metal roof, deep covered porch on the view side, stone chimney, warm interior light in two or three windows",
  "equipment_barn": "Equipment barn - matching metal siding, larger footprint, gravel apron, open bay doors",
  "horse_barn": "Horse barn - long low metal or timber barn, centre aisle, cupola vents",
  "covered_arena": "Covered arena - large clear-span metal building, open sides",
  "guest_cabin": "Guest cabin - small timber cabin, metal roof, covered porch",
  "pavilion": "Open pavilion - timber posts, metal roof, no walls",
  "skinning_shed": "Skinning shed - small utilitarian metal outbuilding",
  "deer_stand": "Elevated box stand - weathered timber, small, on four legs",
  "pond": "Pond - still dark green-brown water with sky reflection, natural irregular shoreline, low unmanicured grass bank",
  "dam": "Earthen dam - grassed embankment, mown",
  "dock": "Dock - simple timber dock, no railing",
  "driveway": "Driveway - compacted crushed granite, warm buff-grey, softly curving, mown shoulders",
  "trail": "Trail - mown or dirt two-track through timber",
  "fence": "Fence - four-board black or split-rail along the frontage",
  "paddock": "Paddocks - grazed grass, board fencing, gates",
  "food_plot": "Food plots - distinct rectilinear green clearings inside the timber, crop texture not lawn",
  "putting_green": "Putting green - tight mown bentgrass, subtle contour, sand bunker",
  "fire_pit": "Fire pit - stone ring, gravel surround, a few chairs",
  "fall_zone": None,   # never rendered; it is a planning overlay only
}

TEMPLATE = """Image 1 is a 3D massing study of a real property, built from real LiDAR terrain and
real tree-canopy data. The camera looks {heading} from {altitude_ft} ft above ground at a
{pitch_deg} degree tilt. Grey volumes are proposed buildings at true scale. Blue surfaces are
proposed water. Tan ribbons are proposed roads and trails.

Produce a photorealistic aerial drone rendering of this property AS BUILT, from the exact
camera position and angle of Image 1.

ABSOLUTE CONSTRAINTS - these override every aesthetic consideration:
- Keep the terrain, ridge lines, tree lines, creek corridors, roads and property shape of
  Image 1 EXACTLY as they are. Do not reshape a hill. Do not move a road. Do not add a
  mountain, lake or horizon feature that is not in Image 1.
- Replace each grey volume with a finished building at the SAME position, footprint and
  height. Do not move, resize, add or delete any volume.
- Do not render any text, label, number, logo or signage anywhere in the image.

ELEMENTS VISIBLE IN THIS VIEW:
{elements}

CHARACTER: {region} rural, understated, a working property - not a resort.
LIGHT: {light}, long soft shadows, slight golden warmth, light haze on the far treeline.
Season: {season}.
QUALITY: photographic, full-frame camera with a 35 mm lens from a drone. Natural colour.
No HDR halos, no oversaturation, no lens flare, no vignette, no painterly style, no CGI
plastic sheen.

Aspect ratio 16:9. Resolution {res}."""


def build(cap, model="flash"):
    lines = []
    for key in cap.get("visible", []):
        text = LOOKS.get(key)
        if text:
            lines.append("- " + text)
    if not lines:
        lines.append("- (no built elements in frame; render the land as it is)")
    return TEMPLATE.format(
        heading=cap.get("heading", "north"),
        altitude_ft=cap.get("altitude_ft", 650),
        pitch_deg=cap.get("pitch_deg", 40),
        elements="\n".join(lines),
        region=cap.get("region", "Southeastern Piedmont"),
        light=cap.get("light", "late afternoon, sun low from the west"),
        season=cap.get("season", "early autumn, hardwoods just beginning to turn"),
        res="4K" if model == "pro" else "2K",
    )


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("capture")
    ap.add_argument("--model", choices=["flash", "pro"], default="flash")
    a = ap.parse_args()
    print(build(json.load(open(a.capture)), a.model))
