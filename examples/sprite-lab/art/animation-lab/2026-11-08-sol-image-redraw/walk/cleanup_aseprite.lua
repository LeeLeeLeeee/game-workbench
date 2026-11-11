-- Source raster reductions are imported in RGB. All listed cleanup edits occur in actual cels.
local root=app.params['root']
local function read(name)
 local f=assert(io.open(root..'/'..name,'r'));local r=json.decode(f:read('a'));f:close();return r
end
local function color(q)return app.pixelColor.rgba(q[1],q[2],q[3],q[4]) end
local job=read(app.params['job'])
local spr=Sprite(96,84,ColorMode.RGB)
spr.layers[1].name='art.source-redraw'
local pal=Palette(12);pal:setColor(0,Color{r=0,g=0,b=0,a=0})
for i,h in ipairs(job.palette) do pal:setColor(i,Color{r=tonumber(h:sub(2,3),16),g=tonumber(h:sub(4,5),16),b=tonumber(h:sub(6,7),16),a=255}) end
spr:setPalette(pal)
for i,f in ipairs(job.frames) do
 if i>1 then spr:newEmptyFrame() end
 local img=Image{fromFile=root..'/'..f.underlay}
 local cel=spr:newCel(spr.layers[1],i,img,Point(0,0))
 spr.frames[i].duration=.2
 local patch=read(f.cleanup)
 for _,p in ipairs(patch.changes) do
  local old=cel.image:getPixel(p.x,p.y)
  assert(old==color(p.before),'pixel precondition '..p.x..','..p.y)
  cel.image:drawPixel(p.x,p.y,color(p.after))
 end
end
spr:saveAs(root..'/'..job.output)
