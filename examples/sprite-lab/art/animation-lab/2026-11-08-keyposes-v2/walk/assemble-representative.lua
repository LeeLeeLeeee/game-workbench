local root=app.params['root']
local names={'tail','far-leg','torso-and-arms','near-leg','waist-fur'}
local sprite=Sprite(96,84,ColorMode.RGB)
for i,name in ipairs(names) do
  local layer=i==1 and sprite.layers[1] or sprite:newLayer()
  layer.name=name
  local img=Image{fromFile=root..'/keypose-layers/f3/'..name..'.png'}
  sprite:newCel(layer,1,img,Point(0,0))
end
sprite.frames[1].duration=0.1
sprite:saveAs(root..'/representative-f3.aseprite')
