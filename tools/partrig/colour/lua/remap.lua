-- remap: move off-ramp pixels of named variants onto declared ramp steps (spec 7-4).
-- in.json {file, out, edits: [{part, variant, map: [[from, to], ...]}]} -> {ok, px: {"part.variant": n}}
-- Only the named tile changes; every frame that uses it changes with it.
local P = app.params
local function readJson(path)
  local f = assert(io.open(path, "r"))
  local t = json.decode(f:read("a"))
  f:close()
  return t
end
local function int(v) return math.tointeger(v) or math.tointeger(math.floor(v)) end

local args = readJson(P["in"])
local spr = assert(app.open(args.file), "cannot open sprite")
assert(spr.colorMode == ColorMode.INDEXED, "sprite is not indexed")
local function layerNamed(name)
  for _, l in ipairs(spr.layers) do
    if l.name == name and l.isTilemap then return l end
  end
  error("no tilemap layer " .. name)
end
local function tileNamed(layer, variant)
  local ts = layer.tileset
  for ti = 1, #ts - 1 do
    if ts:tile(ti).properties.variant == variant then return ts:tile(ti) end
  end
  error("no variant " .. layer.name .. "." .. variant)
end

local px = {}
app.transaction("remap off-ramp", function()
  for _, e in ipairs(args.edits) do
    local t = tileNamed(layerNamed(e.part), e.variant)
    local map = {}
    for _, pair in ipairs(e.map) do map[int(pair[1])] = int(pair[2]) end
    local n = 0
    local bytes = t.image.bytes:gsub(".", function(ch)
      local v = map[ch:byte()]
      if v == nil then return ch end
      n = n + 1
      return string.char(v)
    end)
    local img = t.image:clone()
    img.bytes = bytes
    t.image = img
    px[e.part .. "." .. e.variant] = n
  end
end)
spr:saveAs(args.out)
local f = assert(io.open(P.out, "w"))
f:write(json.encode({ ok = true, px = px }))
f:close()
