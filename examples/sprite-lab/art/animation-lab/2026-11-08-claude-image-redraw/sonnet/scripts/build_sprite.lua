-- build_sprite.lua: logical-pixel PNG frames -> editable RGB .aseprite (one full-canvas cel per frame, one layer).
-- Run:  aseprite -b --script-param in=<job.json> --script build_sprite.lua
-- job.json {file, canvas:[w,h], palette:[hex], layer, frames:[{png, duration_ms}], tags:[{name, from, to}]}
local f = assert(io.open(app.params["in"], "r"))
local job = json.decode(f:read("a"))
f:close()

local spr = Sprite(job.canvas[1], job.canvas[2], ColorMode.RGB)

-- palette: entry 0 transparent (project convention), entries 1..n = the source-derived colours
local pal = Palette(#job.palette + 1)
pal:setColor(0, Color { r = 0, g = 0, b = 0, a = 0 })
for i = 1, #job.palette do
  local h = job.palette[i]
  pal:setColor(i, Color { r = tonumber(h:sub(2, 3), 16), g = tonumber(h:sub(4, 5), 16), b = tonumber(h:sub(6, 7), 16) })
end
spr:setPalette(pal)

local layer = spr.layers[1]
layer.name = job.layer
for i, fr in ipairs(job.frames) do
  if i > 1 then spr:newEmptyFrame() end
  spr.frames[i].duration = fr.duration_ms / 1000
  local img = Image { fromFile = fr.png }
  assert(img.width == job.canvas[1] and img.height == job.canvas[2], "frame size mismatch: " .. fr.png)
  spr:newCel(layer, i, img, Point(0, 0))
end

for _, t in ipairs(job.tags or {}) do
  local tag = spr:newTag(t.from, t.to)
  tag.name = t.name
end

spr:saveAs(job.file)
print("saved " .. job.file .. " frames=" .. #spr.frames)
