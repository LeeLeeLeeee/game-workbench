-- Build a small indexed part-rig .aseprite from a fixture description (tests only).
-- Params: --script-param in=<desc.json> --script-param out=<result.json>; desc.file is written.
-- Layer layout follows spec 3: one tilemap layer per part, one tile per variant, 1x1 cels.
local P = app.params
local fh = assert(io.open(P["in"], "r"))
local desc = json.decode(fh:read("a"))
fh:close()

local function int(v) return math.tointeger(v) or math.tointeger(math.floor(v)) end

-- json.decode values -> plain Lua tables with integer numbers (spec 3-2: arrays from
-- json.decode turn into nil when stored as properties; floats break tile numbers)
local function plain(v)
  local t = type(v)
  if t == "number" then return int(v) end
  if t ~= "table" and t ~= "userdata" then return v end
  local out = {}
  for k, x in pairs(v) do out[k] = plain(x) end
  return out
end
local function pt(a) return { x = int(a[1]), y = int(a[2]) } end
local function rect(a) return { x = int(a[1]), y = int(a[2]), w = int(a[3]), h = int(a[4]) } end

local function parse(h)
  h = h:gsub("^#", "")
  return Color{ r = tonumber(h:sub(1, 2), 16), g = tonumber(h:sub(3, 4), 16), b = tonumber(h:sub(5, 6), 16),
                a = (#h >= 8) and tonumber(h:sub(7, 8), 16) or 255 }
end

local W, H = int(desc.canvas[1]), int(desc.canvas[2])
local spr = Sprite(W, H, ColorMode.INDEXED)
local pal = Palette(#desc.palette)
for i, h in ipairs(desc.palette) do pal:setColor(i - 1, parse(h)) end
spr:setPalette(pal)
spr.transparentColor = 0
for _ = 2, #desc.frames do spr:newEmptyFrame() end

local sym = {}
for i, s in ipairs(desc.symbols) do sym[s] = i - 1 end
local function rowsImage(rows, w, h)
  local img = Image(w, h, ColorMode.INDEXED)
  img:clear(0)
  for y, row in ipairs(rows) do
    for x = 1, #row do
      local v = sym[row:sub(x, x)]
      assert(v, "unknown symbol " .. row:sub(x, x))
      img:drawPixel(x - 1, y - 1, v)
    end
  end
  return img
end

local base = spr.layers[1]
local byName = {}
local tileOf = {}  -- layer name -> {variant name -> tile index}
for _, L in ipairs(desc.layers) do
  if L.ref then
    local layer = spr:newLayer()
    layer.name = L.name
    for f, c in pairs(L.cels) do
      local rows = c.rows
      spr:newCel(layer, int(tonumber(f)), rowsImage(rows, #rows[1], #rows), Point(int(c.pos[1]), int(c.pos[2])))
    end
    layer.isVisible = L.visible and true or false
    byName[L.name] = layer
  else
    local tw, th = int(L.tile_size[1]), int(L.tile_size[2])
    app.command.NewLayer{ name = L.name, tilemap = true, gridBounds = Rectangle(0, 0, tw, th) }
    local layer = app.layer
    byName[L.name] = layer
    tileOf[L.name] = {}
    local lp = layer.properties("partspec")
    lp.kind = L.kind or "body"
    if L.parent then lp.parent = L.parent; lp.attach = L.attach end
    lp.slack = int(L.slack or 0)
    lp.base_variant = L.base_variant
    if L.budget then lp.budget = plain(L.budget) end
    for _, V in ipairs(L.variants) do
      local t = spr:newTile(layer.tileset)
      t.image = rowsImage(V.rows, tw, th)
      if V.name then
        t.properties.variant = V.name
        tileOf[L.name][V.name] = t.index
      end
      local tp = t.properties("partspec")
      tp.ref = pt(V.ref)
      local anchors = {}
      for k, a in pairs(V.anchors or {}) do anchors[k] = pt(a) end
      tp.anchors = anchors
      local regions = {}
      for i, r in ipairs(V.open_region or {}) do regions[i] = rect(r) end
      tp.open_region = regions
      if V.budget then tp.budget = plain(V.budget) end
    end
    if L.visible == false then layer.isVisible = false end
  end
end
spr:deleteLayer(base)

for fi, F in ipairs(desc.frames) do
  for name, C in pairs(F.cels) do
    local layer = assert(byName[name], "no layer " .. name)
    local m = Image(1, 1, ColorMode.TILEMAP)
    m:drawPixel(0, 0, int(C.tile))
    local cel = spr:newCel(layer, fi, m, Point(int(C.pos[1]), int(C.pos[2])))
    cel.zIndex = int(C.z or 0)
  end
end
for _, T in ipairs(desc.tags) do
  local tag = spr:newTag(int(T.from), int(T.to))
  tag.name = T.name
  for f = int(T.from), int(T.to) do spr.frames[f].duration = (T.ms or 100) / 1000 end
end
local sp = spr.properties("partspec")
sp.schema = "part-rig/1"
sp.ground_y = int(desc.ground_y or H - 1)
sp.base_tag = desc.base_tag or ""
spr:saveAs(desc.file)

local layers = {}
for i, l in ipairs(spr.layers) do layers[i] = l.name end
local o = assert(io.open(P.out, "w"))
o:write(json.encode({ ok = true, layers = layers, frames = #spr.frames }))
o:close()
