-- step4: hand reshaping F2/F4/F6 + F4 net -2px registration (Image:drawPixel / drawImage only)
local spr = app.sprite
local pc = app.pixelColor
local HEX = {"#1e171e","#35323e","#51515e","#777784","#a6a9b2","#d8dce0","#3e2c29","#61453b","#876552","#b39778","#6a372c","#a15a34","#cc8848","#e5b76d","#f2dba1","#d8b554","#f0e3bd","#4e3545","#81515d","#b07e83"}
local function P(ch) local i = ("0123456789abcdefghij"):find(ch, 1, true); local h = HEX[i]; local r,g,b=h:match("#(%x%x)(%x%x)(%x%x)"); return pc.rgba(tonumber(r,16),tonumber(g,16),tonumber(b,16),255) end
local lay = spr.layers[1]
local log = {}
local function set(f, x, y, ch, why) lay:cel(f).image:drawPixel(x, y, P(ch)); log[#log+1] = string.format("F%d (%d,%d) %s %s", f, x, y, ch, why) end
-- F2 near-low hand: palm row y58, three small vertical claws x=40/42/44 (y59-60) with dark gaps, thumb-side fur filled, detached ivory/gray removed
for x = 40, 44 do set(2, x, 58, "8", "palm/knuckle row") end
set(2, 42, 58, "9", "knuckle highlight")
for _, x in ipairs({40, 42, 44}) do set(2, x, 59, "g", "claw") set(2, x, 60, "g", "claw") end
for _, x in ipairs({41, 43}) do set(2, x, 59, "0", "claw gap") set(2, x, 60, "0", "claw gap") end
set(2, 45, 59, "0", "gray stray -> outline"); set(2, 45, 60, "0", "detached ivory -> outline")
set(2, 45, 56, "8", "palm width fill"); set(2, 45, 57, "8", "palm width fill")
set(2, 46, 56, "0", "detached ivory -> outline"); set(2, 46, 57, "0", "detached ivory -> outline")
-- F4 near forward hand: ivory blob -> brown palm x65..69,y47..50 + three small claws (65,67,69 at y51; middle 67 reaches y52)
for y = 47, 50 do for x = 65, 69 do set(4, x, y, "8", "palm") end end
set(4, 67, 48, "9", "knuckle highlight")
set(4, 65, 51, "g", "claw"); set(4, 67, 51, "g", "claw"); set(4, 69, 51, "g", "claw"); set(4, 67, 52, "g", "claw tip")
set(4, 66, 51, "0", "claw gap"); set(4, 68, 51, "0", "claw gap"); set(4, 66, 52, "0", "claw gap"); set(4, 69, 52, "0", "outline")
-- F6 near forward hand: two detached dashes -> brown palm, existing V of three claws (64,52)(66,52)(65,53) kept, gap (65,52) dark
for _, c in ipairs({{66,49},{67,49},{66,50},{67,50},{65,50},{65,51},{66,51},{67,51},{64,51}}) do set(6, c[1], c[2], "8", "palm") end
set(6, 66, 50, "9", "knuckle highlight"); set(6, 65, 52, "0", "claw gap")
-- F4 registration: net -3 -> net -2 (move current F4 right 1px)
do
  local cel = lay:cel(4)
  local out = Image(spr.width, spr.height, spr.colorMode)
  out:drawImage(cel.image, Point(1, 0))
  cel.image = out; cel.position = Point(0, 0)
  log[#log+1] = "F4 whole frame shifted +1px (net -2px)"
end
for i = 1, #spr.frames do spr.frames[i].duration = 0.110 end
local d = "/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-walk-fresh-20min/"
local f = io.open(d .. "_work/step4-log.txt", "w"); f:write(table.concat(log, "\n")); f:close()
spr:saveAs(d .. "walk.aseprite")
