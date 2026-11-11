-- Builds art/knight.aseprite from the pipeline frames (art/aseprite/frames/<motion>.png).
--
--   aseprite -b --script art/aseprite/build_knight.lua                          (from examples/sprite-lab)
--   aseprite -b --script-param force=1 --script art/aseprite/build_knight.lua   (overwrite = hand edits lost)
--
-- One sprite of frameWidth x frameHeight (knight/asset.json), RGB color mode, one layer
-- "knight", frames idle (4) + walk (8) + attack (6) with tags idle / walk / attack, frame durations
-- round(1000 / fps) ms from .workbench/judgments.json, palettes/sprite-lab.gpl loaded as the palette.
-- RGB, not indexed: in indexed mode palette index 0 is the transparent color, which would turn the
-- #14121a outline (index 0 of the .gpl) transparent.
-- Refuses to overwrite an existing knight.aseprite unless force=1: after hand edits, run only export.sh.

local here = app.fs.filePath(debug.getinfo(1, "S").source:sub(2))
local art = app.fs.normalizePath(app.fs.joinPath(here, ".."))
local game = app.fs.normalizePath(app.fs.joinPath(art, ".."))
local out = app.fs.joinPath(art, "knight.aseprite")
local MOTIONS = { "idle", "walk", "attack" }

local function readJson(path)
  local f = assert(io.open(path, "rb"), "cannot read " .. path)
  local text = f:read("a")
  f:close()
  return json.decode(text)
end

if app.fs.isFile(out) and app.params["force"] ~= "1" then
  error(out .. " exists and may hold hand edits; not overwritten. Run export.sh instead, or pass --script-param force=1")
end

local settings = readJson(app.fs.joinPath(game, ".workbench", "settings.json"))
local judgments = readJson(app.fs.joinPath(game, ".workbench", "judgments.json"))
local layouts = readJson(app.fs.joinPath(game, settings.characterDir, "knight", "asset.json")).motions
local fw, fh = layouts.idle.frameWidth, layouts.idle.frameHeight

local sprite = Sprite(fw, fh, ColorMode.RGB)
sprite:setPalette(Palette{ fromFile = app.fs.joinPath(game, settings.palette) })
local layer = sprite.layers[1]
layer.name = "knight"

-- All frames first, tags after: a frame added at the end of a tag would extend that tag.
local total = 0
for _, motion in ipairs(MOTIONS) do total = total + layouts[motion].frameCount end
for _ = 2, total do sprite:newEmptyFrame() end

local index = 1
for _, motion in ipairs(MOTIONS) do
  local layout = layouts[motion]
  assert(layout.frameWidth == fw and layout.frameHeight == fh, "knight Aseprite frames must share one canvas")
  local n = layout.frameCount
  local fps = judgments.fps["knight/" .. motion] or settings.defaultFps
  local src = Image{ fromFile = app.fs.joinPath(here, "frames", motion .. ".png") }
  assert(src.width == n * fw and src.height == fh,
         string.format("%s.png is %dx%d, expected %dx%d", motion, src.width, src.height, n * fw, fh))
  for i = 0, n - 1 do
    local img = Image(fw, fh, ColorMode.RGB)
    img:drawImage(src, Point(-i * fw, 0), 255, BlendMode.SRC)
    sprite:newCel(layer, index + i, img, Point(0, 0))
    sprite.frames[index + i].duration = math.floor(1000 / fps + 0.5) / 1000   -- whole ms, rounded
  end
  local tag = sprite:newTag(index, index + n - 1)
  tag.name = motion
  index = index + n
end

sprite:saveAs(out)
print(string.format("wrote %s (%d frames)", out, index - 1))
