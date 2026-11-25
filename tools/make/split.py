"""05 관절 맞춤, 06 부위 나누기·저장: confirmed 04-touch/base.png -> one part per skeleton slot.

  python3 tools/make/split.py <char_dir> [--propose | --joints [<prefix>] | --recut | --fill-hidden | --draw-hidden [<min>] | --take-drawn <name>] [--look [codex|claude]]

--propose/--joints use 05-joints, cutting uses 06-parts (OUT below) and its <char>.aseprite. Only characters requested
with parts have these steps in their manifest. The stages never change 04-touch/base.* and require the preceding
confirmation. The old single 05-split step is retired: status.py refuses its manifests.

Joints: skeleton.json is the app's and never changes. image_gen follows the stick figure only loosely, so the agent
puts the joints on the confirmed drawing in 05-joints/fit.json: {"pivots": {bone: [x, y]}, "ends": {ik chain: [x, y]},
"tips": {bone: [x, y]}}, only the joints it moves. A tip is where an open bone (no child, no IK end: weapon, head,
foot) ends; without one the bone runs on in its parent's direction (a foot: forward, +x). A joint fit.json leaves out
whose only child sat on it in skeleton.json (a shoulder or hip girdle, 0 px long from the side) follows that child.
--propose writes a first fit.json when there is none: the stick figure's joints snapped to the drawing's limbs.
--joints draws the drawing at 8x with a cell grid and the fitted joints, a colour per limb and far limbs dashed
(05-joints/review/joints-8x.png; --joints <prefix> also those limbs alone at 16x, joints-<prefix>-16x.png), writes the
joint alerts to 05-joints/checks.json (joint_checks()) and does nothing else. A fit.json or edits.json changed after the cut needs --recut. A 04-touch/base.aseprite edited after touch.py
exported it (04-touch/touch.json) stops every run: request the pixel stage again.

The cut (first run, or --recut):
1. every opaque pixel goes to the nearest bone among the bones whose joints it lies between (else the nearest bone),
   ties to the part drawn later; bones join into parts by the slot's "bones";
2. the front part wins where parts overlap: a part takes from parts drawn before it the pixels its capsule covers
   (its bone lines + the limb's half thickness measured on the drawing); a limb in front of the torso also takes the
   torso's pixels within that half thickness of the joint it hangs from (a shoulder stone, a thigh from the hip);
3. a piece of one material inside another part's region of that material goes to that part when it is a sliver
   (SLIVER_PX or less), or when it is small (VOTE_PX, VOTE_SHARE of the region and of its part), the two parts do
   not meet at a joint and the piece holds none of its part's bone line;
4. OUT/edits.json, in order: [{"part": p, "cells": [[x, y], ...]} | {"part": p, "box": [x0, y0, x1, y1],
   "from": q}] (box corners included: q's pixels in it go to p); the later passes leave these pixels alone;
5. an outline pixel goes to the part whose fill it borders (4 sides first, then corners; the front-most of several);
   pieces of a part of ISLAND_PX or less, off its bone lines, join the part around them;
6. under-fill: each part grows UNDERFILL_PX around its joints under parts drawn later, never under a held part (all
   its bones without flesh, radius 0: the weapon), in the part's plain surface colour. The setup pose stays.
7. whole parts: every part takes the cells of its whole shape that parts drawn later hide (whole(): a limb the
   capsule of its bone with its own thickness, round ends under its neighbours; the torso, head and open ends their
   convex hull; not the weapon), the colours of the part's shown cells carried on (each hidden cell the most common
   colour of the nearest shown cells as deep inside the part, continued()) with the outline colour on the part's new
   edge. The setup pose stays. --fill-hidden does only this on the parts as they are (keeps rows the agent painted).
   --draw-hidden writes, for parts with many hidden cells, the picture the image model completes (OUT/draw/); after
   tools/make/gen.sh (or Codex's own image_gen), --take-drawn <name> lays the drawing over that part's hidden cells
   only when the shown cells come back as they are (take_drawn()), then checks and saves as below.
Writes OUT/rig.json (skeleton.json with the fitted joints + tips, edits, symbols, base) and
OUT/parts/<part>.json ({at, rows} in rig.json's symbols, the rig2d.py format).

Every run then keeps the parts as they are (rows the agent painted) and checks and saves: recompose (rig2d.py setup
pose) == base, every joint on the drawing and connected at +/-15 degrees, foreign material clusters, hidden pixels,
crumbs (cells that become fragments when one part is
hidden), tiny parts, each part's bone lines over its own pixels, the stand preview (one piece, none clipped);
OUT/layers/<part>.png, OUT/review/<part>-4x.png, OUT/recompose.png, OUT/review/joints-4x.png,
OUT/review/parts-sheet.png (each part alone, and the figure with each part hidden, crumbs in magenta),
OUT/review/stand-4x.png (the setup pose and every bone turned to its skeleton.json "rest" angle, feet on the
ground), OUT/review/motion-<joint>.png (rest, -15, +15 at 4x), OUT/review/misassigned-4x.png,
OUT/review/order.png (parts back to front), OUT/review/whole-4x.png (each part alone over the figure's shadow, cells
still missing from its whole shape in magenta), <char>.aseprite (RGB, one `<part>.base` layer per part, back to front)
and Aseprite's flattened image == base.
OUT/review/flex-4x.png shows every limb bent far on the whole figure (flex(); the "flex" check counts pieces, holes
and hidden fill shown per pose).
--look then shows the figure, review/whole-4x.png and the bent limbs to another model told only the part names, which
judges each part for anatomy and physics, twice apart (OUT/look.json; the "look" check warns about what both answers
name or one names as visible, and OUT/look-accepted.json does not let go, while the parts are unchanged).
Checks -> OUT/checks.json.
The status is the agent's: 05 and 06 are separate gates.
"""
import subprocess

from split_pkg.cli import main, run
from split_pkg.flex_review import FLEX_POSES, merge_looks, to_fix
from split_pkg.geometry import differ, fitted, HIDDEN_PX, is_group, joint_points, read, segments, sides, stack
from split_pkg.hidden_fill import complete, draw_inputs, DRAW_KEYS, DRAW_SCALE, hidden_of, stub, take_drawn, whole
from split_pkg.joints import joint_checks, joints_image, limb_names, propose, sides_check
from split_pkg.segment import assign, claim, front_wins, grow, nearest_bone, underfill


if __name__ == "__main__":
    raise SystemExit(main(__doc__))
