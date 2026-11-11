-- apply_patches.lua: recorded pixel corrections applied *inside Aseprite* to an existing .aseprite.
-- Run:  aseprite -b <file.aseprite> --script-param in=<patches.json> --script apply_patches.lua
-- patches.json {out, patches:[{frame, x, y, before:[r,g,b,a], after:[r,g,b,a], region, reason}]}
-- Each patch is verified against `before` first; a mismatch aborts without saving (nothing is silently overwritten).
local f = assert(io.open(app.params["in"], "r"))
local job = json.decode(f:read("a"))
f:close()

local spr = app.sprite
assert(spr, "no sprite open")
local layer = spr.layers[1]
local applied = 0
for _, p in ipairs(job.patches) do
  local cel = layer:cel(p.frame)
  assert(cel, "no cel on frame " .. p.frame)
  local img = cel.image
  local ox, oy = cel.position.x, cel.position.y
  local px = img:getPixel(p.x - ox, p.y - oy)
  local r, g, b, a = app.pixelColor.rgbaR(px), app.pixelColor.rgbaG(px), app.pixelColor.rgbaB(px), app.pixelColor.rgbaA(px)
  assert(r == p.before[1] and g == p.before[2] and b == p.before[3] and a == p.before[4],
    string.format("patch before-mismatch frame %d (%d,%d): found %d,%d,%d,%d", p.frame, p.x, p.y, r, g, b, a))
  img:drawPixel(p.x - ox, p.y - oy, app.pixelColor.rgba(p.after[1], p.after[2], p.after[3], p.after[4]))
  applied = applied + 1
end
spr:saveAs(job.out)
print("patches applied: " .. applied)
