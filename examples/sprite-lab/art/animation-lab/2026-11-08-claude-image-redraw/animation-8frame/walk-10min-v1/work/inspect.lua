local spr = app.sprite
print("size", spr.width, spr.height, "mode", spr.colorMode, "layers", #spr.layers, "frames", #spr.frames, "tags", #spr.tags)
for i, l in ipairs(spr.layers) do print("layer", i, l.name, l.isVisible, l.isEditable) end
for i, fr in ipairs(spr.frames) do
  local s = string.format("f%d dur=%.3f", i, fr.duration)
  for _, l in ipairs(spr.layers) do
    local c = l:cel(i)
    if c then s = s .. string.format(" [%s pos=%d,%d img=%dx%d]", l.name, c.position.x, c.position.y, c.image.width, c.image.height) end
  end
  print(s)
end
for _, t in ipairs(spr.tags) do print("tag", t.name, t.fromFrame.frameNumber, t.toFrame.frameNumber, t.aniDir) end
