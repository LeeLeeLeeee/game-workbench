-- Export the layers of a scratch copy of a 06 Aseprite file in one run.
local input = assert(io.open(app.params["in"], "r"))
local job = json.decode(input:read("a"))
input:close()
local sprite = app.open(job.source)
local layers = {}
for i, layer in ipairs(sprite.layers) do
  local cel = layer:cel(1)
  local plain = #sprite.frames == 1 and sprite.colorMode == ColorMode.RGB
    and layer.isImage and layer.isVisible and layer.blendMode == BlendMode.NORMAL
    and layer.opacity == 255 and (not cel or (cel.opacity == 255 and cel.position.x >= 0
      and cel.position.y >= 0 and cel.position.x + cel.image.width <= sprite.width
      and cel.position.y + cel.image.height <= sprite.height))
  layers[i] = { name = layer.name, plain = plain }
  if plain then
    local image = Image(sprite.width, sprite.height, ColorMode.RGB)
    if cel then image:drawImage(cel.image, cel.position) end
    image:saveAs(job.folder .. "/" .. i .. ".png")
  end
end
local output = assert(io.open(job.folder .. "/layers.json", "w"))
output:write(json.encode(layers))
output:close()
