# Walk playback review

Eight 96×84 drawings, 100 ms each. Frame 0/4 are opposite contacts, 1/5 compress, 2/6 pass, and 3/7 lift the rear heel and advance the other foot. The supporting paw travels backward; the advancing paw then reaches forward. The face crop, eye, muzzle and teeth are copied unchanged from the locked Base at integer offsets. The chest and head use the same original pixel selections with a one-pixel up/down bob.

Reviewed the Aseprite-exported frames against the Base on light and dark backgrounds, including native-size and enlarged sheets. The initial separated wrist and stray tail-selection pixels were repaired. Two art passes separated the passing legs, connected the wrist, and redrew the two raised heels and grouped claws. The loop transition is a toe-off into contact rather than a standing pose.

Remaining visual limits: the near and far legs overlap most in the passing poses and remain somewhat hard to separate on a dark background. The counter-swing and distal tail lag are deliberately subtle one-pixel shifts; the shoulders and face do not deform. The small raised-heel claws are simplified redrawn clusters. The generated pose reference's character design and repeated leg roles were not adopted. Review the actual timed playback in the app before any registration.

For byte-for-byte verification, the local review adapter compares every RGBA pixel from the normal `clip.py` review export to a separate fresh Aseprite export, then preserves the latter's PNG bytes when the reviewed sheet is saved. This avoids the otherwise different PNG encoding produced by Pillow; the original `clip.py` checks and its result/status generation still run.
