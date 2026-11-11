-- step2: face repair per frame (gold eye, dark muzzle/nose, dark mouth line, two ivory fangs) via Image:drawPixel
local spr = app.sprite
local pc = app.pixelColor
local function C(hex) local r,g,b=hex:match("#(%x%x)(%x%x)(%x%x)"); return pc.rgba(tonumber(r,16),tonumber(g,16),tonumber(b,16),255) end
local DARK, GOLD, IVORY, BROWN = C("#1e171e"), C("#d8b554"), C("#f0e3bd"), C("#876552")
local log = {}
local lay = spr.layers[1]
for i = 1, #spr.frames do
  local img = lay:cel(i).image
  -- muzzle tip: rightmost opaque pixel in head rows 26..37, x 54..80
  local tx, rows = -1, {}
  for y = 26, 37 do for x = 54, 80 do
    if pc.rgbaA(img:getPixel(x, y)) > 0 then
      if x > tx then tx = x; rows = {y} elseif x == tx then rows[#rows+1] = y end
    end
  end end
  local r = rows[math.ceil(#rows/2)]
  local function put(x, y, col, why) img:drawPixel(x, y, col); log[#log+1] = string.format("F%d (%d,%d) %s", i, x, y, why) end
  if i == 2 then put(60, 31, BROWN, "remove old stray gold before re-placing eye") end
  put(tx-6, r-2, GOLD, "gold eye")
  put(tx-1, r-1, DARK, "dark nose"); put(tx-2, r-1, DARK, "dark nose")
  for x = tx-7, tx-2 do put(x, r+1, DARK, "dark mouth line") end
  put(tx-3, r+1, IVORY, "ivory fang 1"); put(tx-3, r+2, IVORY, "ivory fang 1 tip")
  put(tx-6, r+1, IVORY, "ivory fang 2"); put(tx-6, r+2, IVORY, "ivory fang 2 tip")
  log[#log+1] = string.format("F%d muzzle tip x=%d row=%d", i, tx, r)
end
local f = io.open("/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-walk-fresh-20min/_work/face-log.txt", "w")
f:write(table.concat(log, "\n")); f:close()
spr:saveAs("/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-walk-fresh-20min/walk.aseprite")
for i = 1, #spr.frames do
  local out = Image(spr.spec); out:drawSprite(spr, i)
  out:saveAs(string.format("/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-walk-fresh-20min/_work/s2-%02d.png", i))
end
