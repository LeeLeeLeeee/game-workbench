local spr = app.open(app.params.file)
local eye = spr.layers[2]
local pc = app.pixelColor
local map = Image(1, 1, ColorMode.TILEMAP)
map:drawPixel(0, 0, pc.tile(1, pc.TILE_XFLIP))
local c = eye:cel(4); local pos = c.position; c.image = map; c.position = pos
print("f4 tile value index=" .. pc.tileI(c.image:getPixel(0,0)) .. " flags=" .. pc.tileF(c.image:getPixel(0,0)))
local out = Image(spr.spec); out:drawSprite(spr, 4)
local row = {} for x = 12, 19 do row[#row+1] = out:getPixel(x, 8) end
print("f1 eye row (unflipped, x14..17) vs f4 x-flipped row x12..19 = " .. table.concat(row, ""))
spr:saveAs(app.params.out)
