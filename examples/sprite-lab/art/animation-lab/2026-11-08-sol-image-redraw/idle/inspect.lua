local sprite=app.open(app.params['input'])
assert(sprite.colorMode==ColorMode.RGB and #sprite.frames==4 and #sprite.layers==1 and #sprite.cels==4)
local audit={width=sprite.width,height=sprite.height,colorMode='RGB',layer=sprite.layers[1].name,frames={}}
for i,frame in ipairs(sprite.frames) do
 local cel=assert(sprite.layers[1]:cel(i))
 audit.frames[i]={indexOneBased=i,durationMs=math.floor(frame.duration*1000+.5),imageWidth=cel.image.width,imageHeight=cel.image.height,position={cel.position.x,cel.position.y}}
end
local f=assert(io.open(app.params['output'],'w'));f:write(json.encode(audit));f:close()
