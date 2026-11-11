local spr = app.open(app.params.file)
local arm
for _, l in ipairs(spr.layers) do if l.name == "arm" then arm = l end end
local ts = arm.tileset
print("tiles before", #ts)
local src = ts:tile(1)
local t = spr:newTile(ts)
t.image = src.image:clone()
t.properties.variant = "down_copy"
print("tiles after newTile copy", #ts, "new index", t.index)
-- swap frame 4 to new tile by rewriting the 1x1 tilemap image
local c = arm:cel(4)
local img = c.image:clone()
img:drawPixel(0, 0, math.tointeger(2.0))
c.image = img
print("f4 tile now", app.pixelColor.tileI(arm:cel(4).image:getPixel(0,0)), "pos", c.position.x, c.position.y)
spr:saveAs(app.params.out)
local s2 = app.open(app.params.out)
for _, l in ipairs(s2.layers) do if l.name == "arm" then arm = l end end
print("reopen tiles", #arm.tileset, "t2 variant", arm.tileset:tile(2).properties.variant, "f4 tile", app.pixelColor.tileI(arm:cel(4).image:getPixel(0,0)), "f4 pos", arm:cel(4).position.x, arm:cel(4).position.y)
-- now edit tile 2 only, check tile 1 unaffected
local t2 = arm.tileset:tile(2)
local im2 = t2.image:clone(); im2:drawPixel(0,0,5); t2.image = im2
print("t1 px00", arm.tileset:tile(1).image:getPixel(0,0), "t2 px00", arm.tileset:tile(2).image:getPixel(0,0))
