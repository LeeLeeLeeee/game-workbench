-- simulate_gui_edit.lua: what a person can do in the Aseprite window with tilemap Auto mode (spec 10 step 9).
-- Adds an unnamed tile to the eye tileset (eye looking down: the lower pixel only), uses it in idle:1
-- and saves over the file. No partrig involved; run it on a COPY.
--   aseprite -b --script-param file=<copy>.aseprite --script tools/partrig/tests/simulate_gui_edit.lua
local spr = app.open(app.params.file)
assert(spr, "cannot open " .. tostring(app.params.file))
local eye
for _, l in ipairs(spr.layers) do if l.name == "eye" then eye = l end end
local outline = 1
local t = spr:newTile(eye.tileset)
local img = Image(t.image.width, t.image.height, ColorMode.INDEXED)
img:clear(0)
img:drawPixel(0, img.height - 1, outline)
t.image = img
local f
for _, tag in ipairs(spr.tags) do if tag.name == "idle" then f = tag.fromFrame.frameNumber end end
local c = eye:cel(f)
local pos = c.position
local m = c.image:clone()
m:drawPixel(0, 0, app.pixelColor.tile(t.index, 0))
c.image = m
c.position = pos
spr:saveAs(app.params.file)
print(json.encode({ tile = t.index, frame = f }))
