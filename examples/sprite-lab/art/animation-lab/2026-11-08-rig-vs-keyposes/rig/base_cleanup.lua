local spr = app.open(app.params['input'])
local render = spr.layers[1]
render.name = 'posed source parts'
local img = render:cel(1).image
local clear = app.pixelColor.rgba(0, 0, 0, 0)
-- Remove rotation artefacts from the far elbow's negative space.
for _, p in ipairs({{45,47},{46,47},{45,48},{46,48},{47,49}}) do img:drawPixel(p[1],p[2],clear) end
-- Trim the far edge of the near shoulder, where two source parts overlap.
for _, p in ipairs({{69,35},{70,36},{71,36},{71,37},{72,37},{71,38},{70,39}}) do img:drawPixel(p[1],p[2],clear) end
local layer=spr:newLayer(); layer.name='pixel cleanup'
local overlay=Image(spr.width,spr.height,ColorMode.RGB)
local outline=app.pixelColor.rgba(30,23,30,255)
for _,p in ipairs({{68,35},{69,36},{70,37},{70,38},{69,39}}) do overlay:drawPixel(p[1],p[2],outline) end
-- Restore two source pixels at the bottom of the face/neck overlap.
local brown=app.pixelColor.rgba(97,69,59,255)
overlay:drawPixel(61,33,brown);overlay:drawPixel(62,33,brown)
spr:newCel(layer,1,overlay,Point(0,0))
spr:saveAs(app.params['output'])
