local file = assert(io.open(app.params['edits'], 'r'))
local edits = json.decode(file:read('a'))
file:close()
local spr = app.open(app.params['input'])
local render = spr.layers[1]
render.name = 'rig render - trimmed'
local layer = spr:newLayer()
layer.name = 'pixel cleanup'
local clear = app.pixelColor.rgba(0, 0, 0, 0)
for _, frame in ipairs(edits.frames) do
  local n = frame.frame + 1
  local cel = assert(render:cel(n))
  local img = cel.image
  local overlay = Image(spr.width, spr.height, ColorMode.RGB)
  for _, point in ipairs(frame.erase) do
    img:drawPixel(point[1] - cel.position.x, point[2] - cel.position.y, clear)
  end
  for _, point in ipairs(frame.paint) do
    local h = point[3]
    local color = app.pixelColor.rgba(tonumber(h:sub(2,3),16), tonumber(h:sub(4,5),16), tonumber(h:sub(6,7),16), 255)
    overlay:drawPixel(point[1], point[2], color)
  end
  spr:newCel(layer, n, overlay, Point(0, 0))
  spr.frames[n].duration = 0.1
end
local tag = spr:newTag(1, 8)
tag.name = 'walk'
spr:saveAs(app.params['output'])
