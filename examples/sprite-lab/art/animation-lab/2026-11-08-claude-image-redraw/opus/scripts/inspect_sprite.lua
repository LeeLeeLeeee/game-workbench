-- inspect_sprite.lua: open a saved .aseprite and print its structure (read-only, nothing is saved).
-- usage: aseprite -b <file.aseprite> --script scripts/inspect_sprite.lua
local spr = app.activeSprite
local modes = { [ColorMode.RGB] = "RGB", [ColorMode.INDEXED] = "INDEXED", [ColorMode.GRAY] = "GRAY" }
print(string.format("file=%s size=%dx%d mode=%s frames=%d layers=%d tags=%d palette=%d",
  spr.filename, spr.width, spr.height, modes[spr.colorMode] or "?", #spr.frames, #spr.layers, #spr.tags, #spr.palettes[1]))
for i, f in ipairs(spr.frames) do
  local cel = spr.layers[1]:cel(i)
  print(string.format("  frame %d duration=%.3fs cel=%s", i - 1, f.duration,
    cel and string.format("%dx%d@(%d,%d)", cel.image.width, cel.image.height, cel.position.x, cel.position.y) or "none"))
end
for _, l in ipairs(spr.layers) do print("  layer " .. l.name .. " visible=" .. tostring(l.isVisible)) end
for _, t in ipairs(spr.tags) do print(string.format("  tag %s frames %d-%d", t.name, t.fromFrame.frameNumber - 1, t.toFrame.frameNumber - 1)) end
