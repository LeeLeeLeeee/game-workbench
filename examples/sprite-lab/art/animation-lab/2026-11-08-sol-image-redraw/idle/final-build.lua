-- Pixel-level source-key cleanup and transitions in full-color editable Aseprite cels.
local f=assert(io.open(app.params.job,'r'));local job=json.decode(f:read('*a'));f:close()
local source=app.open(job.source)
assert(source.colorMode==ColorMode.RGB and #source.frames==4)
local images={}
for i=1,4 do
 local cel=source.layers[1]:cel(i)
 assert(cel.position.x==0 and cel.position.y==0)
 images[i]=cel.image:clone()
end
local palette=source.palettes[1]
local s=Sprite(96,84,ColorMode.RGB);s.layers[1].name='art.source-redraw';s:setPalette(palette)
for i,frame in ipairs(job.frames) do
 if i>1 then s:newEmptyFrame() end
 local im=images[frame.baseKey]:clone()
 for _,e in ipairs(frame.edits) do
  local c=im:getPixel(e.x,e.y);local p=app.pixelColor
  assert(p.rgbaR(c)==e.before[1] and p.rgbaG(c)==e.before[2] and p.rgbaB(c)==e.before[3] and p.rgbaA(c)==e.before[4])
  im:drawPixel(e.x,e.y,p.rgba(e.after[1],e.after[2],e.after[3],e.after[4]))
 end
 s:newCel(s.layers[1],i,im,Point(0,0));s.frames[i].duration=frame.durationMs/1000
end
s:saveAs(job.output)
