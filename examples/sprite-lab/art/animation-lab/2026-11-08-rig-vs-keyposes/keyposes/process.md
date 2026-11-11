# Route B: pixel key poses

## Source and planning

The supplied `keyposes-v1.png` is a motion reference supplied by the manager. It was viewed in full; no image was generated here, and no pixels were imported from it. Its rendering, face, fur, and repeated near/far leg roles were rejected where inconsistent with the locked Base and original. `frame-plan.json` was written before the drawings. It maps the six reference cells to contact/compression/passing and reserves frames 3 and 7 for newly authored toe-offs.

The locked `../shared/base.png` supplies the character identity, including exact face pixels at x=48..71, y=19..32. Each final frame uses that rectangle unchanged, shifted only by its integer body bob. The upper body, tail, cloth, wrist selections and ordinary paw selections also derive from Base. The Base is an anatomy reference, not an extra standing frame in the loop. The registered source and shared files were read only.

## Actual drawing and Aseprite edit route

`draw-keyposes.py` constructs eight fixed 96×84 drawings from original pixel selections and individually specified integer-coordinate leg and shading polygons. It uses no skeleton, inverse kinematics, interpolated images, pose transforms from another route, or individual-frame fitting. The upper body has body Y offsets `[0,1,0,-1,0,1,0,-1]`; hands move by at most one pixel horizontally. Most paws are exact original selections placed at integer coordinates; toe-offs are redrawn. The original pre-cleanup composite is `pre-cleanup.png`; `working/` preserves the per-layer drawings.

The import placement was exactly 8 columns, canvas 96×84 per frame, box omitted, pixel scale 1, no resize. `walk/import.json` records 0 palette-mapped and 0 thresholded pixels. `clip.py start` and `clip.py import` created the working clip. The artwork was not manually painted in the UI: `assemble-pass1.lua` rebuilt the clip in actual Aseprite 1.3.18.6-dev with seven separate pixel layers and a `walk` frame tag; Aseprite Lua executed the pixel corrections. The scripts and `pass1/` / `pass2/` retain the actual placed artwork and transformations.

The initial contact sheets exposed a wrist gap and isolated pixels from the tail selection. First pass: remove four incorrect tail-selection pixels per frame, move the distal tail tip by a delayed one pixel in frames 2, 3, 6 and 7, restore 11 Base pixels at each of the frame 5 and 6 wrist joins, and redraw the first version of the passing legs. `pass1-edits.json` contains the pixel counts. Second pass: `pass2-legs.py` authored separated passing and advancing contours, then `cleanup-pass2.lua` placed them in Aseprite and locally redrew both compact raised heels and claw groups. `pass2-edits.json` records changed-pixel counts; these are edit evidence, not a measure of artistic quality. Original face geometry and the 11-color source palette were retained.

## Export and review

`tools/make/aseprite_io.py check walk` performed a genuine direct PNG → Aseprite → PNG pixel roundtrip. `review-raw-export.py` is a local adapter around the unchanged `clip.py review`: it runs a separate real Aseprite sheet export, compares every RGBA pixel against the image that the review validated, and saves the original Aseprite PNG bytes so `walk/sheet.png`, the independent export and the result's SHA-256 match byte for byte. The ordinary review re-encodes identical pixels with Pillow and otherwise yields different PNG bytes. All original clip review validations still execute; the adapter and both export files make this step inspectable.

The final 1× and 4× light/dark contact sheets were freshly generated from `walk/sheet.png` and inspected. `loop-light.gif` / `loop-dark.gif` are background-composited playback previews, not production sprites; `onion-4x.png` compares each successive silhouette including 7→0. They do not add trails or colors to the editable sprite. The report and hashes in `ready.json` are structural evidence; human playback review remains necessary.

Remaining visual limits: in passing poses the two legs still overlap and the dark far shin has limited contrast on dark backgrounds; the counter-swing and tail lag are small, and the head/shoulders retain the Base shape instead of deforming. The toe-off claw clusters are a simplified redraw. The execution environment does not expose a verifiable model, reasoning effort or service-tier identifier, so the requested Terra 6.1 max Fast selection cannot be attested by this artifact.
