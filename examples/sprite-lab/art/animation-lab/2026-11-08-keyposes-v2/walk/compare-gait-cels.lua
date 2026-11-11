-- Compare the preserved and revised Aseprite documents' actual part cels.
local before = assert(app.open(assert(app.params.before)))
local after = assert(app.open(assert(app.params.after)))
for i, oldlayer in ipairs(before.layers) do
  local newlayer = after.layers[i]
  assert(oldlayer.name == newlayer.name)
  local changes = {}
  for frame = 1, #before.frames do
    local a, b = assert(oldlayer:cel(frame)), assert(newlayer:cel(frame))
    assert(a.position.x == b.position.x and a.position.y == b.position.y)
    local n = 0
    for y = 0, before.height - 1 do
      for x = 0, before.width - 1 do
        if a.image:getPixel(x,y) ~= b.image:getPixel(x,y) then n = n + 1 end
      end
    end
    if n > 0 then changes[#changes+1] = 'f' .. frame .. ':' .. n end
  end
  print(oldlayer.name .. ' changed ' .. (#changes == 0 and 'none' or table.concat(changes, ',')))
end
