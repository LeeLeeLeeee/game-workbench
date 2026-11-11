local spr = app.open(app.params['input'])
local info = {width=spr.width, height=spr.height, frameCount=#spr.frames, frames={}, layers={}, tags={}}
for i, frame in ipairs(spr.frames) do
  info.frames[i] = {durationMs=math.floor(frame.duration*1000+0.5)}
end
for i, layer in ipairs(spr.layers) do
  local l = {name=layer.name, cels=0, celFrames={}}
  for n = 1, #spr.frames do
    if layer:cel(n) then
      l.cels = l.cels + 1
      table.insert(l.celFrames,n-1)
    end
  end
  info.layers[i] = l
end
for _, tag in ipairs(spr.tags) do
  table.insert(info.tags,{name=tag.name, from=tag.fromFrame.frameNumber-1, to=tag.toFrame.frameNumber-1})
end
local f=assert(io.open(app.params['output'],'w'))
f:write(json.encode(info))
f:close()
