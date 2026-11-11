-- build.lua: frames rendered by rig2d.py -> one RGB .aseprite (layer body, one fx.<slot> layer per effect, tags).
-- in.json {file, canvas, palette [hex], frames [{ms, body, fx {slot: png}}], tags [{name, from, to}], fx [slot]}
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

local body = spr.layers[1]
body.name = "body"
local fx = {}
for i = 1, #job.fx do
  local l = spr:newLayer()
  l.name = "fx." .. job.fx[i]:gsub("^fx_", "")
  fx[job.fx[i]] = l
end

for i = 2, #job.frames do spr:newEmptyFrame() end
for i = 1, #job.frames do
  local fr = job.frames[i]
  spr.frames[i].duration = fr.ms / 1000
  spr:newCel(body, i, Image { fromFile = fr.body }, Point(0, 0))
  for slot, layer in pairs(fx) do
    local p = fr.fx[slot]
    if p then spr:newCel(layer, i, Image { fromFile = p }, Point(0, 0)) end
  end
end
for i = 1, #job.tags do
  local t = job.tags[i]
  local tag = spr:newTag(t.from, t.to)
  tag.name = t.name
end
spr:saveAs(job.file)
