-- Assemble the reviewed key poses and the four independently drawn inbetweens.
local root = assert(app.params['root'])
local spr = Sprite(96, 84, ColorMode.RGB)
local palette = {
  '1e171e', '61453b', '3e2c29', '876552', '4e3545', '81515d',
  'b39778', 'b07e83', 'f0e3bd', '6a372c', 'd8b554'
}
local pal = Palette(#palette + 1)
pal:setColor(0, Color {r=0, g=0, b=0, a=0})
for i, hex in ipairs(palette) do
  pal:setColor(i, Color {r=tonumber(hex:sub(1,2),16),
                         g=tonumber(hex:sub(3,4),16),
                         b=tonumber(hex:sub(5,6),16)})
end
spr:setPalette(pal)
for i = 2, 8 do spr:newEmptyFrame() end
local names = {'tail', 'far-leg', 'torso', 'far-arm', 'near-leg', 'waist-fur', 'near-forearm'}
for i, name in ipairs(names) do
  local layer = i == 1 and spr.layers[1] or spr:newLayer()
  layer.name = name
  for f = 1, 8 do
    local source = f % 2 == 1 and 'keypose-layers' or 'inbetween-layers'
    local path = root .. '/' .. source .. '/f' .. f .. '/' .. name .. '.png'
    spr:newCel(layer, f, Image { fromFile = path }, Point(0, 0))
  end
end
for f = 1, 8 do
  spr.frames[f].duration = 0.1
  local tag = spr:newTag(f, f)
  tag.name = 'f' .. f
end
spr:saveAs(root .. '/draft-layered.aseprite')
