-- Test fixture (not part of partrig), from the review probe F: append #c47657 (dE00 1.01 from
-- skin.1) to the palette. With use=head, head tile #1 pixel (1,1) switches to it (spec 10 C2).
-- aseprite -b --script-param file=X.aseprite [--script-param use=head] --script near_colour.lua
local spr = app.open(app.params.file)
local old = spr.palettes[1]
local n = #old
local pal = Palette(n + 1)
for i = 0, n - 1 do pal:setColor(i, old:getColor(i)) end
pal:setColor(n, Color{ r = 0xc4, g = 0x76, b = 0x57, a = 255 })
spr:setPalette(pal)
spr.transparentColor = 0
if app.params.use == "head" then
  for _, l in ipairs(spr.layers) do
    if l.name == "head" then
      local t = l.tileset:tile(1)
      local img = t.image:clone()
      img:drawPixel(1, 1, n)
      t.image = img
    end
  end
end
spr:saveAs(app.params.file)
