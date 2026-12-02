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
find_body(spr.layers)
assert(body and not body.isBackground, "An editable body layer is required")

for _, entry in ipairs(job.frames) do
  local image = Image { fromFile = entry.png }
  assert(image.width == spr.width and image.height == spr.height, "Frame canvas differs")
  local frame = spr.frames[entry.frame]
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
  frame.duration = entry.duration / 1000
end
spr:saveAs(job.file)
