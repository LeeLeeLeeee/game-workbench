-- indexed + tilemap + zIndex + tile props + json int coercion probe
local out = app.params.out
local spr = Sprite(16, 12, ColorMode.INDEXED)
local pal = Palette(4)
pal:setColor(0, Color{r=0,g=0,b=0,a=0})
pal:setColor(1, Color{r=20,g=18,b=26,a=255})
pal:setColor(2, Color{r=200,g=60,b=60,a=255})
pal:setColor(3, Color{r=60,g=60,b=200,a=255})
spr:setPalette(pal)
spr.transparentColor = 0
spr:newEmptyFrame()
local function mk(name, w, h)
  app.command.NewLayer{name=name, tilemap=true, gridBounds=Rectangle(0,0,w,h)}
  return app.layer
end
local torso = mk("torso", 6, 6)
local eye = mk("eye", 2, 2)
local function tile(layer, fill, variant)
  local ts = layer.tileset
  local t = spr:newTile(ts)
  local g = ts.grid.tileSize
  local img = Image(g.width, g.height, ColorMode.INDEXED)
  for y=0,g.height-1 do for x=0,g.width-1 do img:drawPixel(x,y,fill) end end
  t.image = img
  t.properties.variant = variant
  t.properties("partspec").ref = {x=1, y=g.height-1}
  return t.index
end
local tTorso = tile(torso, 3, "base")
local tEyeOpen = tile(eye, 2, "open")
local d = json.decode('{"tile": ' .. tEyeOpen .. ', "x": 6, "y": 5}')
local function place(layer, f, idx, x, y)
  local m = Image(1,1,ColorMode.TILEMAP)
  m:drawPixel(0,0, math.tointeger(idx))
  return spr:newCel(layer, f, m, Point(math.tointeger(x), math.tointeger(y)))
end
place(torso, 1, tTorso, 5, 4)
place(torso, 2, tTorso, 5, 5)
place(eye, 1, d.tile, d.x, d.y)
local c2 = place(eye, 2, d.tile, d.x, d.y + 1)
c2.zIndex = -1
c2.properties("partspec").note = "f2"
print("tile index type", math.type(d.tile), "coerced", math.tointeger(d.tile))
spr:saveAs(out .. "/p.aseprite")
