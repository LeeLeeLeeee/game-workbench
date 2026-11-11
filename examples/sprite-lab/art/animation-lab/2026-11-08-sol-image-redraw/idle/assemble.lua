-- Assemble the cleaned editable Aseprite cels, without deforming or rasterizing layers.
local f=assert(io.open(app.params['job'],'r'))
local job=json.decode(f:read('*a'));f:close()
local images={}
for i,path in ipairs(job.inputs) do
 local source=app.open(path)
 assert(source.colorMode==ColorMode.RGB and source.width==96 and source.height==84)
 local cel=source.cels[1]
 images[i]={image=cel.image:clone(),position=Point(cel.position.x,cel.position.y)}
 source:close()
end
local sprite=Sprite(96,84,ColorMode.RGB)
sprite.layers[1].name='art.source-redraw'
local palette=Palette(#job.palette)
for i,h in ipairs(job.palette) do palette:setColor(i-1,Color{r=tonumber(h:sub(2,3),16),g=tonumber(h:sub(4,5),16),b=tonumber(h:sub(6,7),16),a=255}) end
sprite:setPalette(palette)
for i,cel in ipairs(images) do
 if i>1 then sprite:newEmptyFrame() end
 sprite.frames[i].duration=.140
 sprite:newCel(sprite.layers[1],i,cel.image,cel.position)
end
sprite:saveAs(job.output)
