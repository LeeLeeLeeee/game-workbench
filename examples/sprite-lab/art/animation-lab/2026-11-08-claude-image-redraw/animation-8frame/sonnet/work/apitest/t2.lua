local spr = app.sprite
local layer = spr.layers[1]
local cel = layer:cel(1)
local img = cel.image
local before = img:getPixel(60, 40)
print("before a=", app.pixelColor.rgbaA(before), "r=", app.pixelColor.rgbaR(before))
img:drawPixel(60, 40, app.pixelColor.rgba(0, 0, 0, 0))
local after = img:getPixel(60, 40)
print("after drawPixel(transparent) a=", app.pixelColor.rgbaA(after), "r=", app.pixelColor.rgbaR(after))
img:drawPixel(60, 40, app.pixelColor.rgba(10, 20, 30, 255))
local a2 = img:getPixel(60, 40)
print("after drawPixel(opaque) rgba=", app.pixelColor.rgbaR(a2), app.pixelColor.rgbaG(a2), app.pixelColor.rgbaB(a2), app.pixelColor.rgbaA(a2))
-- cel.image assignment test
local keep = Image(layer:cel(2).image)
cel.image = keep
print("cel image replaced ok, size", cel.image.width, cel.image.height, "tags", #spr.tags)
local ok = pcall(function() spr.tags[1].repeats = 1 end)
print("repeats settable", ok)
