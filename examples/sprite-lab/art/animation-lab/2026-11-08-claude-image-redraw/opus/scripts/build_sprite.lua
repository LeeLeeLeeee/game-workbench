-- build_sprite.lua: frame PNGs -> one editable RGB .aseprite (one "body" layer, one full RGBA cel per frame),
-- per-frame durations, one tag, the source-derived palette, then recorded pixel corrections.
-- usage: aseprite -b --script-param in=<job.json> --script build_sprite.lua
-- job.json {file, canvas [w,h], palette [hex], frames [{png, duration_ms}], tag, corrections [
--   {frame (0-based), x, y, before [r,g,b,a], after [r,g,b,a], reason}], log}
-- A correction whose "before" does not match the pixel in the built cel aborts the build (nothing is saved).
local f = assert(io.open(app.params["in"], "r"))
local job = json.decode(f:read("a"))
f:close()

local spr = Sprite(job.canvas[1], job.canvas[2], ColorMode.RGB)
local pal = Palette(#job.palette + 1)
pal:setColor(0, Color { r = 0, g = 0, b = 0, a = 0 })
for i = 1, #job.palette do
  local h = job.palette[i]
  pal:setColor(i, Color { r = tonumber(h:sub(2, 3), 16), g = tonumber(h:sub(4, 5), 16), b = tonumber(h:sub(6, 7), 16) })
end
spr:setPalette(pal)

local layer = spr.layers[1]
layer.name = "body"
for i = 1, #job.frames do
  if i > 1 then spr:newEmptyFrame() end
  spr.frames[i].duration = job.frames[i].duration_ms / 1000
  spr:newCel(layer, i, Image { fromFile = job.frames[i].png }, Point(0, 0))
end
local tag = spr:newTag(1, #job.frames)
tag.name = job.tag

local pc = app.pixelColor
local out = {}
for _, c in ipairs(job.corrections or {}) do
  local fr = c.frame + 1
  local cel = layer:cel(fr)
  -- expand the cel to the full canvas so a correction can also add pixels outside the trimmed bounds
  local full = Image(spr.width, spr.height, ColorMode.RGB)
  if cel then full:drawImage(cel.image, cel.position) end
  local v = full:getPixel(c.x, c.y)
  local now = { pc.rgbaR(v), pc.rgbaG(v), pc.rgbaB(v), pc.rgbaA(v) }
  if now[4] == 0 then now = { 0, 0, 0, 0 } end
  for k = 1, 4 do
    if now[k] ~= c.before[k] then
      error(string.format("correction frame %d (%d,%d): before mismatch, found %d,%d,%d,%d",
        c.frame, c.x, c.y, now[1], now[2], now[3], now[4]))
    end
  end
  full:drawPixel(c.x, c.y, pc.rgba(c.after[1], c.after[2], c.after[3], c.after[4]))
  if cel then
    cel.image = full
    cel.position = Point(0, 0)
  else
    spr:newCel(layer, fr, full, Point(0, 0))
  end
  out[#out + 1] = string.format("frame %d (%d,%d) %d,%d,%d,%d -> %d,%d,%d,%d : %s", c.frame, c.x, c.y,
    now[1], now[2], now[3], now[4], c.after[1], c.after[2], c.after[3], c.after[4], c.reason)
end

spr:saveAs(job.file)
if job.log then
  local lf = assert(io.open(job.log, "w"))
  lf:write("saved " .. job.file .. "\n")
  lf:write(string.format("canvas %dx%d frames %d tag %s\n", spr.width, spr.height, #spr.frames, tag.name))
  for i = 1, #spr.frames do
    lf:write(string.format("frame %d duration %.3f s\n", i - 1, spr.frames[i].duration))
  end
  lf:write("corrections applied: " .. #out .. "\n")
  for _, line in ipairs(out) do lf:write(line .. "\n") end
  lf:close()
end
