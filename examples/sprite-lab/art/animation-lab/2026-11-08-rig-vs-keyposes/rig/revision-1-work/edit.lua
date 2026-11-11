local file = assert(io.open(app.params['edits'], 'r'))
local edits = json.decode(file:read('a'))
file:close()
local spr = app.open(app.params['input'])
local render = assert(spr.layers[1])
local cleanup = assert(spr.layers[2])
assert(render.name == 'rig render - trimmed' and cleanup.name == 'pixel cleanup')
local clear = app.pixelColor.rgba(0, 0, 0, 0)
for _, frame in ipairs(edits.frames) do
  local n = frame.frame + 1
  local renderCel = assert(render:cel(n))
  local cleanupCel = assert(cleanup:cel(n))
  for _, p in ipairs(frame.erase) do
    renderCel.image:drawPixel(p[1] - renderCel.position.x, p[2] - renderCel.position.y, clear)
    cleanupCel.image:drawPixel(p[1] - cleanupCel.position.x, p[2] - cleanupCel.position.y, clear)
  end
  for _, p in ipairs(frame.paint) do
    local h = p[3]
    local color = app.pixelColor.rgba(tonumber(h:sub(2,3),16), tonumber(h:sub(4,5),16), tonumber(h:sub(6,7),16), 255)
    cleanupCel.image:drawPixel(p[1] - cleanupCel.position.x, p[2] - cleanupCel.position.y, color)
  end
end
spr:saveAs(app.params['output'])
