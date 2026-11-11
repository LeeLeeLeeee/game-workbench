-- seed_defects.lua: put the spec 10 step 7/8 defects into a COPY of mini, without partrig.
-- It plays a person who edits in the Aseprite window, or a generator that drew it wrong.
--   aseprite -b --script-param file=<copy>.aseprite --script-param mode=seeded|colour|shuffle \
--     --script-param report=<report.json> --script tools/partrig/tests/seed_defects.lua
-- shuffle is C1 alone (palette_reorder on a palette with no A2 problem).
-- The file is saved over itself, so run it on a copy only. The report lists every changed pixel.
-- Colours and the walking leg are mini v2's (art/mini.colors.json, art/parts); change C when mini's palette changes.
local C = {
  skin1 = "#dc8762", skin2 = "#f6c093", outline = "#432c38", cloth1 = "#43629e",
  foreign = "#5e5668",  -- C4: trousers.1, not allowed on the torso; nearest allowed step is the outline (dE00 14.8)
  near1 = "#dc8664",    -- C2: skin.1 dE00 1.01
  near5 = "#d68d5c",    -- C3: skin.1 dE00 5.08
  leg = "fwd",          -- D2: leg_near variant used in walk:1
}
local P = app.params
local spr = app.open(P.file)
assert(spr, "cannot open " .. tostring(P.file))
local PC = app.pixelColor
local report = { mode = P.mode, file = P.file, changes = {} }

local function layer(name)
  for _, l in ipairs(spr.layers) do if l.name == name then return l end end
  error("no layer " .. name)
end

local function tile(l, variant)
  local ts = l.tileset
  for i = 1, #ts - 1 do
    if ts:tile(i).properties.variant == variant then return ts:tile(i) end
  end
  error("no tile " .. l.name .. "." .. variant)
end

local function hex(c) return string.format("#%02x%02x%02x", c.red, c.green, c.blue) end

local function index_of(h)
  local pal = spr.palettes[1]
  for i = 1, #pal - 1 do if hex(pal:getColor(i)) == h then return i end end
  error("no palette colour " .. h)
end

local function frame_of(tag, i)
  for _, t in ipairs(spr.tags) do
    if t.name == tag then return t.fromFrame.frameNumber + i - 1 end
  end
  error("no tag " .. tag)
end

-- is canvas pixel (x, y) of frame f drawn by a tilemap layer above `below`?
local function covered(below, f, x, y)
  for _, l in ipairs(spr.layers) do
    local c = l.isTilemap and l.stackIndex > below.stackIndex and l:cel(f)
    if c then
      local img = l.tileset:tile(PC.tileI(c.image:getPixel(0, 0))).image
      local tx, ty = x - c.position.x, y - c.position.y
      if tx >= 0 and ty >= 0 and tx < img.width and ty < img.height and img:getPixel(tx, ty) ~= 0 then
        return true
      end
    end
  end
  return false
end

-- first n pixels of colour `from` in raster order that show in frame 1 -> colour `to`
local function recolour(l, variant, from, to, n, why)
  local t = tile(l, variant)
  local img = t.image:clone()
  local c = l:cel(1)
  local done = {}
  for y = 0, img.height - 1 do
    for x = 0, img.width - 1 do
      if #done < n and img:getPixel(x, y) == from and not covered(l, 1, c.position.x + x, c.position.y + y) then
        img:drawPixel(x, y, to)
        done[#done + 1] = { x = x, y = y, before = from, after = to }
      end
    end
  end
  assert(#done == n, "found only " .. #done .. " pixels")
  t.image = img
  report.changes[#report.changes + 1] = { what = why, part = l.name, variant = variant, pixels = done }
end

local function add_colour(h)
  local old = spr.palettes[1]
  local n = #old -- `old` follows the sprite, so read the size before setPalette
  local pal = Palette(n + 1)
  for i = 0, n - 1 do pal:setColor(i, old:getColor(i)) end
  pal:setColor(n, Color { r = tonumber(h:sub(2, 3), 16), g = tonumber(h:sub(4, 5), 16), b = tonumber(h:sub(6, 7), 16), a = 255 })
  spr:setPalette(pal)
  spr.transparentColor = 0
  return n
end

if P.mode == "seeded" then
  -- D1: head.side copied to side_b with one visible skin pixel one step darker; walk:2 uses side_b
  local head = layer("head")
  local src = tile(head, "side")
  local f = frame_of("walk", 2)
  local c = head:cel(f)
  local t = spr:newTile(head.tileset)
  local img = src.image:clone()
  local s1, s2 = index_of(C.skin1), index_of(C.skin2)
  local px
  for y = 0, img.height - 1 do
    for x = 0, img.width - 1 do
      if not px and img:getPixel(x, y) == s2 and not covered(head, f, c.position.x + x, c.position.y + y) then
        px = { x = x, y = y }
      end
    end
  end
  img:drawPixel(px.x, px.y, s1)
  t.image = img
  t.properties.variant = "side_b"
  local props = src.properties("partspec")
  for _, k in ipairs({ "ref", "anchors", "open_region", "budget" }) do
    if props[k] ~= nil then t.properties("partspec")[k] = props[k] end
  end
  local pos = c.position
  local m = c.image:clone()
  m:drawPixel(0, 0, PC.tile(t.index, 0))
  c.image = m
  c.position = pos
  report.changes[#report.changes + 1] = { what = "D1", part = "head", variant = "side_b", tile = t.index, frame = f,
    pixels = { { x = px.x, y = px.y, before = s2, after = s1 } } }

  -- D2: in leg_near.<C.leg> move each row's rightmost outline pixel 1px right where the tile has room,
  -- and fill the old place with its left neighbour's colour
  local leg = layer("leg_near")
  local lt = tile(leg, C.leg)
  local li = lt.image:clone()
  local out, rows = index_of(C.outline), {}
  for y = 0, li.height - 1 do
    local xr
    for x = 0, li.width - 1 do if li:getPixel(x, y) == out then xr = x end end
    if xr and xr > 0 and xr + 1 < li.width and li:getPixel(xr + 1, y) == 0 then
      local left = li:getPixel(xr - 1, y)
      li:drawPixel(xr + 1, y, out)
      li:drawPixel(xr, y, left)
      rows[#rows + 1] = { y = y, x = xr, fill = left }
    end
  end
  lt.image = li
  report.changes[#report.changes + 1] = { what = "D2", part = "leg_near", variant = C.leg, rows = rows }

elseif P.mode == "colour" or P.mode == "shuffle" then
  -- C1: reverse palette entries 2..n-1 and remap tile bytes with it; the picture stays the same
  local old = spr.palettes[1]
  local n = #old
  local lut = {}
  for i = 0, 255 do lut[i] = i end
  for i = 2, n - 1 do lut[i] = n + 1 - i end
  local map = {}
  for i = 0, 255 do map[string.char(i)] = string.char(lut[i]) end
  for _, l in ipairs(spr.layers) do
    if l.isTilemap then
      for ti = 1, #l.tileset - 1 do
        local t = l.tileset:tile(ti)
        local img = t.image:clone()
        img.bytes = img.bytes:gsub(".", map)
        t.image = img
      end
    end
  end
  local pal = Palette(#old)
  for i = 0, #old - 1 do pal:setColor(lut[i], old:getColor(i)) end
  spr:setPalette(pal)
  spr.transparentColor = 0
  local order = {}
  for i = 0, #pal - 1 do order[#order + 1] = hex(pal:getColor(i)) end
  report.changes[#report.changes + 1] = { what = "C1", palette = order }
end
if P.mode == "colour" then
  -- C2: near1 (skin.1 dE 1.01) in 3 head.side pixels
  local i2 = add_colour(C.near1)
  recolour(layer("head"), "side", index_of(C.skin1), i2, 3, "C2")
  -- C3: near5 (skin.1 dE 5.08) in 1 arm_near.down pixel
  local i3 = add_colour(C.near5)
  recolour(layer("arm_near"), "down", index_of(C.skin1), i3, 1, "C3")
  -- C4: 2 torso.base cloth.1 pixels painted with a colour of another part's ramp
  recolour(layer("torso"), "base", index_of(C.cloth1), index_of(C.foreign), 2, "C4")
elseif P.mode ~= "seeded" and P.mode ~= "shuffle" then
  error("mode must be seeded, colour or shuffle")
end

spr:saveAs(P.file)
if P.report then
  local f = assert(io.open(P.report, "w"))
  f:write(json.encode(report))
  f:close()
end
