-- Assemble the separately redrawn pixel cels; no joint rig or transformed hands.
local root = assert(app.params['root'])
local names = {'tail','far_leg','far_arm','body','near_leg','near_arm'}
local durations = {0.12,0.11,0.16,0.06,0.09,0.14,0.13,0.15}
local sprite = Sprite(96,84,ColorMode.RGB)
local empty = sprite.layers[1]
for f=2,8 do sprite:newFrame() end
for _,name in ipairs(names) do
  local layer=sprite:newLayer()
  layer.name=name:gsub('_',' ')
  for f=1,8 do
    local file=root..'/work/phase2/'..string.format('%02d',f)..'/'..name..'.png'
    sprite:newCel(layer,f,Image{fromFile=file},Point(0,0))
  end
end
sprite:deleteLayer(empty)
for f=1,8 do sprite.frames[f].duration=durations[f] end
local tag=sprite:newTag(1,8)
tag.name='attack - single shot'
sprite:saveAs(root..'/phase2-layered.aseprite')
