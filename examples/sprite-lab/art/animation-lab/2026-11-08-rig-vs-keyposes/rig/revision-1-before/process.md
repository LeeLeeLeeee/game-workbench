# Rig walk: production record

The executor was OpenAI Codex, identified by the session as GPT-6. The session does not expose an independently verifiable model variant, reasoning setting, or service tier, so the requested Terra 6.1 max Fast configuration cannot be attested. No image generation was used. Aseprite edits were performed by Lua through the actual Aseprite CLI, not by manual UI drawing. The requested `/Applications/Aseprite.app/Contents/MacOS/aseprite` was absent; the installed `/opt/homebrew/bin/aseprite` launches Aseprite 1.3.18.6-dev.

The registered original and its original parts were read only. The actual 96 × 84 source has opaque bounds x=19–90, y=19–82; the ground is y=82. `../shared/base.png` and `../shared/base.aseprite` are the locked shared natural-pose reference. Its original head, eye, open muzzle and fang crop at x=48–71, y=19–32 is retained. The working reference has lowered, bent arms and Aseprite pixel corrections. Its notes and atomic ready manifest document the source and hashes.

## Reusable controls

`puppet/` contains the copied source hierarchy, parts and layer images, the untouched source-rig copy, and `anims/walk.json`. Source shin artwork in the copy was divided at each hock into a shin and a separately controlled hock, with overlapping seam pixels. `render_walk.py` uses `tools/make/rig2d.py` to load, sample, solve and compose the eight full keyed poses. Each pose has named two-bone IK targets for both hocks and wrists, keyed root bob, world-upright head, hands, hocks and feet, and small tail rotations. The base is an appearance reference, not an inserted idle frame.

The eight contact/stance, swing and toe-off choices are listed in `walk/plan.md`. Near foot pivot x values 64, 62, 58, 52 move backward on frames 0–3; far foot x values 63, 61, 57, 53, 49 move backward on frames 4–7 and 0. Swing targets lift. Contacts are raster approximations, not physical constraints, and the upright feet make the toes less expressive. `joints.json` records every target and solved bone coordinate; `joints.png` overlays those coordinates; `pre-cleanup.png` preserves the direct rig renders.

## Aseprite cleanup and review

The first `aseprite_io.py check` passed a real PNG → Aseprite → PNG round trip using the direct route. `walk_cleanup.lua` opens the actual pre-cleanup Aseprite document, trims the render layer, and applies per-frame pixel edits on a separate cleanup layer. These repairs address the far elbow opening, near shoulder, neck, wrist, hock and a misleading occluded claw. Changed pixels per frame are 19, 20, 18, 25, 25, 26, 19 and 19. `pre-post-4x.png` and `cleanup-counts.json` show what changed; the numbers are not an aesthetic quality measure.

The document has eight 100 ms cels in each of the two editable layers and a `walk` tag. `clip.py start`, `import` and `review` were used with the supplied request. The final sprite sheet is an actual Aseprite export; independent re-export, palette, alpha, source hashes, timing and frame checks are recorded in `verification.json`. The 1× and 4× dark/light sheets and 6→7→0→1→2 boundary were inspected as stills. GIFs are provided for playback, but continuous real-time playback was not verified.

The far shin looks stiff in frames 4–5, the passing feet crowd each other in frames 2 and 6, and the far hand is subdued against the torso, especially on dark backgrounds. Toe-off and landing remain limited by the 2D overlaps; further frame-by-frame redrawing could improve weight and clarity. This experimental result is for review and is not source registration or final approval.
