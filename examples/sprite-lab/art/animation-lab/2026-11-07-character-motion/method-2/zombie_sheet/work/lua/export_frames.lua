-- export_frames.lua : open a .aseprite draft in batch mode, report its structure, and write one flattened PNG per frame.
-- params: draft=<path.aseprite> outdir=<dir> prefix=<name>
local draft  = app.params["draft"]
local outdir = app.params["outdir"]
local prefix = app.params["prefix"] or "f"
local spr = app.open(draft)
assert(spr, "cannot open " .. tostring(draft))
local mode = ({[ColorMode.RGB]="RGB", [ColorMode.INDEXED]="INDEXED", [ColorMode.GRAY]="GRAY"})[spr.colorMode] or "?"
local dur = {}
for i, fr in ipairs(spr.frames) do dur[#dur+1] = tostring(math.floor(fr.duration * 1000 + 0.5)) end
local layers = {}
for i, l in ipairs(spr.layers) do layers[#layers+1] = l.name .. (l.isVisible and "" or "(hidden)") end
print(string.format("INFO size=%dx%d mode=%s frames=%d layers=%s durations=%s palette=%d",
  spr.width, spr.height, mode, #spr.frames, table.concat(layers, ","), table.concat(dur, ","), #spr.palettes[1]))
for i, fr in ipairs(spr.frames) do
  local img = Image(spr.width, spr.height, ColorMode.RGB)
  img:drawSprite(spr, i)
  img:saveAs(string.format("%s/%s%d.png", outdir, prefix, i - 1))
end
