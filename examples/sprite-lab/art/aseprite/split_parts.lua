-- Splits the single layer "knight" of art/knight.aseprite into one layer per part, using the label strips
-- art/parts/labels/<tag>.png written by art/parts/label_parts.py (one colour per part, transparent where
-- the knight is transparent).
--
--   aseprite -b --script art/aseprite/split_parts.lua      (from examples/sprite-lab)
--
-- Layers back to front: shield.round, body.base, helmet.iron, fx.slash, sword.long (names are <slot>.<variant>,
-- docs/asset-tab-v2-plan.md section 4). Every opaque pixel goes to exactly one layer. Then the pixels of
-- art/parts/hidden/<layer>/<tag>.png (art/parts/fill_hidden.py: the head under the helmet, the shield
-- behind the body) are added where that layer is still empty; they lie under a layer in front, so the
-- flattened sprite and export.sh output stay the same pixels. Tags, frame durations and the palette are kept.
-- Refuses to run unless the sprite has exactly one layer named "knight": run it right after
-- build_knight.lua, not on a file that is already split or has hand-made layers.

local here = app.fs.filePath(debug.getinfo(1, "S").source:sub(2))
local art = app.fs.normalizePath(app.fs.joinPath(here, ".."))
local path = app.fs.joinPath(art, "knight.aseprite")
local PARTS = {   -- back to front; rgb = colour in the label strips
  { name = "shield.round", rgb = { 0, 0, 255 } },
  { name = "body.base", rgb = { 128, 128, 128 } },
  { name = "helmet.iron", rgb = { 255, 0, 0 } },
  { name = "fx.slash", rgb = { 255, 0, 255 } },
  { name = "sword.long", rgb = { 255, 255, 0 } },
}
local pc = app.pixelColor

local sprite = app.open(path)
if #sprite.layers ~= 1 or sprite.layers[1].name ~= "knight" then
  error(path .. " does not have exactly one layer 'knight' (already split?); nothing was changed")
end
local src = sprite.layers[1]
local fw, fh = sprite.width, sprite.height

local function strip(file, tag)
  local img = Image{ fromFile = file }
  assert(img.width == tag.frames * fw and img.height == fh,
         string.format("%s is %dx%d, expected %dx%d", file, img.width, img.height, tag.frames * fw, fh))
  return img
end

-- frame number -> label image, hidden-pixel images per part, and the frame's column in them
local where = {}
for _, tag in ipairs(sprite.tags) do
  local img = strip(app.fs.joinPath(art, "parts", "labels", tag.name .. ".png"), tag)
  local hidden = {}
  for i, part in ipairs(PARTS) do
    local file = app.fs.joinPath(art, "parts", "hidden", part.name, tag.name .. ".png")
    if app.fs.isFile(file) then hidden[i] = strip(file, tag) end
  end
  for k = 0, tag.frames - 1 do
    where[tag.fromFrame.frameNumber + k] = { img = img, hidden = hidden, x0 = k * fw }
  end
end

local layers = {}
for i, part in ipairs(PARTS) do
  layers[i] = sprite:newLayer()
  layers[i].name = part.name
end

for _, frame in ipairs(sprite.frames) do
  local n = frame.frameNumber
  local lab = assert(where[n], "frame " .. n .. " is in no tag")
  local full = Image(fw, fh, ColorMode.RGB)
  local cel = src:cel(n)
  if cel then full:drawImage(cel.image, cel.position, 255, BlendMode.SRC) end
  local outs = {}
  for i = 1, #PARTS do outs[i] = Image(fw, fh, ColorMode.RGB) end
  local used = {}
  for y = 0, fh - 1 do
    for x = 0, fw - 1 do
      local p = full:getPixel(x, y)
      local l = lab.img:getPixel(lab.x0 + x, y)
      local opaque, labelled = pc.rgbaA(p) > 0, pc.rgbaA(l) > 0
      if opaque ~= labelled then
        error(string.format("frame %d (%d, %d): knight alpha %d but label alpha %d", n, x, y, pc.rgbaA(p), pc.rgbaA(l)))
      end
      if opaque then
        local hit = nil
        for i, part in ipairs(PARTS) do
          if pc.rgbaR(l) == part.rgb[1] and pc.rgbaG(l) == part.rgb[2] and pc.rgbaB(l) == part.rgb[3] then hit = i end
        end
        if not hit then error(string.format("frame %d (%d, %d): label colour is no part", n, x, y)) end
        outs[hit]:drawPixel(x, y, p)
        used[hit] = true
      end
    end
  end
  for i, h in pairs(lab.hidden) do
    for y = 0, fh - 1 do
      for x = 0, fw - 1 do
        local p = h:getPixel(lab.x0 + x, y)
        if pc.rgbaA(p) > 0 and pc.rgbaA(outs[i]:getPixel(x, y)) == 0 then
          outs[i]:drawPixel(x, y, p)
          used[i] = true
        end
      end
    end
  end
  for i = 1, #PARTS do
    if used[i] then sprite:newCel(layers[i], n, outs[i], Point(0, 0)) end
  end
end

sprite:deleteLayer(src)
sprite:saveAs(path)
print(string.format("split %s into %d layers over %d frames", path, #PARTS, #sprite.frames))
