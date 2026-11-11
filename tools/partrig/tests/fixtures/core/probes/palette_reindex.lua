-- swap palette entries 2 and 3 and reindex tile images so pixels stay the same
local spr = app.open(app.params.file)
local map = {[0]=0, [1]=1, [2]=3, [3]=2}
local seen = 0
for _, l in ipairs(spr.layers) do
  if l.isTilemap then
    local ts = l.tileset
    for i=1,#ts-1 do
      local t = ts:tile(i)
      local img = t.image:clone()
      img.bytes = img.bytes:gsub(".", function(ch) return string.char(map[string.byte(ch)]) end)
      t.image = img
      seen = seen + 1
    end
  end
end
local old = spr.palettes[1]
local pal = Palette(#old)
for i=0,#old-1 do pal:setColor(map[i], old:getColor(i)) end
spr:setPalette(pal)
print("tiles remapped", seen)
spr:saveAs(app.params.out)
