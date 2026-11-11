-- Probe (Aseprite 1.3.18.6): sprite:deleteTile does not renumber tilemap cels; cels that
-- pointed past the hole keep the old index. apply_ops.lua tile_remove shifts them itself.
-- Also: newEmptyFrame grows the tag before it, tag.fromFrame/toFrame take numbers,
-- properties x = nil deletes the key. aseprite -b --script-param out=o.json --script this.lua
local spr = Sprite(16, 12, ColorMode.INDEXED)
local pal = Palette(4)
pal:setColor(0, Color{r=0,g=0,b=0,a=0}); pal:setColor(1, Color{r=20,g=18,b=26,a=255})
pal:setColor(2, Color{r=200,g=60,b=60,a=255}); pal:setColor(3, Color{r=60,g=60,b=200,a=255})
spr:setPalette(pal); spr.transparentColor = 0
for i=1,3 do spr:newEmptyFrame() end
local base = spr.layers[1]
app.command.NewLayer{name="arm", tilemap=true, gridBounds=Rectangle(0,0,2,2)}
local arm = app.layer
spr:deleteLayer(base)
print("layers", #spr.layers, spr.layers[1].name, "ver", tostring(app.version))
local function tile(fill, v)
  local t = spr:newTile(arm.tileset)
  local img = Image(2,2,ColorMode.INDEXED)
  for y=0,1 do for x=0,1 do img:drawPixel(x,y,fill) end end
  t.image = img; t.properties.variant = v
  return t.index
end
local a, b, c = tile(1,"a"), tile(2,"b"), tile(3,"c")
print("tiles", a, b, c, "#ts", #arm.tileset)
local function place(f, idx, x, y)
  local m = Image(1,1,ColorMode.TILEMAP); m:drawPixel(0,0,idx)
  return spr:newCel(arm, f, m, Point(x,y))
end
place(1, a, 0, 0); place(2, c, 1, 1); place(3, c, 2, 2)
-- delete tile b (index 2)
local ok, err = pcall(function() spr:deleteTile(arm.tileset:tile(2)) end)
print("deleteTile", ok, err, "#ts", #arm.tileset)
for f=1,3 do local cel = arm:cel(f); print("f", f, "tile", app.pixelColor.tileI(cel.image:getPixel(0,0))) end
for i=1,#arm.tileset-1 do print("tile", i, arm.tileset:tile(i).properties.variant) end
-- tags
local t1 = spr:newTag(1,2); t1.name="idle"
local t2 = spr:newTag(3,4); t2.name="walk"
spr:newEmptyFrame(3)
local function tags() local r = {} for _, tg in ipairs(spr.tags) do r[#r+1] = tg.name .. " " .. tg.fromFrame.frameNumber .. "-" .. tg.toFrame.frameNumber end return table.concat(r, ", ") end
print("after insert", tags())
t1.toFrame = 2
t2.fromFrame = 3
print("after set", tags())
-- property delete
local tt = arm.tileset:tile(1)
tt.properties("partspec").ref = {x=1,y=0}
tt.properties("partspec").ref = nil
local n=0; for k,v in pairs(tt.properties("partspec")) do n=n+1 end
print("props after nil", n)
tt.properties.variant = nil
print("variant after nil", tt.properties.variant)
print("cel1 z", arm:cel(1).zIndex)
spr:deleteCel(arm:cel(1))
print("cel1 after delete", arm:cel(1))
local fo = io.open(app.params.out, "w"); fo:write(json.encode({a={}, b={1,2}, c={x=1}})); fo:close()
