-- step1: normalize cels to full-canvas, F4 shift left, F2 weight absorption (all via Aseprite Image API)
local spr = app.sprite
local W, H = spr.width, spr.height
local pa = app.pixelColor.rgbaA
local function fullcel(cel)
  local img = Image(W, H, spr.colorMode)
  img:drawImage(cel.image, cel.position)
  return img
end
local function shiftImage(img, dx, dy)
  local out = Image(W, H, spr.colorMode)
  out:drawImage(img, Point(dx, dy))
  return out
end
-- rows 0..split move down by dy=1; row split+1 takes the moved row where opaque (leg compression, feet below untouched)
local function absorb(img, split)
  local old = Image(img)
  local new = Image(img)
  for y = 0, split do for x = 0, W - 1 do new:drawPixel(x, y, 0) end end
  for y = 0, split do
    for x = 0, W - 1 do
      local p = old:getPixel(x, y)
      if pa(p) > 0 then new:drawPixel(x, y + 1, p) end
    end
  end
  return new
end
for _, layer in ipairs(spr.layers) do
  for i = 1, #spr.frames do
    local cel = layer:cel(i)
    if cel then
      local img = fullcel(cel)
      if i == 4 then img = shiftImage(img, -3, 0) end
      if i == 2 then img = absorb(img, 70) end
      cel.image = img
      cel.position = Point(0, 0)
    end
  end
end
for i = 1, #spr.frames do spr.frames[i].duration = 0.110 end
spr:saveAs("/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-walk-fresh-20min/walk.aseprite")
for i = 1, #spr.frames do
  local img = Image(spr.spec)
  img:drawSprite(spr, i)
  img:saveAs(string.format("/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-walk-fresh-20min/_work/s1-%02d.png", i))
end
print("layers", #spr.layers, "frames", #spr.frames, "mode", spr.colorMode)
