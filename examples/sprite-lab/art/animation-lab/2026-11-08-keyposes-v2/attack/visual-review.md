# Attack key poses: phase 1 visual review

This section records the historical phase 1 checkpoint. The eight-frame work and current limits are recorded in the phase 2 section below.

Four poses only: Aseprite frames 1–4 represent intended final frames f1, f3, f4 and f6. They were inspected from the actual Aseprite export; inbetweens, playback, final timing and registration have **not** been reviewed or completed. The four frame durations (120, 180, 60, 140 ms) are provisional and do not establish the timing of the eventual eight-frame motion.

## Inputs and reference crops

All paths are relative to this folder. SHA-256 hashes are of the original files or the lossless crop files, not resized previews.

| Input | SHA-256 |
| --- | --- |
| `../shared/original.png` | `2c662ca1492052a58f0e5fb4e3393ba5b37fcc8ec3e04a9bb97ca87d7b43fb10` |
| `../shared/base.png` | `c859c1e7f3ebe1fefd2640c09dfe014d9784e99c365be8e3ac7104b2c1cbb65f` |
| `../shared/base.aseprite` | `a66fb6144abebb10dabc40aaca9a06561bb60c32021514f27d8d6bd30170a887` |
| `../references/attack-v1.png` (1341 × 1173) | `85c278d9e66db937c19a27d792109ccfb0ee5df4ea84464c7ff501ad2c992cb5` |
| `../references/attack-v1.prompt.txt` | `7999be8ec6211b78628770b2788dd766dd3be2f71ec6fa5152dcf639a43149b4` |
| `../references/attack-v1.json` | `d9e1e00fb466ca953c8ca308665e80c36b192a282ef6796629a26ea5136cc45a` |

The raw sheet and each full-size crop were viewed. Each cell below is 670 × 586 pixels, specified as `(x, y, width, height)`; the transparent last column and row of the sheet are outside the equal cells.

| Cell | Source box | Lossless crop | Crop SHA-256 |
| --- | --- | --- | --- |
| 1 | `(0, 0, 670, 586)` | `reference-crops/attack-v1-cell1.png` | `cfbe7af72733adb09e59f2507af1e884998795e7425da7310132bc10216bf9b8` |
| 2 | `(670, 0, 670, 586)` | `reference-crops/attack-v1-cell2.png` | `0518b0a27d9e2437e8b7c28186fd4751dd9a92a38c66da25b943153852c62b43` |
| 3 | `(0, 586, 670, 586)` | `reference-crops/attack-v1-cell3.png` | `0a39917744ded75e5db5dda571e83f30e7ede4b402866bf71bd1e6c2e27f7c73` |
| 4 | `(670, 586, 670, 586)` | `reference-crops/attack-v1-cell4.png` | `39a6697b350e4812fef6ea69eda1843419782c16c94b21f06c92d428dc4f1738` |

Motion ideas used: the coiled arm/body in cell 1, the forward reach in cell 2, and lowering/recovery ideas from cells 3–4. The reference has a different face/muzzle and teeth, changing body proportions, questionable fingers, soft shading and inconsistent foot placement; none is treated as character geometry or final pixels. No generated pixels were scaled, sampled or quantized. Base governs the face and anatomy. The Base near foot remains on the screen-right, the far foot on the screen-left, as required by the plan.

The 11 request colors are `#1e171e`, `#61453b`, `#3e2c29`, `#876552`, `#4e3545`, `#81515d`, `#b39778`, `#b07e83`, `#f0e3bd`, `#6a372c`, `#d8b554`; request palette SHA-256 is `db52454b4d694b6046c1e189685a25b305cad2289ae6882cdefea4b69b78a29e`.

## Viewed comparisons and crop coordinates

`source-vs-keyposes.png` shows the original, corrected Base and the four exported poses with labeled 3× full views, actual 1× silhouettes, and enlarged comparisons. `review/actual-export-1x-light-dark.png` shows actual-color 1× poses on light and dark backgrounds; the dark outline has lower contrast on the dark background. `review/actual-export-cell-{0,1,2,3}-6x.png` and `review/actual-export-cell-{0,1,2,3}-hands-12x.png` show the actual Aseprite cells and hands. All four were visually inspected, including the impact pose at 1× and 12×.

The 96 × 84 source/pose crop boxes below use `(left, top, right, bottom)`, with right and bottom excluded. Original and Base use their own 96 × 84 image, each key pose uses its actual 96 × 84 export cell.

| Comparison | Crop | Enlargement |
| --- | --- | --- |
| Head, muzzle, eye | `(46, 17, 73, 37)` | 8× |
| Both shoulder–elbow–wrist paths | `(21, 30, 95, 59)` | 6× |
| Near hand: original | `(75, 30, 91, 47)` | 12× |
| Near hand: Base and f1 | `(69, 44, 83, 59)` | 12× |
| Near hand: f3 / f4 / f6 | `(47, 42, 57, 54)` / `(79, 32, 95, 48)` / `(74, 46, 88, 60)` | 12× |
| Far hand: original | `(22, 32, 36, 46)` | 12× |
| Far hand: Base and f1/f3/f4/f6 | `(36, 42, 50, 55)` | 12× |
| Far leg, hip through forefoot | `(34, 55, 57, 84)` | 8× |
| Near leg, hip through forefoot | `(54, 55, 77, 84)` | 8× |

## Observations and remaining review points

- **f1 guard:** matches the corrected Base pixel-for-pixel, including its corrected near palm and three small claw highlights. The far hand sits against the waist and is partly hidden; its individual digits cannot be judged here. Both bent legs and their planted forefeet are visible.
- **f3 coiled anticipation — revised, root review needed:** the near upper arm folds at the elbow and the forearm crosses back toward the waist; the near palm and three tips are present, but the hand partly merges with the dark torso at 1×. The far hand is also partly occluded by the waist/tail and was not judged as an exposed hand in this pose. An earlier draft covered too much of the cream chest; the revised arm leaves the upper chest visible. The torso is lowered more than the face, and the two knees are recontoured while the feet stay planted. The visual crouch is modest and the crowded hand silhouette needs manager judgment. `work/previous-review/03_coil-draft-8x.png` preserves the earlier comparison.
- **f4 impact — revised and re-viewed:** the near shoulder, elbow and wrist lead into a redrawn forward-facing palm with three attached, individually highlighted tips. An earlier hand had long, fork-like digits; they were shortened and the revised export was checked at 1× and 12×. The palm/digits are angular and their separation is less distinct against a dark background, so their appeal at game scale remains a review point. The far elbow and its redrawn palm are visible at the waist, including three cream tips; the tip in the f3 far-hand crop at `(49, 51)` belongs to the nearer hand and is not evidence about the far hand. Fingertips end at x=93, leaving columns 94–95 transparent. `work/previous-review/impact-wide-hand-12x.png` preserves the longer earlier hand.
- **f6 recovery:** the near forearm turns down toward a redrawn palm with three highlighted tips. The far hand returns behind the waist and its digits are obscured; the exposed f4 far hand is the separate check. The feet remain planted; timing and the path into the later guard have not been tested.
- **Legs and joints:** compared hip–knee–hock–forefoot paths in each exported pose with the corresponding Base crops. The dark far thigh and calf are visible in f1 and f4 as well as below the partial overlap in f3. Both leg materials and forefeet retain their chunky Base contours; knee rows and thigh shading were adjusted for the poses. An early dark diagonal mark made the far leg read too narrow, so it was removed and the shading constrained inside the existing outline. There is no uniform dilation or width/area threshold used as an anatomical judgment. The planted lower legs make support readable in these stills but do not establish weight transfer through a moving sequence.
- **Face and fur:** the Base eye, muzzle and facial pixels remain recognizable in every displayed pose; the Base face crop `(48, 19, 71, 33)` is unchanged except for shifts of `(0, 0)`, `(-1, +1)`, `(+1, 0)` and `(0, +1)` in f1/f3/f4/f6 respectively. The raised cream chest and fur tufts remain; the f3 lower chest is partly covered by the coiled arm. The original and corrected Base were not edited.

## Artifacts and mechanical checks

| File | SHA-256 |
| --- | --- |
| `keyposes.aseprite` | `7f100dd822a9a78ec41f82d69adf4fe8e073a7916fa232ed0447ef15f9e2a81c` |
| `keyposes.png` | `0a9084c9f9ef1f882e0ce276e13f7f838193780eef47cb7a5e7dd7f00ae489c8` |
| `keyposes-4x.png` | `074768eab859b2b333a156278cf0804ce5b0c30b822dfb583a4eec8de4e668bf` |
| `source-vs-keyposes.png` | `298819cf8df99724b41a0d4209d4048d042454576fce78d5382e928d875600ae` |

`keyposes.aseprite` contains four frames and six editable named layers with cels in each frame. `keyposes.png` is the Aseprite horizontal export with four untrimmed 96 × 84 cells; `keyposes-4x.png` is the Aseprite 4× export. `verify_keyposes.py` checks the actual export against its layers, 11-color palette, binary alpha, facial crop, selected tips, connected silhouette, canvas bounds, floor row 82 and nearest-neighbor 4× output. These checks do not substitute for the visual judgments above. Drawing/continuation sources are `build_keyposes.py`, `assemble_keyposes.lua` and `build_review.py`.

At that phase 1 checkpoint the status was `working`, pending manager review of the four still poses. The manager subsequently authorized the inbetweens in `manager-keypose-gate.md`.

## Phase 2: eight-frame source comparisons

The manager-approved `keyposes.png` still has SHA-256 `0a9084c9f9ef1f882e0ce276e13f7f838193780eef47cb7a5e7dd7f00ae489c8`. Its f1, f3, f4 and f6 cells are pixel-identical to the corresponding cells in the eight-frame Aseprite export. f8 and f1 both equal the corrected Base pixel-for-pixel. The original/Base/reference hashes, reference crops, palette and rejected reference errors are recorded above and remain unchanged.

All eight cells of the actual Aseprite export `pre-review-sheet.png` were viewed at 4× and at actual size on light and dark backgrounds. The following labeled, nearest-neighbor contact sheets include Original, Base and every frame, with separate light and dark rows. Coordinates are `(left, top, right, bottom)` on each 96 × 84 canvas, with right/bottom excluded:

| Sheet | Crops and scale |
| --- | --- |
| `poses-1x-light-dark.png` | Full cells, 1×; `poses-light-4x.png` shows the eight full cells at 4×. |
| `near-hands-light-dark.png` | Original `(70,29,94,48)`; Base/f1/f8 `(66,43,84,60)`; f2 `(53,44,65,57)`; f3 `(47,42,57,54)`; f4 `(78,32,95,48)`; f5 `(80,44,95,57)`; f6 `(74,46,88,60)`; f7 `(72,46,86,60)`, all 12×. |
| `far-hands-light-dark.png` | Original `(22,32,37,47)`; Base and all frames `(35,40,52,57)`, 12×. |
| `arms-light-dark.png` | Original, Base and all frames `(20,29,96,61)`, 6×, including shoulder–elbow–wrist paths. |
| `legs-light-dark.png` | Original, Base and all frames: far `(33,54,57,84)` and near `(54,54,78,84)`, 8×, including hip, knee, hock and forefoot. |
| `faces-light-dark.png` | Original, Base and all frames `(45,17,74,38)`, 6×. |

Frame-by-frame observations against the source crops:

- **f1, guard:** corrected Base throughout. The near wrist/palm and three claw highlights are exposed; the far palm and digits are partly covered at the waist. Both hip–knee–hock paths and both planted forefeet remain visible.
- **f2, lowering and pullback:** the newly drawn near shoulder, elbow, forearm and downward-facing palm fold across the lower chest/waist, with three short tips. The dark torso crowds this hand at 1×, so its individual digits are not presented as fully exposed. The far arm tracks down with the body and its hand remains largely occluded. Both knee contours were adjusted against the Base thigh and lower-leg shapes; the hocks and forefeet remain planted.
- **f3, maximum coil:** the approved pose is unchanged. The near hand crosses the torso and is partly hidden; the far digits are also occluded. The bright tip at `(49,51)` in the far-hand crop belongs to the nearer hand. Both thighs and calves were compared, including the visible far leg below the overlap; the crouch remains modest.
- **f4, swipe:** the approved shoulder, elbow, wrist and compact, three-tip reaching hand are unchanged. The far hand is visible at the waist with its three tips, providing the exposed comparison for f2/f3/f6/f7 where it is obscured. Both legs remain bulky, and the rightmost fingertip is x=93, two transparent columns from the edge.
- **f5, follow-through:** the near forearm, wrist and downturned palm were redrawn together, not made by rotating the f4 hand. Its three tips were shortened after an initial long-stem sketch. The middle and right stems also received existing brown midtones so their connection to the palm reads on dark backgrounds. The far hand is the exposed f4 hand; the Base-derived far thigh, calf, hock and toes and near leg were inspected against the same source crops.
- **f6, recovery:** the approved retracted near arm and down-facing palm with three tips are unchanged. The far hand returns behind the waist; its obscured digits cannot be judged here. Both thighs, calves, hocks and planted feet remain visible in the leg comparisons.
- **f7, center return:** the near shoulder–elbow–wrist path and palm were redrawn toward guard. The palm was made fuller, the three short tips kept distinct, and their stems given palette midtones after the first dark-background comparison made them hard to follow. The far hand remains partly behind the waist. The near thigh/knee transition was recontoured; both lower-leg and forefoot shapes were compared to Base.
- **f8, guard:** exactly f1 and corrected Base; the same near hand, partially hidden far hand and both leg paths apply. Both feet return to the same pixels, with no final frame-to-first-frame drop.

The Base face crop `(48,19,71,33)` is pixel-identical in every exported frame after offsets f1 `(0,0)`, f2 `(0,+1)`, f3 `(-1,+1)`, f4 `(+1,0)`, f5 `(+1,+1)`, f6 `(0,+1)`, f7 `(0,+1)`, f8 `(0,0)`. Eye, muzzle, chest and fur clusters remain source-derived; the lower chest is partly covered during f2/f3. The visible lower legs and feet stay mostly planted through this stationary attack. This preserves the approved foot shapes but gives the motion little visible lower-body weight transfer.

Dark outlines can blend with the dark comparison background, especially on the unchanged approved f4/f6 hands. On a light background their edges and tip connections are visible; on dark the thin f4/f6 outlines can make tips appear less connected. The revised f5/f7 stems are more visible. The rapid f3→f4 impulse, the modest crouch, the f4→f5 transition and the planted-foot weight shift still require actual playback review; still contact sheets cannot establish their timing or impact. No browser/app playback was tested or approved.

## Phase 2 build and checks

`clip.py import` used the authored, 768 × 84 `authored-sheet.png` with eight columns, no resize, zero mapped palette pixels and zero thresholded pixels. The imported flat draft was preserved as `imported-flat.aseprite`; f5/f7 hand contour changes were then made in the editable drawing sources. `build_inbetweens.py`, `assemble_attack.lua`, `build_all_frame_review.py` and `verify_all_frames.py` are the continuation sources. The final `draft.aseprite` contains six named layers, each with eight cels: tail, far leg, far arm, body, near leg and near arm. It has eight 96 × 84 frames at **120, 110, 160, 60, 90, 140, 130, 150 ms** (960 ms total). `local-preview.gif` was rendered locally from the Aseprite-exported pixels on a light background; it is an optional one-shot preview, not an image-generation source or a claim of playback review.

The mechanical check confirms actual untrimmed 96 × 84 export cells, seven distinct drawings, the four approved key poses, identical Base endpoints, the 11-color palette, binary alpha, row 82 floor and margins, face translations, whole-pixel connectivity, and new f2/f5/f7 claw tips connected through their near-arm cels. These checks do not prove anatomy or motion quality. The 4× Aseprite export is an exact nearest-neighbor enlargement.

| Artifact | SHA-256 |
| --- | --- |
| `authored-sheet.png` (the actual import source) | `62dd2be8dd7c81755a722e2b4b01b689261ee7e175f0b0d66dcc9ab0278299f3` |
| `authored-sheet-final.png` (after f5/f7 edits) | `a8d52c5deae5a6a172468c7300675362a6e5cb445d09c583cc64d7bc43ec76ac` |
| `draft.aseprite` | `cf3fd213ba2010b1ce2680b6958d9110d52103bfab9e9c5ce325ff52cff8fa19` |
| `pre-review-sheet.png` (direct actual Aseprite export) | `659b658b698ed4ba3f582ccf22dcb480b538b0537fd4a08b6af80dee0e32b1e4` |
| `sheet.png` (`clip.py review` Aseprite export, re-saved as PNG) | `a8d52c5deae5a6a172468c7300675362a6e5cb445d09c583cc64d7bc43ec76ac` |
| `all-frames-4x.png` (direct actual Aseprite export) | `3e4234ba6324e53841e77363ab5fb3c2612dd3b6f356b762e6cb88f689c20a81` |
| `near-hands-light-dark.png` | `ad0ccc441fb63d4ef11d3b2c276843908440f4cd26871fbf7c42ada20eb47102` |
| `far-hands-light-dark.png` | `ec0762df9e01a326b055852c1850bdee663faf50a68d1a1e991cfd6e123ef092` |
| `arms-light-dark.png` | `a8512e636e0d295185ba0f5c0f29046c4d1065f0161af315e0bbe60af760f356` |
| `legs-light-dark.png` | `76273855432288e98dff22991a05c1707509c50c55db440f2a07a6b4c8d2d207` |

The review export `sheet.png` was compared pixel-for-pixel with the direct Aseprite export; PNG byte hashes differ because `clip.py` re-saves the image. `result.json` records the final sheet and draft hashes and durations, and `status.json` is `review`. No registration or playback approval has been made.
