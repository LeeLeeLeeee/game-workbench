-- readback.lua: independent read-back of a saved .aseprite through the Lua API (a different code path from the CLI exporter).
-- Run:  aseprite -b <file.aseprite> --script-param out=<dir> --script readback.lua
-- Writes <dir>/rb-00.png.. (flattened frames) and <dir>/rb.json {frames, width, height, colorMode, durations, tags, layers}
local out = app.params["out"]
local spr = app.sprite
assert(spr, "no sprite open")
local info = { width = spr.width, height = spr.height, frames = #spr.frames, durations = {}, tags = {}, layers = {},
               colorMode = (spr.colorMode == ColorMode.RGB) and "RGB" or "other" }
for i, fr in ipairs(spr.frames) do
  info.durations[i] = math.floor(fr.duration * 1000 + 0.5)
  local img = Image(spr.spec)
  img:clear()
  img:drawSprite(spr, i)
  img:saveAs(string.format("%s/rb-%02d.png", out, i - 1))
end
for _, t in ipairs(spr.tags) do
  info.tags[#info.tags + 1] = { name = t.name, from = t.fromFrame.frameNumber - 1, to = t.toFrame.frameNumber - 1 }
end
for _, l in ipairs(spr.layers) do
  info.layers[#info.layers + 1] = { name = l.name, visible = l.isVisible, cels = #l.cels }
end
local f = assert(io.open(out .. "/rb.json", "w"))
f:write(json.encode(info))
f:close()
print("readback ok frames=" .. #spr.frames)
