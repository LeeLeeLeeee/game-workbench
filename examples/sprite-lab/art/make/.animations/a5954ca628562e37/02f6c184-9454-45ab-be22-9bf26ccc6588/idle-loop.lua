local f = assert(io.open(app.params['in'], 'r'))
local job = json.decode(f:read('a')); f:close()
local spr = app.open(job.file)
local source = {}
for n = 1, #spr.frames do source[n] = spr.layers[1]:cel(n).image:clone() end
local order = { 1, 2, 3, 3, 2, 1 }
local edits = {}
for n = 1, #spr.frames do
  local cel = spr.layers[1]:cel(n)
  local before = source[n]
  local after = source[order[n]]
  for y = 0, spr.height - 1 do
    for x = 0, spr.width - 1 do
      local a, b = before:getPixel(x, y), after:getPixel(x, y)
      if a ~= b then edits[#edits + 1] = {frame=n,x=x,y=y,beforeRGBA=a,afterRGBA=b,reason='Use three consistent breathing keys forward/backward; remove second-half contour boiling and close the idle loop.'} end
    end
  end
  cel.image = after:clone()
end
spr:saveAs(job.file)
local out = assert(io.open(job.log, 'w'))
out:write(json.encode({version=1,order=order,encoding='Aseprite RGBA uint32, least significant byte R',edits=edits}));out:close()
