-- Extract actual editable leg cels on the sprite canvas for visual comparison.
local sprite = assert(app.open(assert(app.params.source)))
local destination = assert(app.params.destination)
for _, layer in ipairs(sprite.layers) do
  if layer.name == 'near-leg' or layer.name == 'far-leg' then
    for i = 1, #sprite.frames do
      local cel = assert(layer:cel(i))
      local image = Image(sprite.width, sprite.height, ColorMode.RGB)
      image:drawImage(cel.image, cel.position)
      image:saveAs(destination .. '/' .. layer.name .. '-f' .. i .. '.png')
    end
  end
end
