local f = assert(io.open(app.params['in'], 'r'))
local job = json.decode(f:read('a')); f:close()
local spr = app.open(job.input or job.file)
local ref = Image { fromFile = job.reference }
local edits = {}
for n = 1, #spr.frames do
  local cel = spr.layers[1]:cel(n)
  local image = Image(spr.width, spr.height, ColorMode.RGB)
  local wholeReference = job.motion == 'attack' and (n == 1 or n == #spr.frames)
  for y = 0, spr.height - 1 do
    for x = 0, spr.width - 1 do
      local cx, cy = x - cel.position.x, y - cel.position.y
      local before = 0
      if cx >= 0 and cy >= 0 and cx < cel.image.width and cy < cel.image.height then
        before = cel.image:getPixel(cx, cy)
      end
      local after = before
      local reason = nil
      if wholeReference then
        after = ref:getPixel(x, y)
        reason = 'Return attack start/recovery to the exact registered ready pose.'
      elseif job.motion == 'idle' and ((y <= job.headEnd and x >= job.headStartX and x <= job.headEndX) or y >= job.legsStart) then
        after = ref:getPixel(x, y)
        reason = 'Keep idle face identity and planted legs fixed while retaining generated torso breathing and hand movement.'
      end
      image:drawPixel(x, y, after)
      if before ~= after then
        edits[#edits + 1] = { frame = n, x = x, y = y, beforeRGBA = before, afterRGBA = after, reason = reason }
      end
    end
  end
  cel.image = image
  cel.position = Point(0, 0)
  spr.frames[n].duration = job.durations[n] / 1000
end
local tag = spr:newTag(1, #spr.frames)
tag.name = job.motion
spr:saveAs(job.file)
local out = assert(io.open(job.log, 'w'))
out:write(json.encode({ version = 1, encoding = 'Aseprite RGBA uint32, least significant byte R', durations = job.durations, edits = edits }))
out:close()
