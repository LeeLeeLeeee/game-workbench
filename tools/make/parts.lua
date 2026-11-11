-- parts.lua: part images (full canvas, back -> front) -> one RGB .aseprite, one layer per part, one frame.
-- in.json {file, canvas, palette [hex], layers [{name, png}]}
local f = assert(io.open(app.params["in"], "r"))
local job = json.decode(f:read("a"))
f:close()

local spr = Sprite(job.canvas[1], job.canvas[2], ColorMode.RGB)
local pal = Palette(#job.palette + 1)
pal:setColor(0, Color { r = 0, g = 0, b = 0, a = 0 })
for i = 1, #job.palette do
  local h = job.palette[i]
  pal:setColor(i, Color { r = tonumber(h:sub(2, 3), 16), g = tonumber(h:sub(4, 5), 16), b = tonumber(h:sub(6, 7), 16) })
end
spr:setPalette(pal)

if job.frames then
  spr.layers[1].name = "body"
  for i = 1, #job.frames do
    if i > 1 then spr:newEmptyFrame() end
    spr.frames[i].duration = job.frames[i].duration / 1000
    spr:newCel(spr.layers[1], i, Image { fromFile = job.frames[i].png }, Point(0, 0))
  end
  spr:saveAs(job.file)
  return
end

for i = 1, #job.layers do
  local l = job.layers[i]
  local layer = spr.layers[1]
  if i > 1 then layer = spr:newLayer() end
  layer.name = l.name
  spr:newCel(layer, 1, Image { fromFile = l.png }, Point(0, 0))
end
spr:saveAs(job.file)
