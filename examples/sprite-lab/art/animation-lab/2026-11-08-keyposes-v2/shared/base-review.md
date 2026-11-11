# Working Base: manager inspection pending

## Scope and files

This is a single-frame prerequisite correction of `previous-base.aseprite`. It is a working Base for the keypose route, not an animation or an approved production asset. The original production pose is the authority for character identity and anatomy; the Base keeps its existing different stance.

- [base.aseprite](base.aseprite): editable 96 × 84 sprite, one frame, with the original two layers and a `near claw correction` layer.
- [base.png](base.png): export from `base.aseprite` using Aseprite batch.
- [base-4x.png](base-4x.png): Aseprite 4× nearest-neighbour export, 384 × 336.
- [before-after.png](before-after.png): production, previous Base, and corrected Base at 4× and 1×; matching near-hand crops at 8× on dark and light; far-arm and leg crops at 8×.
- [base-patch.lua](base-patch.lua) and [base-patch.json](base-patch.json): checked individual pixel edits and their before/after values.

The edits were applied with the local Aseprite Lua/batch interface, not by manual UI painting. Opaque repainting is on the correction layer; pixels removed to transparency were cleared from the source layers. Hiding the correction layer alone will therefore not restore the old pose. The unchanged `previous-base.aseprite` is the complete pre-edit working source.

## Visual comparison

I viewed the supplied images and the finished comparison sheet. The production pose has extended arms and individually lit claw tips; the previous Base lowers the arms, with the near forearm bending into a broad open C. The correction repaints the elbow-to-forearm contour and narrows it into a visible wrist, palm, and three closely grouped pale claw tips. The intended reading is a low guarded werewolf claw with a continuous wrist, while retaining the source's dark outline, brown and muted pink shading, and bright claw accents. It does not copy the original pose's arm direction.

The head, face, chest, tail, body placement, both legs and feet were left as in the previous Base. Against the production pose, the far leg retains its volume, bent joint and foot silhouette; the comparison sheet shows the matching lower-leg and foot pixels. The far arm and hand keep the previous Base stance and were not edited: their fingers overlap the body and are partly obscured, so their full anatomy cannot be confirmed in this pose. The near claw's individual tips are subtle at 1×; their readability and the wrist-to-palm anatomy need manager inspection at both native scale and 8×. This is a static view and has not been reviewed in motion.

## Pixel and export evidence

Coordinates are zero-based and bounds are inclusive. Compared with `previous-base.png`, exactly **97 pixels** changed, within **x68–80, y44–57**: 49 cleared to transparency, 25 added, and 23 recolored. No pixel outside that box changed. The original 96 × 84 canvas, the 11 opaque colors used by the previous Base, binary alpha, and the entire floor row y82 are preserved. All three images match in the leg comparison region x27–82, y58–83. The 4× export matches a nearest-neighbour enlargement of `base.png`, and reopening `base.aseprite` in Aseprite and exporting it again matched `base.png` pixel-for-pixel. These checks establish the scope and export fidelity; the anatomical assessment above comes from viewing the images.

## SHA-256 source hashes

| Source | SHA-256 |
| --- | --- |
| `original.png` | `2c662ca1492052a58f0e5fb4e3393ba5b37fcc8ec3e04a9bb97ca87d7b43fb10` |
| `previous-base.png` | `3d156969b07bc7858f738e850bd3a8fa7d62d176a26a19c5050871690d0d2b61` |
| `previous-base.aseprite` | `7fed174d6732116053594636fdbdf7a2eaf8e71cbe04ed118a9274fb3f2a1d24` |
| `../../2026-11-08-rig-vs-keyposes/detail-review/hand-comparison.png` | `269dde93801a29ec91fb1151b743b391247c12b4be2dabe089a93a6baac0d0b9` |

## SHA-256 output hashes

| Output | SHA-256 |
| --- | --- |
| `base.aseprite` | `a66fb6144abebb10dabc40aaca9a06561bb60c32021514f27d8d6bd30170a887` |
| `base.png` | `c859c1e7f3ebe1fefd2640c09dfe014d9784e99c365be8e3ac7104b2c1cbb65f` |
| `base-4x.png` | `e23e1949d23a12f080a1ace6caae89671a5917d51b34000830e520c46399f56e` |
| `before-after.png` | `60cddbbc1351331a60838dbcb481cba7cc7f47f0af326237a295986fab082726` |
| `base-patch.lua` | `dbbe3749c81b38ce26f53d1363c76faab9564e49f9ddb14acce0caa6d9354849` |
| `base-patch.json` | `0ae61a7b7f97e398e84d0a0260ac523e72a1f4c2aa5445bc4b74330bdac0ffed` |
