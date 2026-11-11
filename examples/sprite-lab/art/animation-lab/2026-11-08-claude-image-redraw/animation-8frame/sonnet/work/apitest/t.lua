local spr = app.sprite
print("frames", #spr.frames, "layers", #spr.layers, "tags", #spr.tags)
local layer = spr.layers[1]
for i, c in ipairs(layer.cels) do print("cel", i, c.frameNumber, c.position.x, c.position.y, c.image.width, c.image.height) end
local nf = spr:newFrame(2)
print("newFrame returned frameNumber", nf.frameNumber, "total", #spr.frames)
for i, fr in ipairs(spr.frames) do print(i, fr.frameNumber, fr.duration) end
local c = layer:cel(3)
print("cel3 exists", c ~= nil, c and c.image.width)
for _, t in ipairs(spr.tags) do print("tag", t.name, t.fromFrame.frameNumber, t.toFrame.frameNumber) end
print("colorMode RGB", spr.colorMode == ColorMode.RGB, "palette entries", #spr.palettes[1])
