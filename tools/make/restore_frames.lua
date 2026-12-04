-- Put one frame of an RGB animation back to the preserved draft: every image layer's cel, frame times untouched.
-- in.json {source, baseline, file, mismatch, canvas, count, frame}
local f = assert(io.open(app.params["in"], "r"))
local job = json.decode(f:read("a"))
f:close()
local spr = assert(app.open(job.source))
local base = assert(app.open(job.baseline))

local function layers(sprite)
  local out = {}
  local function walk(list, prefix)
    for _, layer in ipairs(list) do
      local name = prefix .. layer.name
      out[#out + 1] = { name = layer.isGroup and name .. "/" or name, layer = layer }
      if layer.isGroup then walk(layer.layers, name .. "/") end
    end
  end
  walk(sprite.layers, "")
  return out
end

local function fits(sprite)
  return sprite.colorMode == ColorMode.RGB and sprite.width == job.canvas[1] and sprite.height == job.canvas[2]
         and #sprite.frames == job.count
end

local mine, theirs = layers(spr), layers(base)
local same = #mine == #theirs and fits(spr) and fits(base)
for i = 1, same and #mine or 0 do
  local a, b = mine[i].layer, theirs[i].layer
  if mine[i].name ~= theirs[i].name or a.isImage ~= b.isImage or a.isTilemap or b.isTilemap then same = false end
end
if not same then
  local out = assert(io.open(job.mismatch, "w"))
  out:write(json.encode({ layers = #mine }))
  out:close()
  return
end

local n = job.frame
for i, entry in ipairs(mine) do
  local layer = entry.layer
  if layer.isImage then
    local old, src = layer:cel(n), theirs[i].layer:cel(n)
    -- A cel can share its image with another frame. Replace the cel rather than drawing into the shared image.
    if old then spr:deleteCel(old) end
    if src then
      local cel = spr:newCel(layer, n, Image(src.image), src.position)
      cel.opacity, cel.zIndex, cel.data, cel.color = src.opacity, src.zIndex, src.data, src.color
    end
  end
end
spr:saveAs(job.file)
