local root=app.params['root']
local function read(f)local h=assert(io.open(root..'/'..f,'r'));local v=json.decode(h:read('a'));h:close();return v end
local function rgba(c)return app.pixelColor.rgba(c[1],c[2],c[3],c[4])end
local key=app.open(root..'/keyposes.aseprite')
local spr=Sprite(96,84,ColorMode.RGB);spr.layers[1].name='art.source-redraw';spr:setPalette(key.palettes[1])
for n=1,8 do
 if n>1 then spr:newEmptyFrame() end
 local img
 if n%2==1 then
  img=Image(96,84,ColorMode.RGB)
  local cel=key.layers[1]:cel((n+1)//2)
  img:drawImage(cel.image,cel.position)
 else img=Image{fromFile=root..'/inbetween-'..n..'-underlay.png'} end
 local cel=spr:newCel(spr.layers[1],n,img,Point(0,0));spr.frames[n].duration=.1
 if n%2==0 then
  for _,p in ipairs(read('inbetween-'..n..'-cleanup.json').changes) do
   assert(cel.image:getPixel(p.x,p.y)==rgba(p.before),'before pixel mismatch')
   cel.image:drawPixel(p.x,p.y,rgba(p.after))
  end
 end
 for _,p in ipairs(read('final-corrections.json').changes) do
  if p.frame==n then
   assert(cel.image:getPixel(p.x,p.y)==rgba(p.before),'final correction before mismatch')
   cel.image:drawPixel(p.x,p.y,rgba(p.after))
  end
 end
end
spr:newTag(1,8).name='walk'
spr:saveAs(root..'/draft.aseprite')
