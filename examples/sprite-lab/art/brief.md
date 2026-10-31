# Sprite Lab knight: brief

An original knight for trying the workbench asset tab. It is not based on any existing game or franchise character.

- **View:** side view facing right, light from the upper-left.
- **Frame:** 64×64 with feet on y=60. The pivot sits left of center so the attack has room for the sword.
- **Helmet:** open-face rounded steel helmet with a short nose guard and a thin brass crest ridge. The face profile is visible, with short auburn hair at the neck.
- **Body:** steel breastplate and shoulder plates over a moss-green knee-length tabard. Brown leather belt, gauntlets and boots.
- **Buckler:** small round wooden buckler with a steel rim on the back (left) arm.
- **Weapon:** a short straight steel sword with a brass guard.
- **Proportions:** the head is about a quarter of the body height, so the face, hands and boots still read at 64px.
- **Motions:** idle 4, walk 8 and attack 6 frames, one horizontal strip per motion.

## Following game-technique-atlas

Source images are made with Codex built-in image_gen. Every raw image is kept next to its prompt and request record (`raw/`).

The atlas found that generated swords change length from pose to pose. So the motion sheets draw the body only, and one shared sword image is attached at the annotated grip of each frame.

Each clip uses one scale, which is never zoomed per frame. Cell bounds come from the real alpha, feet and fists. Frames sit on a fixed 64×64 canvas at a ground pivot and are resampled nearest-neighbor.

## Deviation for the workbench

The atlas did not force a palette or binary alpha, but the workbench checks both. After assembly, the pipeline does two things:
- It binarizes alpha.
- It maps every color to one shared palette derived from the whole knight set, written as `../palettes/sprite-lab.gpl`.

The output before quantization is kept in `out/pre-quant/` for comparison.
