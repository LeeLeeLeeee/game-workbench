-- palette_reorder: put the palette in ramp order without changing how any pixel looks (spec 7-3).
-- in.json  {file, mode: "read"}                       -> {ok, mode, transparent, palette, used}
--          {file, mode: "apply", out, palette, map}   -> {ok, saved}
--   palette: new palette as "#rrggbbaa", index 0 transparent; map: [[old, new], ...]
--   used: {"<index>": {px, where: [{part, variant}]}} over tile pictures and image cels
-- Each distinct picture is rewritten once: the tiles of every tilemap layer and image cels by
-- image id (linked cels share one). Tilemap cels hold tile numbers and are left alone.
-- NOTICE: byte reindexing follows the colour-structure research (ramp_reorder.lua); JSON in/out
-- files instead of Lua source strings follow MalloyTheDev/aseprite-mcp (MIT).
local P = app.params
local function readJson(path)
  local f = assert(io.open(path, "r"))
  local t = json.decode(f:read("a"))
  f:close()
  return t
end
local function writeJson(path, t)
  local f = assert(io.open(path, "w"))
  f:write(json.encode(t))
  f:close()
end
local function int(v) return math.tointeger(v) or math.tointeger(math.floor(v)) end
local function hex(c) return string.format("#%02x%02x%02x%02x", c.red, c.green, c.blue, c.alpha) end
local function parse(h)
  h = h:gsub("^#", "")
  return Color{ r = tonumber(h:sub(1, 2), 16), g = tonumber(h:sub(3, 4), 16), b = tonumber(h:sub(5, 6), 16),
                a = (#h >= 8) and tonumber(h:sub(7, 8), 16) or 255 }
end

local args = readJson(P["in"])
local spr = assert(app.open(args.file), "cannot open sprite")
local function walk(layers, out)
  for _, l in ipairs(layers) do
    if l.isGroup then walk(l.layers, out) else out[#out + 1] = l end
  end
  return out
end
local layers = walk(spr.layers, {})

-- pictures: {image, set(img), part, variant}
local pics, nTilemap, seen = {}, 0, {}
for _, l in ipairs(layers) do
  if l.isTilemap then
    nTilemap = nTilemap + 1
    local ts = l.tileset
    for ti = 1, #ts - 1 do
      local t = ts:tile(ti)
      pics[#pics + 1] = { image = t.image, set = function(img) t.image = img end,
                          part = l.name, variant = t.properties.variant or ("#" .. ti) }
    end
  else
    for _, cel in ipairs(l.cels) do
      if not seen[cel.image.id] then
        seen[cel.image.id] = true
        pics[#pics + 1] = { image = cel.image, set = function(img) cel.image = img end, part = l.name }
      end
    end
  end
end
assert(#spr.tilesets == nTilemap, "tilesets shared between layers are not supported")
assert(spr.colorMode == ColorMode.INDEXED or args.mode == "read", "sprite is not indexed")

if args.mode == "read" then
  local pal = spr.palettes[1]
  local colors = {}
  for i = 0, #pal - 1 do colors[i + 1] = hex(pal:getColor(i)) end
  local used = {}
  if spr.colorMode == ColorMode.INDEXED then
    for _, pic in ipairs(pics) do
      local counts = {}
      local b = pic.image.bytes
      for i = 1, #b do
        local v = b:byte(i)
        counts[v] = (counts[v] or 0) + 1
      end
      for v, n in pairs(counts) do
        local k = tostring(v)
        used[k] = used[k] or { px = 0, where = {} }
        used[k].px = used[k].px + n
        used[k].where[#used[k].where + 1] = { part = pic.part, variant = pic.variant }
      end
    end
  end
  local mode = (spr.colorMode == ColorMode.INDEXED) and "indexed" or tostring(spr.colorMode)
  writeJson(P.out, { ok = true, mode = mode, transparent = spr.transparentColor, palette = colors, used = used })
  return
end

local map = {}
for _, pair in ipairs(args.map) do map[int(pair[1])] = int(pair[2]) end
map[spr.transparentColor] = 0
local function remap(img)
  local missing
  local bytes = img.bytes:gsub(".", function(ch)
    local v = map[ch:byte()]
    if v == nil then missing = ch:byte(); return ch end
    return string.char(v)
  end)
  if missing then error("pixel index " .. missing .. " has no place in the new palette") end
  local out = img:clone()
  out.bytes = bytes
  return out
end
local pal = Palette(#args.palette)
for i, h in ipairs(args.palette) do pal:setColor(i - 1, parse(h)) end
app.transaction("palette reorder", function()
  for _, pic in ipairs(pics) do pic.set(remap(pic.image)) end
  spr:setPalette(pal)
  spr.transparentColor = 0
end)
spr:saveAs(args.out)
writeJson(P.out, { ok = true, saved = args.out })
