local sprite=assert(app.activeSprite)
assert(sprite.width==96 and sprite.height==84 and #sprite.frames==4)
assert(#sprite.layers==6)
for _,layer in ipairs(sprite.layers) do
  local n=0
  for _,frame in ipairs(sprite.frames) do
    if layer:cel(frame) then n=n+1 end
  end
  assert(n==4)
  print(layer.name..': '..n..' editable cels')
end
print('96x84, 4 frames, 6 editable named layers')
