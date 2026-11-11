-- apply_ops.lua: apply a list of low-level ops to a CANDIDATE copy (spec 5-5 step 3).
-- in.json {file, args: {ops: [...], out}}. Every op checks the value it expects to replace
-- first. Any error aborts before saveAs. The result goes to args.out, never over `file`,
-- so a killed or retried run always starts from an intact input.
local L = dofile(app.params.lib)
local PC = app.pixelColor

local function cel_state(c)
  if not c then return "none" end
  return { tile = L.tile_of(c), x = c.position.x, y = c.position.y, z = c.zIndex }
end

local function same_state(a, b)
  if a == "none" or b == "none" then return a == b end
  return a.tile == b.tile and a.x == b.x and a.y == b.y and a.z == b.z
end

local function tile_image(layer, index, w, h, hex)
  local img = Image(w, h, ColorMode.INDEXED)
  img.bytes = L.hex_bytes(hex)
  return img
end

local function get_tile(l, index)
  local ts = l.tileset
  if not ts or index < 1 or index > #ts - 1 then
    L.fail("E_NOT_FOUND", "no tile " .. tostring(index) .. " on " .. l.name, { kind = "tile", name = index })
  end
  return ts:tile(index)
end

local function set_cel_tile(spr, l, c, index)
  local pos = c.position
  local img = c.image:clone()
  img:drawPixel(0, 0, PC.tile(index, 0))
  c.image = img
  c.position = pos
end

local OPS = {}

function OPS.cel_set(spr, op)
  local l = L.layer(spr, op.layer)
  if op.frame < 1 or op.frame > #spr.frames then
    L.fail("E_NOT_FOUND", "no frame " .. op.frame, { kind = "frame", name = op.frame })
  end
  local c = l:cel(op.frame)
  local cur = cel_state(c)
  if op.expect ~= nil and not same_state(cur, op.expect) then
    L.fail("E_STALE", "cel " .. op.layer .. "@" .. op.frame .. " is not what the rig says",
      { what = op.layer .. "@" .. op.frame, want = op.expect, got = cur })
  end
  if op.set == "delete" then
    if c then spr:deleteCel(c) end
    return {}
  end
  local s = op.set
  if s.tile < 1 or s.tile > #l.tileset - 1 then
    L.fail("E_NOT_FOUND", "no tile " .. s.tile .. " on " .. op.layer, { kind = "tile", name = s.tile })
  end
  if c then
    if cur.tile ~= s.tile then set_cel_tile(spr, l, c, s.tile) end
    c.position = Point(s.x, s.y)
  else
    local m = Image(1, 1, ColorMode.TILEMAP)
    m:drawPixel(0, 0, PC.tile(s.tile, 0))
    c = spr:newCel(l, op.frame, m, Point(s.x, s.y))
  end
  c.zIndex = s.z
  return {}
end

function OPS.tile_new(spr, op)
  local l = L.layer(spr, op.layer)
  local ts = l.tileset
  local sz = ts.grid.tileSize
  if #op.hex ~= sz.width * sz.height * 2 then
    L.fail("E_ARGS", "tile bytes do not match tile size", { field = "rows", reason = "size" })
  end
  local t = spr:newTile(ts)
  if t.index ~= op.index then
    L.fail("E_STALE", "new tile index differs", { what = "tile index", want = op.index, got = t.index })
  end
  t.image = tile_image(l, t.index, sz.width, sz.height, op.hex)
  t.properties.variant = op.variant
  L.apply_props(t.properties("partspec"), op.props)
  return { tile = t.index }
end

function OPS.tile_pixels(spr, op)
  local l = L.layer(spr, op.layer)
  local t = get_tile(l, op.tile)
  local img = t.image:clone()
  local bad = {}
  for _, e in ipairs(op.edits) do
    local x, y, before = e[1], e[2], e[3]
    if x < 0 or y < 0 or x >= img.width or y >= img.height then
      L.fail("E_OUT_OF_TILE", "pixel outside tile", { x = x, y = y, tile_size = { img.width, img.height } })
    end
    local actual = img:getPixel(x, y)
    if actual ~= before then bad[#bad + 1] = { x = x, y = y, before = before, actual = actual } end
  end
  if #bad > 0 then L.fail("E_BEFORE_MISMATCH", "before does not match", { mismatches = bad }) end
  for _, e in ipairs(op.edits) do img:drawPixel(e[1], e[2], e[4]) end
  t.image = img
  return {}
end

function OPS.tile_remove(spr, op)
  local l = L.layer(spr, op.layer)
  local t = get_tile(l, op.tile)
  if t.properties.variant ~= op.variant then
    L.fail("E_STALE", "tile variant differs", { what = "tile variant", want = op.variant, got = t.properties.variant })
  end
  for _, c in ipairs(l.cels) do
    if L.tile_of(c) == op.tile then
      L.fail("E_IN_USE", "tile is used", { frames = { c.frameNumber } })
    end
  end
  spr:deleteTile(t)
  -- deleteTile does not renumber tilemap cels; shift the ones above the hole
  for _, c in ipairs(l.cels) do
    local i = L.tile_of(c)
    if i > op.tile then set_cel_tile(spr, l, c, i - 1) end
  end
  return {}
end

function OPS.tile_props(spr, op)
  local l = L.layer(spr, op.layer)
  local t = get_tile(l, op.tile)
  if op.expect_variant ~= nil and t.properties.variant ~= op.expect_variant then
    L.fail("E_STALE", "tile variant differs", { what = "tile variant", want = op.expect_variant, got = t.properties.variant })
  end
  if op.variant ~= nil then t.properties.variant = op.variant end
  L.apply_props(t.properties("partspec"), op.set, op.unset)
  return {}
end

function OPS.layer_props(spr, op)
  local l = L.layer(spr, op.layer)
  L.apply_props(l.properties("partspec"), op.set, op.unset)
  return {}
end

function OPS.sprite_props(spr, op)
  L.apply_props(spr.properties("partspec"), op.set, op.unset)
  return {}
end

function OPS.frame_insert(spr, op)
  local at, src = op.at, op.copy_of
  if at < 1 or at > #spr.frames + 1 or src < 1 or src > #spr.frames then
    L.fail("E_NOT_FOUND", "frame out of range", { kind = "frame", name = src })
  end
  spr:newEmptyFrame(at)
  if src >= at then src = src + 1 end
  spr.frames[at].duration = spr.frames[src].duration
  for _, l in ipairs(spr.layers) do
    if not l.isGroup then
      local c = l:cel(src)
      if c then
        local nc = spr:newCel(l, at, c.image:clone(), c.position)
        nc.zIndex = c.zIndex
        nc.opacity = c.opacity
      end
    end
  end
  return { frame = at }
end

function OPS.frame_remove(spr, op)
  if op.frame < 1 or op.frame > #spr.frames or #spr.frames < 2 then
    L.fail("E_NOT_FOUND", "frame out of range", { kind = "frame", name = op.frame })
  end
  spr:deleteFrame(op.frame)
  return {}
end

function OPS.frame_duration(spr, op)
  spr.frames[op.frame].duration = op.ms / 1000
  return {}
end

function OPS.tags_set(spr, op)
  local last = #spr.frames
  for _, want in ipairs(op.tags) do
    local tag
    for _, t in ipairs(spr.tags) do if t.name == want.name then tag = t end end
    if not tag then L.fail("E_NOT_FOUND", "no tag " .. want.name, { kind = "tag", name = want.name }) end
    tag.toFrame = last
    tag.fromFrame = want.from
    tag.toFrame = want.to
  end
  return {}
end

function OPS.palette_entry(spr, op)
  local old = spr.palettes[1]
  if op.index < 1 or op.index > #old - 1 then
    L.fail("E_PALETTE", "palette index out of range", { size = #old })
  end
  local cur = L.color_hex(old:getColor(op.index))
  if cur ~= op.before then
    L.fail("E_STALE", "palette color differs", { what = "palette " .. op.index, want = op.before, got = cur })
  end
  local pal = Palette(#old)
  for i = 0, #old - 1 do pal:setColor(i, old:getColor(i)) end
  pal:setColor(op.index, L.color(op.color))
  spr:setPalette(pal)
  spr.transparentColor = 0
  return {}
end

-- Remap index bytes of every distinct tile/image once, then set the new palette.
-- Tilemap cels (1x1 tile-index images) are skipped (spec 7-3).
function OPS.reindex(spr, op)
  local lut = {}
  for old = 0, 255 do
    local new = op.map[old + 1]
    if new == nil then new = old end
    lut[string.char(old)] = string.char(new)
  end
  local seen = {}
  for _, l in ipairs(spr.layers) do
    if l.isTilemap then
      local ts = l.tileset
      for ti = 1, #ts - 1 do
        local t = ts:tile(ti)
        local img = t.image:clone()
        img.bytes = img.bytes:gsub(".", lut)
        t.image = img
      end
    elseif not l.isGroup then
      for _, c in ipairs(l.cels) do
        if not seen[c.image.id] then
          seen[c.image.id] = true
          local pos = c.position
          local img = c.image:clone()
          img.bytes = img.bytes:gsub(".", lut)
          c.image = img
          c.position = pos
        end
      end
    end
  end
  local pal = Palette(#op.colors)
  for i, hex in ipairs(op.colors) do pal:setColor(i - 1, L.color(hex)) end
  spr:setPalette(pal)
  spr.transparentColor = 0
  return {}
end

L.run(function(input)
  local spr = app.open(input.file)
  if not spr then L.fail("E_ASEPRITE", "cannot open file", {}) end
  local results = {}
  for i, op in ipairs(input.args.ops) do
    local fn = OPS[op.op]
    if not fn then L.fail("E_LUA", "unknown op " .. tostring(op.op)) end
    local r = fn(spr, op)
    r.op = op.op
    results[i] = r
  end
  spr:saveAs(input.args.out)
  return { results = results }
end)
