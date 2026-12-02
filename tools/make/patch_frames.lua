-- Replace only these body cels and frame times in an existing RGB animation.
local f = assert(io.open(app.params["in"], "r"))
local job = json.decode(f:read("a"))
f:close()
local spr = assert(app.open(job.source))
assert(spr.colorMode == ColorMode.RGB and spr.width == job.canvas[1]
       and spr.height == job.canvas[2] and #spr.frames == job.count,
       "Aseprite canvas, mode or frame count does not match the request")

local body
local function find_body(layers)
  for _, layer in ipairs(layers) do
    if layer.isGroup then
      find_body(layer.layers)
    elseif layer.name == "body" and layer.isImage and not layer.isReference then
      assert(not body, "More than one body layer")
      body = layer
    end
  end
end
local function load_image(file)
  local image = Image { fromFile = file }
  assert(image.width == spr.width and image.height == spr.height, "Frame canvas differs")
  return image
end

local function same_pixels(a, b)
  -- Transparent pixels can have different unused RGB components.
  return a == b or (app.pixelColor.rgbaA(a) == 0 and app.pixelColor.rgbaA(b) == 0)
end

local function unchanged(frame, cel, expected)
  local flattened = Image(spr.spec)
  flattened:drawSprite(spr, frame)
  for it in expected:pixels() do
    if not same_pixels(it(), flattened:getPixel(it.x, it.y)) then return false end
    local x, y = cel and it.x - cel.position.x, cel and it.y - cel.position.y
    local raw = 0
    if cel and x >= 0 and y >= 0 and x < cel.image.width and y < cel.image.height then
      raw = cel.image:getPixel(x, y)
    end
    if not same_pixels(it(), raw) then return false end
  end
  if cel then
    for it in cel.image:pixels() do
      local x, y = it.x + cel.position.x, it.y + cel.position.y
      if (x < 0 or y < 0 or x >= spr.width or y >= spr.height) and not same_pixels(it(), 0) then return false end
    end
  end
  return true
end

for _, entry in ipairs(job.frames) do
  if entry.png then
    find_body(spr.layers)
    assert(body and not body.isBackground, "An editable body layer is required")
    break
  end
end

-- Check every replacement against the original sprite before changing any cel.
for _, entry in ipairs(job.frames) do
  if entry.expected and not unchanged(spr.frames[entry.frame], body:cel(entry.frame), load_image(entry.expected)) then
    local conflict = assert(io.open(job.conflict, "w"))
    conflict:write(json.encode({ frame = entry.frame }))
    conflict:close()
    return
  end
end

for _, entry in ipairs(job.frames) do
  local frame = spr.frames[entry.frame]
  if entry.png then
    local image = load_image(entry.png)
    local cel = body:cel(frame)
    -- A cel can share its image with another frame. Replace the cel rather than drawing into the shared image.
    local opacity, z, data, color = 255, 0, nil, nil
    if cel then
      opacity, z, data, color = cel.opacity, cel.zIndex, cel.data, cel.color
      spr:deleteCel(cel)
    end
    cel = spr:newCel(body, frame, image, Point(0, 0))
    cel.opacity, cel.zIndex = opacity, z
    if data then cel.data, cel.color = data, color end
  end
  if entry.duration then frame.duration = entry.duration / 1000 end
end
spr:saveAs(job.file)
