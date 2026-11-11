-- step3: hand/claw cleanup (stray cool-gray bright pixels below the head) + dark plum hem line, via Image:drawPixel
local spr = app.sprite
local pc = app.pixelColor
local function C(hex) local r,g,b=hex:match("#(%x%x)(%x%x)(%x%x)"); return pc.rgba(tonumber(r,16),tonumber(g,16),tonumber(b,16),255) end
local GRAY4, GRAY5 = C("#a6a9b2"), C("#d8dce0")
local IV1, IV2, BROWN = C("#f0e3bd"), C("#f2dba1"), C("#876552")
local P17, P18, P19 = C("#4e3545"), C("#81515d"), C("#b07e83")
local lay = spr.layers[1]
local log = {}
for i = 1, #spr.frames do
  local img = lay:cel(i).image
  local W, H = img.width, img.height
  local snap = Image(img)
  -- (a) stray cool-gray bright pixels at hands/body (y>=40): ivory claw if touching ivory, else fur brown
  for y = 40, H - 1 do for x = 0, W - 1 do
    local p = snap:getPixel(x, y)
    if p == GRAY4 or p == GRAY5 then
      local touch = false
      for dy = -1, 1 do for dx = -1, 1 do
        local q = snap:getPixel(x + dx, y + dy)
        if q == IV1 or q == IV2 then touch = true end
      end end
      local col = touch and IV1 or BROWN
      img:drawPixel(x, y, col)
      log[#log+1] = string.format("F%d (%d,%d) cool-gray stray -> %s", i, x, y, touch and "ivory claw" or "fur brown")
    end
  end end
  -- (b) waistcloth hem: lowest plum pixel in each column (cloth area) -> dark plum #4e3545
  for x = 38, 62 do
    local lowest = -1
    for y = 52, 70 do
      local p = snap:getPixel(x, y)
      if p == P17 or p == P18 or p == P19 then lowest = y end
    end
    if lowest >= 0 and snap:getPixel(x, lowest) ~= P17 then
      img:drawPixel(x, lowest, P17)
      log[#log+1] = string.format("F%d (%d,%d) waistcloth hem -> dark plum", i, x, lowest)
    end
  end
end
local f = io.open("/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-walk-fresh-20min/_work/hand-hem-log.txt", "w")
f:write(table.concat(log, "\n")); f:close()
spr:saveAs("/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-walk-fresh-20min/walk.aseprite")
for i = 1, #spr.frames do
  local out = Image(spr.spec); out:drawSprite(spr, i)
  out:saveAs(string.format("/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-walk-fresh-20min/_work/s3-%02d.png", i))
end
