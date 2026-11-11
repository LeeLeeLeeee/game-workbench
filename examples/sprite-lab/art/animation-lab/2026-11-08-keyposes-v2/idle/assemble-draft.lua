-- Assemble six independently editable cels for each visible-part layer.
local file = assert(io.open(app.params["in"], "r"))
local job = json.decode(file:read("a"))
file:close()
local spr = Sprite(96, 84, ColorMode.RGB)
local pal = Palette(#job.palette + 1)
pal:setColor(0, Color { r=0, g=0, b=0, a=0 })
for i, h in ipairs(job.palette) do
  pal:setColor(i, Color { r=tonumber(h:sub(2,3),16), g=tonumber(h:sub(4,5),16), b=tonumber(h:sub(6,7),16) })
end
spr:setPalette(pal)
for i = 2, 6 do spr:newEmptyFrame() end
for i = 1, 6 do spr.frames[i].duration = 0.14 end
for i, source in ipairs(job.layers) do
  local layer = spr.layers[1]
  if i > 1 then layer = spr:newLayer() end
  layer.name = source.name
  for frame = 1, 6 do
    spr:newCel(layer, frame, Image { fromFile=source.frames[frame] }, Point(0,0))
  end
end
local loop = spr:newTag(1, 6)
loop.name = 'idle 140ms'
spr:saveAs(job.file)
