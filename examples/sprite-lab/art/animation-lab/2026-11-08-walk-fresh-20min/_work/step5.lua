-- step5: F2/F4 hands = organic clusters copied from adjacent reference hands (F1 for F2, F5 for F4); F6 untouched; F4 net -2 kept
local spr = app.sprite
local lay = spr.layers[1]
local d = "/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-walk-fresh-20min/"
local pre2 = Image{ fromFile = d .. "_work/s3-02.png" }  -- F2 before step4
local pre4 = Image{ fromFile = d .. "_work/s3-04.png" }  -- F4 before step4, net -3 (final = +1 x)
local f1, f2, f4, f5 = lay:cel(1).image, lay:cel(2).image, lay:cel(4).image, lay:cel(5).image
-- F2: undo step4 rectangle/bars in hand area, then copy F1 hanging near-hand cluster (x38..43,y55..59) to F2 wrist end at (+2,+1)
for y = 55, 61 do for x = 39, 47 do f2:drawPixel(x, y, pre2:getPixel(x, y)) end end
for y = 55, 59 do for x = 38, 43 do f2:drawPixel(x + 2, y + 1, f1:getPixel(x, y)) end end
-- F4: undo step4 palm/bars (final coords = pre-shift +1), then copy F5 near forward hand cluster (x66..71,y46..54) at (+1,0)
for y = 46, 54 do for x = 66, 73 do f4:drawPixel(x, y, pre4:getPixel(x - 1, y)) end end
for y = 46, 54 do for x = 66, 71 do f4:drawPixel(x + 1, y, f5:getPixel(x, y)) end end
for i = 1, #spr.frames do spr.frames[i].duration = 0.110 end
spr:saveAs(d .. "walk.aseprite")
print("saved", spr.width .. "x" .. spr.height, #spr.frames, spr.frames[1].duration, spr.frames[8].duration)
