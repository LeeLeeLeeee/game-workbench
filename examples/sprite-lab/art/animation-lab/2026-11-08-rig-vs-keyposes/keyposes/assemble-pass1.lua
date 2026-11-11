-- Construct the actual layered sprite and make the first local pixel pass.
-- All edits are scripted Aseprite pixels; no manual UI painting is claimed.
local root = app.params['root']
local path = root .. '/walk/draft.aseprite'
local spr = app.open(path)
local initial = spr.layers[1]
local layerNames = {'tail','far-leg','torso','far-wrist','near-leg','cloth','near-wrist'}
local bob = {0,1,0,-1,0,1,0,-1}
local lag = {0,0,-1,-1,0,0,1,1}
local transparent = app.pixelColor.rgba(0,0,0,0)
local base = Image{fromFile=root .. '/../shared/base.png'}
local changes = {}

for _, name in ipairs(layerNames) do
  local layer = spr:newLayer()
  layer.name = name
  for f = 1, 8 do
    local index = f-1
    local dir = root .. '/working/' .. string.format('%02d',index)
    if (index == 2 and name == 'far-leg') or (index == 6 and name == 'near-leg') then
      dir = root .. '/pass1/' .. string.format('%02d',index)
    end
    local img = Image{fromFile=dir .. '/' .. name .. '.png'}
    local before = Image(img)
    if name == 'tail' then
      -- These isolated four pixels are a Base leg selection, not tail fur.
      for _, p in ipairs({{42,67},{43,67},{44,66},{44,67}}) do
        img:drawPixel(p[1],p[2]+bob[f],transparent)
      end
      -- A one-pixel delayed movement affects only the distal tip; root stays anchored.
      if lag[f] ~= 0 then
        local old = Image(img)
        for y=54,68 do
          for x=0,29 do img:drawPixel(x,y,transparent) end
        end
        for y=54,68 do
          for x=0,29 do
            local px=old:getPixel(x,y)
            if app.pixelColor.rgbaA(px)>0 then img:drawPixel(x,y+lag[f],px) end
          end
        end
      end
    end
    if name == 'near-wrist' and (index == 5 or index == 6) then
      -- Restore the seam column from the locked Base while preserving the
      -- separately displaced hand. This joins wrist and forearm pixel-for-pixel.
      for y=43,54 do
        local px=base:getPixel(70,y)
        if app.pixelColor.rgbaA(px)>0 then img:drawPixel(70,y+bob[f],px) end
      end
    end
    local edits=0
    for y=0,83 do for x=0,95 do
      if before:getPixel(x,y) ~= img:getPixel(x,y) then edits=edits+1 end
    end end
    if edits>0 then table.insert(changes,string.format('{"frame":%d,"layer":"%s","changedPixels":%d}',index,name,edits)) end
    spr:newCel(layer,f,img,Point(0,0))
  end
end
spr:deleteLayer(initial)
for f=1,8 do spr.frames[f].duration=0.1 end
local tag=spr:newTag(1,8)
tag.name='walk'
spr:saveAs(path)
local out=assert(io.open(root .. '/pass1-edits.json','w'))
out:write('{"asepritePixelEdits":[' .. table.concat(changes,',') .. '],"redrawnPassingLegFrames":[2,6]}\n')
out:close()
