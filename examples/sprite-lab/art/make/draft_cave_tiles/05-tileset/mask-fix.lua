-- Applies mask-fix.json to the working tile sheet: each listed interior pixel (never a shared edge pixel) takes the colour
-- of the nearest same-material pixel of its own tile. Run: aseprite -b --script-param patches=... --script-param sheet=... --script this.lua
local pc = app.pixelColor
local data = json.decode(io.open(app.params["patches"]):read("a"))
local sheet = app.params["sheet"]
local spr = app.open(sheet)
assert(spr.colorMode == ColorMode.RGB and #spr.layers == 1 and #spr.layers[1].cels == 1, "unexpected sheet")
local full = Image(spr.spec)
full:drawSprite(spr, 1)
local before = full:clone()
local touched = {}
for _, p in ipairs(data.patches) do
  local x, y = p.sheetXY[1], p.sheetXY[2]
  assert(before:getPixel(x, y) == pc.rgba(table.unpack(p.before)), "pixel differs from the recorded 'before'")
  full:putPixel(x, y, pc.rgba(table.unpack(p.after)))
  touched[y * 4096 + x] = true
end
local cel = spr.layers[1].cels[1]
cel.image = full
cel.position = Point(0, 0)
spr:saveCopyAs(sheet)
local n = Image{fromFile = sheet}
local changed, other = 0, 0
for y = 0, n.height - 1 do for x = 0, n.width - 1 do
  if n:getPixel(x, y) ~= before:getPixel(x, y) then
    if touched[y * 4096 + x] then changed = changed + 1 else other = other + 1 end
  end
end end
print(string.format("patched=%d changedAsListed=%d changedElsewhere=%d", #data.patches, changed, other))
