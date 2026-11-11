-- Test fixture (not part of partrig): what a hand edit in the Aseprite window can leave
-- behind (spec 5-7, 10 step 9). Adds an unnamed eye tile, uses it in frame 1, saves.
-- aseprite -b --script-param file=X.aseprite --script gui_edit.lua
local spr = app.open(app.params.file)
local eye
for _, l in ipairs(spr.layers) do if l.name == "eye" then eye = l end end
local t = spr:newTile(eye.tileset)
local img = Image(1, 2, ColorMode.INDEXED)
img:drawPixel(0, 0, 1)
t.image = img
local c = eye:cel(1)
local pos = c.position
local m = Image(1, 1, ColorMode.TILEMAP)
m:drawPixel(0, 0, app.pixelColor.tile(t.index, 0))
c.image = m
c.position = pos
spr:saveAs(app.params.file)
