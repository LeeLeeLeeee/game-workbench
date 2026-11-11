# Walk control plan

96 x 84 px; 8 frames at 100 ms. The shared Base establishes identity; it is not an obligatory walk pose. The copied 2D hierarchy uses two-bone IK at each wrist and hock, world-oriented hands and feet, a vertical root offset of at most one pixel, and small opposing tail rotations. Source leg artwork was divided into shin and hock portions at the original hock so the hock is controlled independently.

| Frame | Phase | Near foot | Far foot |
| --- | --- | --- | --- |
| 0 | near contact | contact | late stance |
| 1 | down | stance | swing |
| 2 | passing | stance | swing |
| 3 | near toe-off | toe-off | landing |
| 4 | far contact | swing | contact |
| 5 | down | swing | stance |
| 6 | passing | swing | stance |
| 7 | far toe-off | landing | toe-off |

During stance, hock and foot targets progress backward across the fixed world ground; swing targets rise. Contacts refer to approximate raster contact/landing, not a physics simulation. Head artwork remains world-upright and moves only with the integer body bob. The actual target and bone coordinates are recorded in `../joints.json`.
