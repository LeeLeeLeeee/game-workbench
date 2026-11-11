# Walk key poses — phase 1 visual review

Status: four key poses only, for manager review. The actual Aseprite export was viewed at 1x, 4x and in the labelled 6x/8x closeups in `source-vs-keyposes.png`. The per-leg and per-hand sheets were also inspected. These four stills are not a playback or a completed 8-frame animation.

## Poses and observations

| Aseprite frame | Planned final frame | Observed pose / checked issues |
| --- | --- | --- |
| 1 | f1 | Near foot forward on row 82, far foot back on row 82. Source-like far thigh, calf/hock and paw remain visible. Near forearm/wrist and three claw-tip highlights use the corrected Base hand; its shoulder-to-wrist contour was adjusted for the small swing. Far hand is hidden by tail/waist in the composite. |
| 2 | f3 | Near foot supports on row 82; far foot is raised and advances across it. The passing far calf/hock and paw were redrawn and joined after the first draft made that joint too narrow; the two forefeet remain distinct. The far thigh is partly behind the near knee and cannot be judged in full from the composite: its separate layer was viewed. Far hand is hidden. |
| 3 | f5 | Far foot forward on row 82, near foot back on row 82, reversing the f1 leg roles. The rear near leg has a redrawn hip-knee-hock contour, and the contact paws use separate Base-derived toe highlights instead of flat blocks. The far leg is fully visible, though its dark forward calf/hock reads slimmer than the lit near leg and merits manager judgment at 1x. The exposed far hand now has a palm and three attached cream claw tips. |
| 4 | f7 | Far foot supports on row 82; near foot passes lifted and remains separate. Far thigh is partly occluded by the raised near thigh: the separate far-leg layer was viewed. Near thigh is rounder/smoother than Base due to foreshortening; the hock and individual forefoot remain visible. Far palm and three attached claw tips are visible against the dark tail/waist, but their small 1x contrast merits manager judgment. |

The near hand was checked in all four composites: the wrist continues from the forearm, with three tips visible and no restored C-shaped palm. The exposed far hand was checked in f5/f7; the hidden f1/f3 hand is not claimed as visible. `review-far-hands-16x.png`, `review-near-hands-18x.png`, `review-legs-8x.png`, and `review-far-leg-layers-8x.png` preserve those views. The isolated far-leg layer includes intentionally occluded pixels and is not a substitute for judging the composite. No numerical width or area was used as proof of anatomy.

The head/muzzle/gold eye, cream chest and fur clusters follow corrected Base. Original and Base match in the tight face crop `[48,19,75,33)`; their wider head crops differ because the low-guard Base changes adjoining body/arm pixels. Each exported frame matches Base in the wider face crop `[43,16,77,36)`, translated up one pixel for f3/f7. The body is one pixel higher at the passing poses. Arm swing is deliberately small, and its readability, foot contact through the missing inbetweens, and f8-to-f1 foot height/seam remain untested until full playback.

## Motion reference

`../references/walk-v1.png` is 1341x1173. It was examined at raw resolution. Its last column and row are transparent; four equal 670x586 cells use xywh boxes below. The SHA-256 is of each saved, unscaled PNG crop.

| Cell | Source box `[x,y,w,h]` | Crop | SHA-256 |
| --- | --- | --- | --- |
| 1, upper left | `[0,0,670,586]` | `reference-crops/walk-cell-1.png` | `81473f673d78536a41344815926db443f2de55a9d5dbc1f974997d5ccb405b20` |
| 2, upper right | `[670,0,670,586]` | `reference-crops/walk-cell-2.png` | `ec099136514b1dd02b980e149c787d643cb568c5c09b9e9be6374d9ea2d3f016` |
| 3, lower left | `[0,586,670,586]` | `reference-crops/walk-cell-3.png` | `cecbe1f7d7b22a4884e92787aa78b1d1a37c25a3e496dcd36757f9d8a12e94fd` |
| 4, lower right | `[670,586,670,586]` | `reference-crops/walk-cell-4.png` | `569f553722ed0dcb3258854f80b1c55d95f35a06c4ebb62b7b254946b22228d2` |

Used only the motion idea of separated forward/back contact and a lifted passing knee, hock and foot. Rejected the raw sheet's nearly repeated contact order in cells 1/3 and passing leg roles in 2/4; `plan.md` controls leg order. Also rejected its enlarged/simplified face and chest, closed or mitten-like hands, and inconsistent digit/foot details. No generated-reference pixels were scaled, quantized or copied into the output.

## Exact source crops

Boxes are `[left,top,right,bottom)` on the 96x84 source. These PNG crops and their SHA-256 values are also recorded in `source-crops.json`. Pose closeups use the Base boxes on the exported frames; Original's extended arms use their own boxes so the hands are not clipped.

| Source / part | Box | Saved crop | SHA-256 |
| --- | --- | --- | --- |
| Original face | `[43,16,77,36]` | `source-crops/original-face.png` | `3d0234d4ccb0d18c829fa39f47d01f87302a26a72f6f64115e91bfd87be83e5a` |
| Original far arm / hand | `[22,30,52,48]` | `source-crops/original-far-arm-hand.png` | `39dc2b34c723d943e708f9a493053c537968cb80cda10bf281e0468722d01602` |
| Original near arm / hand | `[62,29,92,47]` | `source-crops/original-near-arm-hand.png` | `f70304e518bf66b09008fc76c8e585755753db89ac08905711b81d39b4242fe3` |
| Original legs / joints | `[33,54,83,84]` | `source-crops/original-legs-joints.png` | `fda9d22ebc6f1578f1d26b1f23ae03a1532d01e0ff249e4359f976662457d4d3` |
| Base face | `[43,16,77,36]` | `source-crops/base-face.png` | `ef6790550a9e11eeaf1a194f65e2dd75eb3b1ef00f90d9f1ce1f5ae911c09622` |
| Base far arm / hand | `[34,31,52,58]` | `source-crops/base-far-arm-hand.png` | `0b8cbc4117e16a28c9d44c98a963589ab362e53db3802a832be0d64c56828dbd` |
| Base near arm / hand | `[62,31,84,58]` | `source-crops/base-near-arm-hand.png` | `6e242eaa551305e330fe0d955e3f5ac7ca312712bb1b92b6cecfbbae4185a677` |
| Base legs / joints | `[33,54,83,84]` | `source-crops/base-legs-joints.png` | `82a6a33330c4cbe13670a494a41af66e3e8efc008fdb23043e2c1a2bed7375d4` |

## Palette, hashes and export checks

The original palette in `request.json` is `#1e171e #61453b #3e2c29 #876552 #4e3545 #81515d #b39778 #b07e83 #f0e3bd #6a372c #d8b554`; the request's palette SHA-256 is `db52454b4d694b6046c1e189685a25b305cad2289ae6882cdefea4b69b78a29e`. The Aseprite document additionally has a transparent palette entry. Each export cell uses all 11 colors, binary alpha, one gold eye, and a grounded pixel at y=82. `verify-keyposes.py` checked the Aseprite export against the seven separately composited layer PNGs, original/Base face pixels, frame order, 4x nearest scaling, alpha connectivity and floor row; `keypose-check.json` records the results. These checks do not establish visual quality or playback.

| File | SHA-256 |
| --- | --- |
| `../shared/original.png` | `2c662ca1492052a58f0e5fb4e3393ba5b37fcc8ec3e04a9bb97ca87d7b43fb10` |
| `../shared/base.png` | `c859c1e7f3ebe1fefd2640c09dfe014d9784e99c365be8e3ac7104b2c1cbb65f` |
| `../shared/base.aseprite` | `a66fb6144abebb10dabc40aaca9a06561bb60c32021514f27d8d6bd30170a887` |
| `../references/walk-v1.png` | `4986d391510a02e08174ad6e32858c68d56e5851eba95d1b3ea77820c99b3d38` |
| `../references/walk-v1.prompt.txt` | `2da213087c9cd9b2002504b6cd685b1f94e078297312899e0c507b9dcd164fbf` |
| `../references/walk-v1.json` | `b6968c00743495d8730f282a89222d4c781c23c034f7eaaea8015992b3ada325` |
| `keyposes.aseprite` | `39cc7c07a17310d9d3b84439ed89fbc610cadcc3d0a4e58187a487c6f602d85b` |
| `keyposes.png` | `fdc18e784fa8959b2242023dd32bbed98dddcd40795a1407fe8d65902df377a1` |
| `keyposes-4x.png` | `0cb46e705a71d57a3ee177aff6959d55573e47c5630a1a7367fdf338a4a738e7` |
| `source-vs-keyposes.png` | `f30c4dbd88a1cc4118f2af8ac8c6a568a2ce35556bba549feb55032d9d5800b1` |
| `draw-keyposes.py` | `9636777db8ddf8686cefbaa9c6d4a613136c4d0edb05a7a01c9a82b08bcddccb` |
| `assemble-keyposes.lua` | `9af5097c77f28c702b79e21a6913679de79ad665f0f313f65cd63b59c044f0ad` |

Aseprite 1.3.18.6-dev exported `keyposes.png` and `keyposes-4x.png`. The document has four tagged, 100 ms frames and seven editable layers with independent cels. `far-arm` is intentionally empty in f1/f3 because the hand is hidden. At that phase the work stopped for manager review before the inbetweens.

## Phase 2: all eight walk drawings

The manager's gate approved f1/f3/f5/f7 and asked for a broad f7-like supporting far calf, attention to landing spacing, and source comparisons for the inbetweens. The Aseprite proof export was viewed as full poses and as 8× part crops on light and dark backgrounds. `parts-legs-{light,dark}.png` uses `[33,54,83,84)` for Original, Base and all eight exported poses; `parts-hands-{light,dark}.png` uses Original far `[22,30,52,48)` and near `[62,29,92,47)`, and Base/pose far `[29,29,59,59)` and near `[57,29,87,59)`. `inbetween-leg-layers.png` shows each new far leg, near leg and resulting composite at 8×; an isolated layer includes intentionally covered pixels.

| Frame | Source comparison and observed changes |
| --- | --- |
| f1 | Reviewed near-forward/far-back contact is unchanged. The near wrist and three claw tips remain connected as in corrected Base; the far hand is hidden. Both feet are on row 82. |
| f2 | Near support rolls back while the far foot lifts to y=78. Its hip, bent knee, hock and forefoot were redrawn with a shaded thigh and calf; the near thigh covers part of the far leg, so its separate layer was inspected. The lifted tips approach the supporting shin, but the two paws remain distinguishable. The near forearm joins its palm; far hand remains hidden. |
| f3 | Reviewed near support and lifted far passing pose unchanged. The far thigh and hock are partly covered by the near leg; its isolated keypose layer and unoccluded f4/f5 were inspected. Near hand remains attached; far hand is hidden. |
| f4 | Far leg advances with forefoot at y=80; near heel raises while toe remains on the floor. The near hock-to-paw join was recontoured after the first drawing. The far wrist/palm was brought closer to the elbow, with three attached tips, to ease its emergence from f3. |
| f5 | Reviewed opposite contact unchanged: far foot forward, near foot back. Far leg and hand are exposed for comparison; the hand retains a palm and three tips against the dark waist/tail. |
| f6 | Far foot supports on row 82 while near paw lifts to y=76. The first draft's thin-looking support transition was repainted as a fuller shaded far calf and hock, approaching f7. Near thigh, hock and paw were recontoured; the lifted paw approaches the supporting shin and the isolated layers show the overlap. Both hands are exposed and attached. |
| f7 | Reviewed far support and lifted near passing pose unchanged. Far thigh is partly covered, and its broad dark calf can blend into the outline on the dark background; its isolated keypose layer and f6/f8 were inspected. Both hands are exposed. |
| f8 | Far heel lifts with its toe still on the floor; the advancing near paw reaches y=80. Near contact follows at y=82 in f1, a two-pixel vertical landing step. The far wrist/palm was brought closer to the elbow and retouched before the hand is hidden again in f1. |

The f2/f6 crossing drawings were revised to separate the raised paws from the supporting feet. A more advanced-paw alternative produced a distorted supporting hock and was rejected. Consequently the lifted far paw advances 21 pixels from f2 to f3 and the near paw 19 pixels from f6 to f7; their pace and possible sliding require playback. The visible f2/f6 toes come close to the supporting shin, and some dark outlines lose contrast on a dark background. These are observations and remaining review concerns, not claims of perfected motion. No uniform dilation or limb-width/area threshold was used to judge anatomy.

The Base face crop `[43,16,77,36)` matches every exported frame after accounting for its vertical bob: f2/f6 are one pixel lower, f3/f7 one pixel higher, and the others unshifted. All eight full composites are connected at 8-neighbor alpha, but that check alone does not establish claw readability or anatomy. The initial actual-resolution sheet was imported before hand-transition edits; `authored-inbetweens.png` remains that exact recorded import source, while `authored-final.png` contains the subsequently edited drawings. No generated-reference pixels were used. No full playback or browser playback has been reviewed.

## Phase 2 export and hashes

`clip.py review` exported the final `draft.aseprite` through Aseprite 1.3.18.6-dev and wrote `sheet.png`, `result.json` and review status. It checked eight 96×84 cells, durations of 100 ms each, binary alpha, the requested palette and distinct frames. A separate direct Aseprite proof and the final sheet have identical RGBA pixels, as does `authored-final.png`; the direct proof PNG and review sheet have different file bytes. f1/f3/f5/f7 match `keyposes.png` pixel for pixel. The final document has seven named layers and separate frame cels; the far-arm layer is empty when the hand is hidden. `walk-playback.gif` was rendered locally from `sheet.png` and was not played for this review.

| File | SHA-256 |
| --- | --- |
| `draft.aseprite` | `f717b6f14460c6a3269b392a9f4466eeda220fd22ea24d3623b600eb1f56204e` |
| `sheet.png` | `0fe7686652e9e9f9b3efc2b4e54cb4ad36b8d088a8c6cc665060d57825595657` |
| `aseprite-proof.png` | `ab821c70b59a039474eda99820a309a1df8afac9c43a04fd5d1de04c194fc3a4` |
| `authored-inbetweens.png` (recorded import) | `665d5735b4af99582b839cc93d4a43fa2e023ac0b27ddd128a1f416e409d77a0` |
| `authored-final.png` | `0fe7686652e9e9f9b3efc2b4e54cb4ad36b8d088a8c6cc665060d57825595657` |
| `draw-inbetweens.py` | `265b64bf472080b3789da78abd95fbff1d795454a1318b248df2ed9ed95d7565` |
| `assemble-walk.lua` | `2a348c4916f65a7c24d68a7ca80b6536c68d3ce763c25534a47031042bbcbd8f` |
| `all-frames-4x.png` | `99348d22b0e2e9ade2b6b75402f964ed9151271f2360ea8fffdcfca73a0a2f2c` |
| `parts-hands-light.png` | `15f706dc096cf101fdf637f712c29f8d75d9e44afbb9c6eea950ce4788b4f4cf` |
| `parts-hands-dark.png` | `b2c210aa91ef9578742b38bf9710c8ec0f9caeac21829137ac93868f1e52321a` |
| `parts-legs-light.png` | `d5f2751f57a81cc116ae6c317049ece0d9629dbf80b5ff116ccf29755d391427` |
| `parts-legs-dark.png` | `af0d7f49c521d96d45e17651450f85bc968b3f2363a5e62d8bf5c2a12468d7c3` |
| `inbetween-leg-layers.png` | `9f87c4a7cd58fb9a432df39a0993a4a4de5a2dffebff3575226b3137d5f3155f` |
| `walk-playback.gif` | `f968da80917685294d3902d20091f71d7699add2bbdaefe42a46b5906f43749f` |
