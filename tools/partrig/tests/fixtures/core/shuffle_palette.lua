-- Test fixture (not part of partrig): reverse palette entries 2..n of a part rig and
-- rewrite tile bytes to match, so the picture stays the same (spec 10 step 8, C1).
-- aseprite -b --script-param file=X.aseprite --script shuffle_palette.lua
local spr = app.open(app.params.file)
local old = spr.palettes[1]
local n = #old
local map = { [0] = 0, [1] = 1 }
for i = 2, n - 1 do map[i] = n + 1 - i end
local lut = {}
for i = 0, 255 do lut[string.char(i)] = string.char(map[i] or i) end
for _, l in ipairs(spr.layers) do
  if l.isTilemap then
    local ts = l.tileset
    for ti = 1, #ts - 1 do
      local t = ts:tile(ti)
      local img = t.image:clone()
      img.bytes = img.bytes:gsub(".", lut)
      t.image = img
    end
  end
end
local pal = Palette(n)
for i = 0, n - 1 do pal:setColor(map[i], old:getColor(i)) end
spr:setPalette(pal)
spr.transparentColor = 0
spr:saveAs(app.params.file)
