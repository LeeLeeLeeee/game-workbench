local s=app.open(app.params.input)
assert(s.colorMode==ColorMode.RGB and s.width==96 and s.height==84 and #s.frames==6 and #s.cels==6 and #s.layers==1)
local out={width=s.width,height=s.height,colorMode='RGB',editableArtLayer=s.layers[1].name,frames={}}
for i,f in ipairs(s.frames) do
 local c=assert(s.layers[1]:cel(i))
 assert(c.image.width==96 and c.image.height==84 and c.position.x==0 and c.position.y==0)
 out.frames[i]={index=i,durationMs=math.floor(f.duration*1000+.5),celBounds={0,0,96,84}}
end
local f=assert(io.open(app.params.output,'w'));f:write(json.encode(out));f:close()
