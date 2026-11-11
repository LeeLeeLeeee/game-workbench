-- Actual logical-pixel edits happen in this editable RGB Aseprite cel.
local f=assert(io.open(app.params['job'],'r'))
local job=json.decode(f:read('*a'));f:close()
local sprite=app.open(job.input)
assert(sprite.colorMode==ColorMode.RGB)
sprite.layers[1].name='art.source-redraw'
sprite.frames[1].duration=0.140
local pal=Palette(#job.palette)
for i,h in ipairs(job.palette) do pal:setColor(i-1,Color{r=tonumber(h:sub(2,3),16),g=tonumber(h:sub(4,5),16),b=tonumber(h:sub(6,7),16),a=255}) end
sprite:setPalette(pal)
local cel=sprite.cels[1]
local image=cel.image:clone()
local pc=app.pixelColor
app.transaction('Raster source pixel cleanup',function()
 for _,edit in ipairs(job.edits) do
  local x,y=edit.x-cel.position.x,edit.y-cel.position.y
  local old=image:getPixel(x,y)
  local b=edit.before
  assert(pc.rgbaR(old)==b[1] and pc.rgbaG(old)==b[2] and pc.rgbaB(old)==b[3] and pc.rgbaA(old)==b[4], 'Before pixel mismatch')
  local a=edit.after
  image:drawPixel(x,y,pc.rgba(a[1],a[2],a[3],a[4]))
 end
 cel.image=image
end)
sprite:saveAs(job.output)
app.command.SaveFileCopyAs{ui=false,filename=job.export}
