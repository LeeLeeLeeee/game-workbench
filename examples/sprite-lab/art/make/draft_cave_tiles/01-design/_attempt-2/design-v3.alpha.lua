-- design-v3 = design-v2 with ONLY the alpha channel cleaned: alpha >= 128 -> 255, alpha < 128 -> 0.
-- RGB of opaque pixels, shape and grid are untouched; every transparent pixel is stored as (0,0,0,0), dropping the hidden RGB the image tool left under alpha 0. Run: aseprite -b --script-param src=... --script-param out=<base> --script this.lua
local src, out = app.params["src"], app.params["out"]
local pc = app.pixelColor
local spr = app.open(src)
assert(spr.colorMode == ColorMode.RGB, "source is not RGBA")
assert(#spr.layers == 1 and #spr.layers[1].cels == 1, "unexpected layers/cels")
local cel = spr.layers[1].cels[1]
local img = cel.image
local stat = {hidden = 0, low12 = 0, high2534 = 0, zero = 0, full = 0, low = 0, high = 0, lowMin = 256, lowMax = -1, highMin = 256, highMax = -1}
for it in img:pixels() do
  local v = it()
  local a = pc.rgbaA(v)
  if a == 0 then stat.zero = stat.zero + 1; if v ~= 0 then stat.hidden = stat.hidden + 1; it(0) end
  elseif a == 255 then stat.full = stat.full + 1
  elseif a < 128 then
    stat.low = stat.low + 1; stat.lowMin = math.min(stat.lowMin, a); stat.lowMax = math.max(stat.lowMax, a)
    if a <= 2 then stat.low12 = stat.low12 + 1 end
    it(0)
  else
    stat.high = stat.high + 1; stat.highMin = math.min(stat.highMin, a); stat.highMax = math.max(stat.highMax, a)
    if a >= 253 then stat.high2534 = stat.high2534 + 1 end
    it(pc.rgba(pc.rgbaR(v), pc.rgbaG(v), pc.rgbaB(v), 255))
  end
end
spr:saveAs(out .. ".aseprite")
spr:saveCopyAs(out .. ".png")
-- self-check: re-read the exported PNG against the untouched source
local o, n = Image{fromFile = src}, Image{fromFile = out .. ".png"}
assert(o.width == n.width and o.height == n.height, "size changed")
local bad, rgbBad, semi, opaque = 0, 0, 0, 0
for y = 0, o.height - 1 do
  for x = 0, o.width - 1 do
    local ov, nv = o:getPixel(x, y), n:getPixel(x, y)
    local oa, na = pc.rgbaA(ov), pc.rgbaA(nv)
    if na ~= 0 and na ~= 255 then semi = semi + 1 end
    if na == 255 then opaque = opaque + 1 end
    if (oa >= 128) ~= (na == 255) or (oa < 128 and nv ~= 0) then bad = bad + 1
    elseif oa >= 128 and (pc.rgbaR(ov) ~= pc.rgbaR(nv) or pc.rgbaG(ov) ~= pc.rgbaG(nv) or pc.rgbaB(ov) ~= pc.rgbaB(nv)) then rgbBad = rgbBad + 1 end
  end
end
print(string.format("size=%dx%d alpha0=%d alpha255=%d low(1..127->0)=%d [%d..%d] high(128..254->255)=%d [%d..%d]",
  o.width, o.height, stat.zero, stat.full, stat.low, stat.lowMin, stat.lowMax, stat.high, stat.highMin, stat.highMax))
print(string.format("alpha-0 pixels carrying hidden RGB cleared=%d", stat.hidden))
print(string.format("of which low alpha 1..2=%d, high alpha 253..254=%d", stat.low12, stat.high2534))
print(string.format("result: opaque=%d semiAlpha=%d alphaMismatch=%d rgbChanged=%d", opaque, semi, bad, rgbBad))
