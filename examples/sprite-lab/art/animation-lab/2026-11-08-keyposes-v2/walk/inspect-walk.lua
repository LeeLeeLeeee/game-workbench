-- Read-only verification of the editable Aseprite document.
local spr = assert(app.open(assert(app.params['file'])))
assert(spr.width == 96 and spr.height == 84 and #spr.frames == 8)
print('canvas=' .. spr.width .. 'x' .. spr.height .. ' frames=' .. #spr.frames .. ' palette=' .. #spr.palettes[1])
for _, layer in ipairs(spr.layers) do
  local entries = {}
  local ids = {}
  for _, cel in ipairs(layer.cels) do
    local count = 0
    for px in cel.image:pixels() do
      if app.pixelColor.rgbaA(px()) ~= 0 then count = count + 1 end
    end
    entries[#entries+1] = tostring(cel.frameNumber) .. ':' .. tostring(count)
    ids[cel.image.id] = true
  end
  local image_count = 0
  for _ in pairs(ids) do image_count = image_count + 1 end
  print(layer.name .. ' cels=' .. table.concat(entries, ',') .. ' uniqueImages=' .. image_count)
end
