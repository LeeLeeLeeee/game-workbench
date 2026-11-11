local file=assert(app.params['file'])
local sprite=assert(app.open(file))
print('canvas '..sprite.width..'x'..sprite.height..', frames '..#sprite.frames..', layers '..#sprite.layers)
for _,layer in ipairs(sprite.layers) do
  local count=0
  for f=1,#sprite.frames do if layer:cel(f) then count=count+1 end end
  print(layer.name..': '..count..' cels')
end
local ms={}
for _,frame in ipairs(sprite.frames) do ms[#ms+1]=math.floor(frame.duration*1000+0.5) end
print('durations ms: '..table.concat(ms,','))
