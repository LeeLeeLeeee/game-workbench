# Idle key poses — phase 1

Three editable Aseprite timeline frames map to planned frames **f1 neutral, f3 inhale, f5 settle**, in that order. Each holds for 140 ms as a placeholder; these are not the six-frame animation. The actual Aseprite export is `keyposes.png`, with three untrimmed 96×84 cells. `source-vs-keyposes.png` uses those exported cells and places the original and corrected Base beside them. `draw-keyposes.py`, `assemble-keyposes.lua` and `make-review.py` retain the drawing, assembly and review steps; the seven Aseprite layers partition visible pixels and do not invent hidden limb structure.

## Sources and reference

SHA-256 hashes:

| File | SHA-256 |
| --- | --- |
| `../shared/original.png` | `2c662ca1492052a58f0e5fb4e3393ba5b37fcc8ec3e04a9bb97ca87d7b43fb10` |
| `../shared/base.png` | `c859c1e7f3ebe1fefd2640c09dfe014d9784e99c365be8e3ac7104b2c1cbb65f` |
| `../shared/base.aseprite` | `a66fb6144abebb10dabc40aaca9a06561bb60c32021514f27d8d6bd30170a887` |
| `../references/idle-v1.png` | `5302414aece4b1765cf8f04ffb3d1c533588d49443c585b8befb7840ed848098` |
| `../references/idle-v1.prompt.txt` | `5a98e34fc04dcfafb62a881407cf20483dc6c0a0b5fd602b82394364b6023551` |
| `../references/idle-v1.json` | `266fdac0ae9bce45a52494c5172438caca5ff28b72db89d54208563a0ae0f5c9` |
| `request.json` | `c9bd746ab38238dae545eb19b1c46cf9df80dcd811189259f7e66c6e8cfb1fdd` |
| `keyposes.aseprite` | `6d4961745a72f00c968be3cdbefe8bf0516e6a57ca7bc808cbd2864c43ce6fb6` |
| `keyposes.png` | `a28b58b673122e60e8d4022e506ed29b9310f3ec42a29f1e69fea6ae7186a4df` |
| `keyposes-4x.png` | `17f7bd2a6399f15880cd8ecc69ecd96f8e8744ffa1435e05a15f373a466a2372` |
| `source-vs-keyposes.png` | `39d98cfa855dcb3c4f79cbcade04ed1f2baa0abe1f4669b37a06c92c6d990c9f` |

The raw 1341×1173 motion reference was viewed at native resolution. Four equal 670×586 source cells are saved without scaling; the final rightmost column and bottom row are outside the four equal boxes. Boxes below are `(x, y, width, height)` and hashes are of the saved PNG crops:

| Crop | Raw source box | SHA-256 |
| --- | --- | --- |
| `reference-crops/idle-v1-cell-1.png` | `(0, 0, 670, 586)` | `71790c8f45b1fed7da358038d373329aba5a9d6ac86b50921800ea96cfaeaebb` |
| `reference-crops/idle-v1-cell-2.png` | `(670, 0, 670, 586)` | `a542c2e90cc2b0e0b345dd9cbeb65a9c957062d2ba3015e009ede358ac8658d0` |
| `reference-crops/idle-v1-cell-3.png` | `(0, 586, 670, 586)` | `a86e6f93a7262aef6696fac64e6dcf234f8288326f86ba67a2b69d2485d9f114` |
| `reference-crops/idle-v1-cell-4.png` | `(670, 586, 670, 586)` | `66eaa0ca2ae3d9c4de4e4609fe325cd798089048ec4113c063bf2d6c262fbbe5` |

Used only the idea of a small chest expansion over planted feet with a lagging tail. Rejected the raw cells' changed muzzle/eye, squared near paw and bright square fingers, ambiguous far-leg shape, exaggerated shape shifts and softened/extra colors. No reference pixels were copied or quantized; original and Base govern identity and anatomy.

The requested original palette is `#1e171e #61453b #3e2c29 #876552 #4e3545 #81515d #b39778 #b07e83 #f0e3bd #6a372c #d8b554`; the palette SHA-256 recorded in `request.json` is `db52454b4d694b6046c1e189685a25b305cad2289ae6882cdefea4b69b78a29e`.

## What was inspected

Coordinates are `(left, top, right, bottom)`, right/bottom exclusive in a 96×84 source cell. The comparison sheet uses original near arm `(63,30,92,49)`, original far arm `(22,30,56,47)`, and for Base and each exported pose near arm `(61,32,83,59)` and far arm `(37,30,55,54)`. All columns use both legs `(36,54,79,84)`, face/chest `(51,18,72,49)`, and tail/root `(18,49,46,69)`. Closeups are nearest-neighbor 8×; full poses are 4× on dark and 1× on light, with 1× silhouettes. Export cells are `(0,0,96,84)`, `(96,0,192,84)` and `(192,0,288,84)`.

- **f1:** The full export is pixel-identical to corrected Base. The low-guard near forearm runs into the corrected palm and three separate cream claw highlights; no earlier C-shaped near palm was reintroduced. The far elbow bends around a visible gap to the torso, while the far hand merges into the waist and its individual digits cannot be checked. The original extended-arm crops are identity/anatomy reference, not the target pose.
- **f3:** Locally raised the back shoulder, chest tuft and near-shoulder contours approximately one pixel; feet, hands and head remain in place. A first shoulder pass left a broken-looking under-jaw gap, so three outline pixels were added to connect the shoulder/neck. This makes that shadow slightly heavier than Base and is a review point. The muzzle, gold eye and face region remain unchanged; two pixels at the back-of-neck/shoulder boundary change with the lift.
- **f5:** Softened the upper chest and extended its lower edge with six local color edits. An earlier pass made a doubled pink collar, so it was replaced with those edits. The tail tip follows down by one pixel while its root stays anchored. The settle is deliberately very subtle at 1×.
- **Legs:** Both legs were viewed together, including a far leg that is not hidden. The far and near thigh, knee, hock and forefoot contours remain the Base contours in every key pose; the far hip is partly overlapped by the body. Both feet remain planted with the lowest opaque row at 82.

Each actual exported pose was visually viewed as a full image and at close range, including both arm paths, both legs, face and tail. Programmatic checks confirm the source palette, binary alpha, 96×84 cells, 140 ms frame metadata, unchanged face region `(51,0,96,32)`, Base-identical legs `(36,58,80,84)` and floor row. These checks do not prove anatomy or playback quality. At the end of phase 1, inbetweens and full-motion playback had not yet been made or reviewed.

## Rebuild from this folder

The available Pillow/NumPy interpreter here is `/Users/iyeonghyeon/.pyenv/versions/3.13.5/bin/python3`. These commands rebuild the phase-1 files; record new hashes if edited:

```sh
/Users/iyeonghyeon/.pyenv/versions/3.13.5/bin/python3 draw-keyposes.py
/opt/homebrew/bin/aseprite -b --script-param in="$PWD/work/aseprite-job.json" --script assemble-keyposes.lua
/opt/homebrew/bin/aseprite -b keyposes.aseprite --sheet-type horizontal --format json-array --sheet keyposes.png --data keyposes.json
/Users/iyeonghyeon/.pyenv/versions/3.13.5/bin/python3 make-review.py
```


## Phase 2 — all-frame static review

The six final frames in `sheet.png` were viewed beside original and corrected Base on light and dark backgrounds in `all-frames-review.png`, and in the five part sheets. The part crops are nearest-neighbor 8×; full figures are 4× with 1× images and silhouettes. The `sheet.png` boxes are f1 `(0,0,96,84)`, f2 `(96,0,192,84)`, f3 `(192,0,288,84)`, f4 `(288,0,384,84)`, f5 `(384,0,480,84)`, f6 `(480,0,576,84)`; coordinates are right/bottom exclusive.

For the original the near-arm crop is `(63,30,92,49)` and far-arm crop `(22,30,56,47)`; for Base and every final frame these are `(61,32,83,59)` and `(37,30,55,54)` respectively. Original, Base and all frames use `(36,54,79,84)` for both legs, `(48,14,73,47)` for face/chest and `(18,49,46,69)` for tail. The original arm crops have the source's extended pose, so Base is the direct low-guard comparison. The raw reference boxes, motion choices, rejected errors, source hashes and 11-color palette are recorded above.

| Frame | Observed comparison to Base and approved keys |
| --- | --- |
| f1 | Pixel-identical to Base and the approved neutral: corrected near palm and visible claws; far hand overlaps the waist; both feet planted. |
| f2 | Inhale uses the approved raised shoulder and jaw connection, with a redrawn intermediate cream chest. Head, visible hand contours, thighs, hocks and forefeet retain their Base positions and volume. |
| f3 | Pixel-identical to the approved peak; the eye and muzzle, near hand, visible far hand, and both legs retain their Base shapes. |
| f4 | Raised shoulder and most of peak chest remain held. Two connected pairs at `(59,37)`, `(60,37)`, `(60,41)`, `(61,41)` start to settle, and the tail tip lags. Hand and leg contours remain in place. |
| f5 | Pixel-identical to the approved settle. The chest fur cluster softens and the tip is one pixel lower; near hand, far-arm overlap and both legs remain at Base. |
| f6 | The same chest-edge pairs return toward neutral while four connected underside tail-shading pixels return. Face, visible hands and legs remain at Base; the tail tip outline returns on f6→f1. |

The near shoulder, elbow, forearm, wrist, palm and three claw highlights were inspected in all six crops; the highlights at `(79,53)`, `(79,55)` and `(77,56)` remain attached. The far elbow and wrist path remain joined to the visible Base hand overlap. Its palm and fingers are partly hidden by the waist in every idle frame, so their full shape and claw count cannot be verified in this motion. The original's extended far hand is included, but is a different pose. Both thighs, knees, calves/hocks and forefeet are visible across all six, including the far leg, and match Base without thinning. The head, gold eye and muzzle remain unchanged. The feet stay planted at floor row 82.

The manager flagged the f3 under-jaw connection for possible flicker. The three added outline pixels `(65,32)`, `(66,32)`, `(64,33)` are carried through f2–f4 rather than shown in f3 alone. An early intermediate pass gave isolated single-frame chest-color changes; the final f4/f6 chest-edge adjustments keep the two changed pairs visible through f4–f5 before they return, and the cream cluster remains connected in the viewed crops. A comparison of the chest/jaw box `(52,31,70,44)` found no pixel whose color differs for only one frame between equal neighboring colors. This check does not establish whether the motion looks flicker-free in playback.

One transparent pixel `(65,40)` at the chest/near-arm seam is present in corrected Base, all approved poses and every final frame. It is stable, but can read as a small hole on a light background; it was retained to preserve the approved key poses. The f5→f6 change is only eight pixels, four in the chest and four in the tail shading. The one-pixel tail-tip return at f6→f1 and the restrained breath need playback review. No app, browser or loop playback has been reviewed here.

The authored six-cell sheet was imported at actual resolution with `mappedPixels=0` and `thresholdedPixels=0`. The imported draft and its exact imported sheet are preserved in `work/phase2/imported-draft.aseprite` and `work/phase2/authored-sheet.png`; the f4/f6 chest-return edits were made after that import in `work/phase2/final-authored-sheet.png`. The final editable `draft.aseprite` has seven visible-part layers with six cels each, not reconstructed hidden anatomy. Its Aseprite metadata has six durations of 140 ms. The direct Aseprite export and `sheet.png` have identical RGBA pixel bytes; PNG file hashes differ because the review path re-encodes the export.

Final SHA-256 hashes:

| File | SHA-256 |
| --- | --- |
| `draft.aseprite` | `62f51bec87436e2ed41fe2d86b6307ec7ea45c00af027ba4260c127f56f670dd` |
| `sheet.png` | `650bdc70c90d8810f108b7965b4e3326c90091bf71693cbeff2939d3dcfbd024` |
| `work/phase2/layered-export.png` | `c89a84edb2f1f63d2a748beea5c98899ce3ae72ef4dc4fb07f24389b038eb660` |
| `work/phase2/layered-export.json` | `2a564b6804763704457dc517c2690a123038af42efa23c3dac3ac5e810a8dcbb` |
| `work/phase2/authored-sheet.png` (imported) | `e6a6499c2b87367a690802fa9741eff64debdabacf6206eb3ff25524eed97ed1` |
| `work/phase2/final-authored-sheet.png` | `650bdc70c90d8810f108b7965b4e3326c90091bf71693cbeff2939d3dcfbd024` |
| `work/phase2/imported-draft.aseprite` | `61abbcc1435a50cf6478adf24095eb8a44502ca49cc6e17b0265b88ad19ed2db` |
| `all-frames-4x.png` | `da399b61188223db20ddcf5654908c941a644ab4c1814f19288094008a4f1663` |
| `all-frames-review.png` | `33d08a868cdc3c6fdcefc411d97cf14780ccf8d2bfd5d567f02035ca079587b8` |
| `near-arm-hand-review.png` | `995643d33fd194fc36b00c55f3f986c4657a5e611a1a8eb87cd8a1fcfbde6048` |
| `far-arm-hand-review.png` | `9af272184d9bbe471e68362c316369e5e86c8c316c6b444abbdfe09a36729619` |
| `both-legs-review.png` | `49af3419fc9e983ea9cc561e16c5608e52d1df845c69f58e93762b7a302e82fd` |
| `face-chest-review.png` | `836688f9cca8aa699d3929f979bb749ca445b413bbad7e7c9b483e1527a1087d` |
| `tail-review.png` | `70179ff33c6b906ab95cfba4a974ec3030e4c0d2ae782b49706168edb3c44af2` |

`draw-inbetweens.py`, `build-draft.py`, `assemble-draft.lua`, `make-all-frame-review.py` and `check-export.py` retain the drawing, layered assembly and review steps. `work/phase2/checks.json` records the static checks. `clip.py review` created `result.json` and set status to review; root/user playback remains the next step.
