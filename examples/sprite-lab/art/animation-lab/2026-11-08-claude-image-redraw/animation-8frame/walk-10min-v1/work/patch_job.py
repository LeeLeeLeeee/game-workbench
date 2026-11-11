# Reproducible patch: writes job.json for ase_apply.lua (frames are cel-local == sprite coords; cel pos is 0,0 here).
# Shoulder repair, viewer-left, frames #7 (idx06) and #8 (idx07): bridge the lit shoulder band down into the upper arm
# by turning the dark wedge (darkest outline pixels) into fur from existing palette colours. Armpit hole is untouched.
import json, sys
out_dir = sys.argv[1]
C = {  # existing palette colours only
 'P': (134,101,87), 'R': (144,108,93), 'N': (125,94,82), 'J': (106,76,68), '7': (70,51,50), '1': (31,25,30),
}
# (x, y, colour) -- same fix for both frames; (33,35) in #8 was a stray '0' outline pixel, now fur
EDITS = [
 (34,33,'P'), (35,33,'P'), (36,33,'J'),                      # y33: shoulder band continues (was 0000)
 (33,34,'1'), (34,34,'R'), (35,34,'P'), (36,34,'J'), (37,34,'7'),   # y34: outer contour + fur (was 000 at 35..37)
 (32,35,'1'), (33,35,'P'), (34,35,'R'), (35,35,'P'), (36,35,'J'),   # y35: outer contour steps out, fur (was 000 at 34..36)
 (32,36,'N'), (33,36,'P'),                                   # y36: arm top no longer capped by dark 00
]
frames = []
for idx in (7, 8):   # 1-based Aseprite frame numbers
    frames.append({'index': idx, 'copyOf': idx,
                   'edits': [[x, y, *C[c], 255] for x, y, c in EDITS]})
json.dump({'out': out_dir + '/walk.aseprite', 'frames': frames}, open(out_dir + '/work/job.json', 'w'))
print('edits per frame', len(EDITS))
