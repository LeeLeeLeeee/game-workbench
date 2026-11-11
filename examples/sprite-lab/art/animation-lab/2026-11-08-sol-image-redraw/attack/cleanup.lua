-- Exact raster underlay -> editable RGB cels -> recorded, local pixel cleanup.
-- No generated anatomy, polygons, limb transforms, or previous build scripts.
local f = assert(io.open(app.params['job'], 'r'))
local job = json.decode(f:read('a'))
f:close()
local spr = Sprite(96, 84, ColorMode.RGB)
spr.layers[1].name = 'art.source-redraw'
local palette = Palette(#job.palette + 1)
palette:setColor(0, Color{r=0,g=0,b=0,a=0})
for i,h in ipairs(job.palette) do
  palette:setColor(i, Color{r=tonumber(h:sub(2,3),16),g=tonumber(h:sub(4,5),16),b=tonumber(h:sub(6,7),16),a=255})
end
spr:setPalette(palette)
for i,frame in ipairs(job.frames) do
  if i > 1 then spr:newEmptyFrame() end
  local image = Image{fromFile=frame.underlay}
  for _,p in ipairs(frame.patches) do
    local before = image:getPixel(p.x,p.y)
    assert(app.pixelColor.rgbaR(before)==p.before[1] and
           app.pixelColor.rgbaG(before)==p.before[2] and
           app.pixelColor.rgbaB(before)==p.before[3] and
           app.pixelColor.rgbaA(before)==p.before[4], 'underlay changed')
    image:drawPixel(p.x,p.y,app.pixelColor.rgba(p.after[1],p.after[2],p.after[3],p.after[4]))
  end
  spr:newCel(spr.layers[1],i,image,Point(0,0))
  spr.frames[i].duration=frame.duration/1000
end
spr:saveAs(job.output)
