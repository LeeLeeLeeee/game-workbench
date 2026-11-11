-- design-v4 = design-v3 with ONLY boundary cells of the 208x104 logical grid corrected to the expected
-- quarter-view diamond mask (tileset_geometry.sample_mask). patches.json lists each cell's source-pixel rectangle:
-- rgba alpha 0 -> cell cleared (it lay outside the diamond), alpha 255 -> cell filled with the neighbouring colour.
-- Pixels outside the listed rectangles are untouched. Run: aseprite -b --script-param patches=... --script-param src=... --script-param out=<base> --script this.lua
local pc = app.pixelColor
local data = json.decode(io.open(app.params["patches"]):read("a"))
local src, out = app.params["src"], app.params["out"]
local spr = app.open(src)
assert(spr.colorMode == ColorMode.RGB and #spr.layers == 1 and #spr.layers[1].cels == 1, "unexpected source")
local full = Image(spr.spec)
full:drawSprite(spr, 1)
for _, p in ipairs(data.patches) do
  local x0, y0, w, h = table.unpack(p.rect)
  local v = pc.rgba(table.unpack(p.rgba))
  for y = y0, y0 + h - 1 do
    for x = x0, x0 + w - 1 do full:putPixel(x, y, v) end
  end
end
local cel = spr.layers[1].cels[1]
cel.image = full
cel.position = Point(0, 0)
spr:saveAs(out .. ".aseprite")
spr:saveCopyAs(out .. ".png")
-- self-check against the untouched source: nothing changes outside the patch rectangles, patches are exact
local o, n = Image{fromFile = src}, Image{fromFile = out .. ".png"}
assert(o.width == n.width and o.height == n.height, "size changed")
local inside = {}
for _, p in ipairs(data.patches) do
  local x0, y0, w, h = table.unpack(p.rect)
  for y = y0, y0 + h - 1 do for x = x0, x0 + w - 1 do inside[y * 4096 + x] = pc.rgba(table.unpack(p.rgba)) end end
end
local outsideChanged, patchBad, changedInside, semi = 0, 0, 0, 0
for y = 0, o.height - 1 do
  for x = 0, o.width - 1 do
    local ov, nv = o:getPixel(x, y), n:getPixel(x, y)
    local a = pc.rgbaA(nv)
    if a ~= 0 and a ~= 255 then semi = semi + 1 end
    local want = inside[y * 4096 + x]
    if want then
      if nv ~= want then patchBad = patchBad + 1 end
      if ov ~= nv then changedInside = changedInside + 1 end
    elseif ov ~= nv then outsideChanged = outsideChanged + 1 end
  end
end
print(string.format("patches=%d size=%dx%d pixelsChangedInsidePatches=%d outsideChanged=%d patchMismatch=%d semiAlpha=%d",
  #data.patches, n.width, n.height, changedInside, outsideChanged, patchBad, semi))
