-- Assemble actual editable pixel layers; this is not a rig or transformed cutout animation.
local root = assert(app.params['root'])
local mode = app.params['mode'] or 'keyposes'
local names = {'tail','far_leg','far_arm','body','near_leg','near_arm'}
local frames = mode == 'impact' and {'impact'} or {'01_guard','03_coil','04_impact','06_recover'}
local sprite = Sprite(96,84,ColorMode.RGB)
local empty = sprite.layers[1]
for f=2,#frames do sprite:newFrame() end
for _,name in ipairs(names) do
  local layer=sprite:newLayer()
  layer.name=name:gsub('_',' ')
  for f,frame in ipairs(frames) do
    local image=Image{fromFile=root..'/work/'..frame..'/'..name..'.png'}
    sprite:newCel(layer,f,image,Point(0,0))
  end
end
sprite:deleteLayer(empty)
-- Keypose timings are provisional; final eight-frame timing is not yet authored.
local durations={0.12,0.18,0.06,0.14}
for f=1,#frames do sprite.frames[f].duration=mode == 'impact' and 0.06 or durations[f] end
local tag=sprite:newTag(1,#frames)
tag.name=mode == 'impact' and 'impact draft' or 'key poses - final 1 3 4 6'
sprite:saveAs(root..'/'..(mode == 'impact' and 'impact-first.aseprite' or 'keyposes.aseprite'))
