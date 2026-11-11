-- Second Aseprite pass: replace four explicitly drawn legs and locally redraw
-- the raised heel / grouped toes on the two toe-off drawings.
local root=app.params['root']
local path=root .. '/walk/draft.aseprite'
local spr=app.open(path)
local transparent=app.pixelColor.rgba(0,0,0,0)
local outline=app.pixelColor.rgba(30,23,30,255)
local dark=app.pixelColor.rgba(62,44,41,255)
local mid=app.pixelColor.rgba(97,69,59,255)
local cream=app.pixelColor.rgba(240,227,189,255)
local edits={}

local function findLayer(name)
  for _,layer in ipairs(spr.layers) do if layer.name==name then return layer end end
  error('missing layer ' .. name)
end
local function fullCel(layer,frame)
  local cel=layer:cel(frame)
  local img=Image(96,84,ColorMode.RGB)
  img:drawImage(cel.image,cel.position)
  return img
end
local function replace(layer,frame,img,label)
  local old=fullCel(layer,frame)
  local n=0
  for y=0,83 do for x=0,95 do if old:getPixel(x,y)~=img:getPixel(x,y) then n=n+1 end end end
  spr:deleteCel(layer:cel(frame))
  spr:newCel(layer,frame,img,Point(0,0))
  table.insert(edits,string.format('{"frame":%d,"layer":"%s","purpose":"%s","changedPixels":%d}',frame-1,layer.name,label,n))
end

for _,job in ipairs({{2,'far-leg'},{6,'near-leg'},{3,'far-leg'},{7,'near-leg'}}) do
  local frame=job[1]
  local layer=findLayer(job[2])
  local img=Image{fromFile=root .. '/pass2/' .. string.format('%02d',frame) .. '/' .. job[2] .. '.png'}
  replace(layer,frame+1,img,'passing or advancing silhouette')
end

for _,job in ipairs({{3,'near-leg'},{7,'far-leg'}}) do
  local frame=job[1]
  local layer=findLayer(job[2])
  local img=fullCel(layer,frame+1)
  for y=76,82 do for x=38,59 do img:drawPixel(x,y,transparent) end end
  local fur=job[2]=='near-leg' and mid or dark
  local rows={
    {76,40,'OdddO'},
    {77,40,'OdmmO'},
    {78,40,'OdmmmO'},
    {79,41,'OmmmmO'},
    {80,42,'OmmmmmmOO'},
    {81,44,'OmmmmmOCOCOCO'},
    {82,47,'OOOOOOOOOO'},
  }
  local colors={O=outline,d=dark,m=fur,C=cream}
  for _,row in ipairs(rows) do
    for i=1,#row[3] do img:drawPixel(row[2]+i-1,row[1],colors[row[3]:sub(i,i)]) end
  end
  replace(layer,frame+1,img,'raised heel and grouped claws')
end
spr:saveAs(path)
local out=assert(io.open(root .. '/pass2-edits.json','w'))
out:write('{"asepritePixelEdits":[' .. table.concat(edits,',') .. ']}\n')
out:close()
