-- rig_new.lua: create an empty indexed part rig (spec 5-4 rig_new).
-- in.json {file, args: {canvas, palette, layers: [{name, tile_size, props}], frames: [ms],
--          tags: [{name, from, to}], sprite_props}}
local L = dofile(app.params.lib)

L.run(function(input)
  local a = input.args
  local spr = Sprite(a.canvas[1], a.canvas[2], ColorMode.INDEXED)
  local pal = Palette(#a.palette)
  for i, hex in ipairs(a.palette) do pal:setColor(i - 1, L.color(hex)) end
  spr:setPalette(pal)
  spr.transparentColor = 0

  for i = 2, #a.frames do spr:newEmptyFrame() end
  for i, ms in ipairs(a.frames) do spr.frames[i].duration = ms / 1000 end

  local default = spr.layers[1]
  for _, d in ipairs(a.layers) do
    app.command.NewLayer { name = d.name, tilemap = true,
      gridBounds = Rectangle(0, 0, d.tile_size[1], d.tile_size[2]) }
    local l = app.layer
    if l.name ~= d.name or not l.isTilemap then L.fail("E_LUA", "tilemap layer not created: " .. d.name) end
    L.apply_props(l.properties("partspec"), d.props)
  end
  spr:deleteLayer(default)

  for _, t in ipairs(a.tags) do
    local tag = spr:newTag(t.from, t.to)
    tag.name = t.name
  end
  L.apply_props(spr.properties("partspec"), a.sprite_props)
  spr:saveAs(input.file)
  return { layers = #spr.layers, frames = #spr.frames }
end)
