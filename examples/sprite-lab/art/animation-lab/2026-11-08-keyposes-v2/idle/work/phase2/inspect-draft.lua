local spr = assert(app.open(app.params['in']))
local report = {width=spr.width, height=spr.height, layers={}, durations={}, tags={}}
for i, frame in ipairs(spr.frames) do report.durations[i] = math.floor(frame.duration*1000+0.5) end
for i, layer in ipairs(spr.layers) do
  local cells = 0
  for frame = 1, #spr.frames do if layer:cel(frame) then cells = cells + 1 end end
  report.layers[i] = {name=layer.name, cels=cells}
end
for i, tag in ipairs(spr.tags) do report.tags[i] = {name=tag.name, from=tag.fromFrame.frameNumber, to=tag.toFrame.frameNumber} end
local f = assert(io.open(app.params['out'], 'w'))
f:write(json.encode(report))
f:close()
