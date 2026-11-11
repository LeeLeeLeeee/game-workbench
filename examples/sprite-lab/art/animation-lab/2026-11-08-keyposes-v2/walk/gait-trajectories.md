# Walk paw landmarks, before and after

Coordinates are zero-based logical pixels in the 96×84 canvas. Toe is the rightmost cream claw-tip pixel in the **isolated Aseprite leg cel**, whether visible or covered in the composite. Ankle is the approximate attachment to the paw; hock is the approximate center of the bend in the calf. Those two points were picked by eye from the cels rather than derived by a tracking algorithm. `=` means the landmark did not change. The f2 far toe is covered by the near shin in the composite; two other far paw highlights remain visible. The cels and full composites are in the accompanying contact sheets.

| Frame | Near toe before → after | Near ankle before → after | Near hock before → after | Far toe before → after | Far ankle before → after | Far hock before → after |
| --- | --- | --- | --- | --- | --- | --- |
| f1 | (73,81) = | (60,78) = | (59,74) = | (49,81) = | (38,78) = | (39,73) = |
| f2 | (71,81) = | (58,78) = | (57,74) = | (53,77) → (59,74) | (42,74) → (48,71) | (43,71) → (48,69) |
| f3 | (69,81) = | (56,78) = | (55,74) = | (74,75) → (71,75) | (63,72) → (60,72) | (61,71) → (60,71) |
| f4 | (62,81) = | (49,75) = | (47,73) = | (75,79) = | (64,76) = | (65,73) = |
| f5 | (51,81) = | (38,78) = | (40,74) = | (78,81) = | (65,78) = | (63,74) = |
| f6 | (53,75) → (59,74) | (40,72) → (46,71) | (43,70) → (47,69) | (69,81) = | (58,78) = | (56,74) = |
| f7 | (72,77) → (69,77) | (59,74) → (56,74) | (60,72) → (57,73) | (62,81) = | (51,78) = | (50,74) = |
| f8 | (74,79) = | (61,76) = | (62,74) = | (55,81) = | (44,75) = | (46,73) = |

The following are actual toe-highlight displacements `(Δx,Δy)` per 100 ms, including the wrap. Positive x is forward; positive y is downward. They measure spacing, not anatomical quality or perceived smoothness.

| Transition | Near before → after | Far before → after |
| --- | --- | --- |
| f1→f2 | (-2,0) = | (+4,-4) → (+10,-7) |
| f2→f3 | (-2,0) = | (+21,-2) → (+12,+1) |
| f3→f4 | (-7,0) = | (+1,+4) → (+4,+4) |
| f4→f5 | (-11,0) = | (+3,+2) = |
| f5→f6 | (+2,-6) → (+8,-7) | (-9,0) = |
| f6→f7 | (+19,+2) → (+10,+3) | (-7,0) = |
| f7→f8 | (+2,+2) → (+5,+2) | (-7,0) = |
| f8→f1 | (-1,+2) = | (-6,0) = |

The near support toe travels back f1→f2→f3→f4 before toe-off; the far support toe travels back f5→f6→f7→f8 before toe-off. The near foot's bottom is y=80 in f8 and y=82 in f1, while the far toes are already at y=82 at the seam. The leg-layer markers can be hidden at crossing; the table does not claim visible tracking through the occluder or playback confirmation.
