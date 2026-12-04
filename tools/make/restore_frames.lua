-- Put one frame of an RGB animation back to the preserved draft: every image layer's cel, frame times untouched.
-- in.json {source, baseline, file, mismatch, canvas, count, frame}
local f = assert(io.open(app.params["in"], "r"))
local job = json.decode(f:read("a"))
f:close()
local spr = assert(app.open(job.source))
local base = assert(app.open(job.baseline))

local function fits(sprite)
  return sprite.colorMode == ColorMode.RGB and sprite.width == job.canvas[1] and sprite.height == job.canvas[2]
         and #sprite.frames == job.count
end

-- Only top-level image layers (body, fx.*): a group layer is refused like a different list.
local mine, theirs = spr.layers, base.layers
local same = #mine == #theirs and fits(spr) and fits(base)
for i = 1, same and #mine or 0 do
  local a, b = mine[i], theirs[i]
  if a.name ~= b.name or a.isGroup or b.isGroup or not a.isImage or not b.isImage or a.isTilemap or b.isTilemap then same = false end
end
if not same then
  local out = assert(io.open(job.mismatch, "w"))
  out:write(json.encode({ layers = #mine }))
  out:close()
  return
end

local n = job.frame
for i, layer in ipairs(mine) do
  local old, src = layer:cel(n), theirs[i]:cel(n)
  -- A cel can share its image with another frame. Replace the cel rather than drawing into the shared image.
  if old then spr:deleteCel(old) end
  if src then
    local cel = spr:newCel(layer, n, Image(src.image), src.position)
    cel.opacity, cel.zIndex, cel.data, cel.color = src.opacity, src.zIndex, src.data, src.color
  end
end
spr:saveAs(job.file)
