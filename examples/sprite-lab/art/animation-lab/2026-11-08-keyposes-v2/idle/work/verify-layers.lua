local spr = assert(app.activeSprite)
assert(spr.width == 96 and spr.height == 84)
assert(#spr.frames == 3)
assert(#spr.layers == 7)
for _, layer in ipairs(spr.layers) do
  local total = 0
  for i = 1, 3 do
    local cel = assert(layer:cel(i), layer.name .. ' missing frame ' .. i)
    total = total + 1
    assert(cel.image.width > 0 and cel.image.height > 0)
  end
  print(layer.name .. ': ' .. total .. ' editable cels')
end
for i, frame in ipairs(spr.frames) do assert(math.abs(frame.duration - 0.14) < 0.001) end
print('3 frames, 7 layers, 140 ms each: PASS')
