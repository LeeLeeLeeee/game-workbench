-- design-v3 = design-v1 (codex image_gen original, kept untouched) with ONLY these deterministic edits:
-- 1. the whole opaque area (alpha >= 128) is scaled vertically (nearest row) so its height is width/2 (2:1), nothing is cropped;
-- 2. it is centred on the unchanged 1536x1024 canvas; alpha becomes 0/255 (>=128 -> 255, else fully transparent);
-- No pixel is invented: transparent pixels stay transparent and interior art is not redrawn.
-- Run: aseprite -b --script-param src=<design-v1.png> --script-param out=<base without extension> --script this.lua
local pc = app.pixelColor
local src, out = app.params["src"], app.params["out"]
local spr = app.open(src)
assert(spr.colorMode == ColorMode.RGB and #spr.layers == 1, "unexpected source")
-- the codex PNG carries a C2PA caBX chunk that Aseprite reads as a second frame; only frame 1 is the picture
while #spr.frames > 1 do spr:deleteFrame(#spr.frames) end
local img = Image(spr.spec)
img:drawSprite(spr, 1)
local W, H = img.width, img.height
local x0, y0, x1, y1 = W, H, -1, -1
for y = 0, H - 1 do
  for x = 0, W - 1 do
    if pc.rgbaA(img:getPixel(x, y)) >= 128 then
      if x < x0 then x0 = x end
      if x > x1 then x1 = x end
      if y < y0 then y0 = y end
      if y > y1 then y1 = y end
    end
  end
end
local bw, bh = x1 - x0 + 1, y1 - y0 + 1
local th = math.floor(bw / 2 + 0.5)
local ox, oy = math.floor((W - bw) / 2), math.floor((H - th) / 2)
local dst = Image(W, H, ColorMode.RGB)
for dy = 0, th - 1 do
  local sy = y0 + math.floor((dy + 0.5) * bh / th)
  for dx = 0, bw - 1 do
    local v = img:getPixel(x0 + dx, sy)
    if pc.rgbaA(v) >= 128 then dst:putPixel(ox + dx, oy + dy, pc.rgba(pc.rgbaR(v), pc.rgbaG(v), pc.rgbaB(v), 255)) end
  end
end
local cel = spr.layers[1].cels[1]
cel.image = dst
cel.position = Point(0, 0)
spr:saveAs(out .. ".aseprite")
spr:saveCopyAs(out .. ".png")
local n = Image{fromFile = out .. ".png"}
local a0, a255, mid = 0, 0, 0
for y = 0, n.height - 1 do
  for x = 0, n.width - 1 do
    local a = pc.rgbaA(n:getPixel(x, y))
    if a == 0 then a0 = a0 + 1 elseif a == 255 then a255 = a255 + 1 else mid = mid + 1 end
  end
end
print(string.format("srcOpaqueBox=x%d..%d y%d..%d size=%dx%d scaledHeight=%d offset=%d,%d canvas=%dx%d alpha0=%d alpha255=%d semi=%d",
  x0, x1, y0, y1, bw, bh, th, ox, oy, n.width, n.height, a0, a255, mid))
