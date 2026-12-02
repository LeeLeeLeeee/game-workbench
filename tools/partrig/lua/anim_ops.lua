-- anim_ops.lua: describe or edit a plain frame-by-frame sprite (an animation draft), not a part rig.
-- in.json {file, args: {ops: [...], out}}. Every op is checked before anything is saved (a failed op saves nothing),
-- and the result goes to args.out, never over `file`. With args.out null nothing is saved (reads only).
-- Colours are "#rrggbb" (opaque) or "." (transparent); the sprite must be RGB.
local L = dofile(app.params.lib)
local PC = app.pixelColor

local function hex_of(v)
  local a = PC.rgbaA(v)
  if a == 0 then return "." end
  local s = string.format("#%02x%02x%02x", PC.rgbaR(v), PC.rgbaG(v), PC.rgbaB(v))
  if a ~= 255 then return s .. string.format("@%d", a) end
  return s
end

local function value_of(hex)
  if hex == "." then return PC.rgba(0, 0, 0, 0) end
  return PC.rgba(tonumber(hex:sub(2, 3), 16), tonumber(hex:sub(4, 5), 16), tonumber(hex:sub(6, 7), 16), 255)
end

local function check_frame(spr, n)
  if type(n) ~= "number" or n < 1 or n > #spr.frames then
    L.fail("E_NOT_FOUND", "no frame " .. tostring(n), { kind = "frame", name = n, frames = #spr.frames })
  end
end

local function visit_layers(layers, visit)
  for _, layer in ipairs(layers) do
    visit(layer)
    if layer.isGroup then visit_layers(layer.layers, visit) end
  end
end

local function pick_layer(spr, name)
  local named, candidates, names = {}, {}, {}
  visit_layers(spr.layers, function(layer)
    if not layer.isImage or layer.isReference then return end
    names[#names + 1] = layer.name
    if layer.name == (name or "body") then named[#named + 1] = layer end
    if layer.name:sub(1, 3) ~= "fx." then candidates[#candidates + 1] = layer end
  end)
  if #named == 1 then return named[1] end
  if name and #named == 0 then L.fail("E_NOT_FOUND", "no image layer " .. name, { kind = "layer", name = name, layers = names }) end
  if not name and #named == 0 and #candidates == 1 then return candidates[1] end
  L.fail("E_ARGS", "choose a uniquely named image layer", { field = "layer", reason = "ambiguous", layers = names })
end

-- The layer's pixels in one frame as a full-canvas image at (0, 0), so canvas x, y are image x, y. Copied pixel by
-- pixel: drawing would blend.
local function canvas_image(spr, layer, n)
  local img = Image(spr.width, spr.height, ColorMode.RGB)
  local cel = layer:cel(n)
  if not cel then return img end
  local pos = cel.position
  for it in cel.image:pixels() do
    local x, y = it.x + pos.x, it.y + pos.y
    if x >= 0 and y >= 0 and x < spr.width and y < spr.height then img:drawPixel(x, y, it()) end
  end
  return img
end

local function put_image(spr, layer, n, img)
  local cel = layer:cel(n)
  if cel then
    local opacity, z = cel.opacity, cel.zIndex
    local data, color = cel.data, cel.color
    spr:deleteCel(cel)
    cel = spr:newCel(layer, n, img, Point(0, 0))
    cel.opacity, cel.zIndex = opacity, z
    cel.data, cel.color = data, color
  else
    spr:newCel(layer, n, img, Point(0, 0))
  end
end

local function inside(spr, x, y)
  return x >= 0 and y >= 0 and x < spr.width and y < spr.height
end

local function palette_set(spr)
  local set, list = {}, {}
  local pal = spr.palettes[1]
  for i = 0, #pal - 1 do
    local c = pal:getColor(i)
    if c.alpha == 255 then
      local h = string.format("#%02x%02x%02x", c.red, c.green, c.blue)
      if not set[h] then
        set[h] = true
        list[#list + 1] = h
      end
    end
  end
  return set, list
end

local function count_changes(a, b, w, h)
  local n = 0
  for y = 0, h - 1 do
    for x = 0, w - 1 do
      if a:getPixel(x, y) ~= b:getPixel(x, y) then n = n + 1 end
    end
  end
  return n
end

local function rect_of(spr, r)
  local x, y, w, h = r[1], r[2], r[3], r[4]
  if w < 1 or h < 1 or not inside(spr, x, y) or not inside(spr, x + w - 1, y + h - 1) then
    L.fail("E_ARGS", "rect is outside the canvas", { field = "rect", reason = "outside the canvas", canvas = { spr.width, spr.height } })
  end
  return x, y, w, h
end

local OPS = {}

-- read {frame, layer, rect}: the layer's colours in a rectangle, row by row.
function OPS.read(spr, op, ctx)
  check_frame(spr, op.frame)
  local layer = pick_layer(spr, op.layer)
  local x0, y0, w, h = rect_of(spr, op.rect)
  local img = canvas_image(spr, layer, op.frame)
  local rows = {}
  for y = y0, y0 + h - 1 do
    local row = {}
    for x = x0, x0 + w - 1 do row[#row + 1] = hex_of(img:getPixel(x, y)) end
    rows[#rows + 1] = row
  end
  return { layer = layer.name, rows = rows }
end

-- patch {frame, layer, edits [{x, y, before, after}]}: every before must match, every after must be in the palette.
function OPS.patch(spr, op, ctx)
  check_frame(spr, op.frame)
  local layer = pick_layer(spr, op.layer)
  local img = canvas_image(spr, layer, op.frame)
  local old = img:clone()
  local bad, off = {}, {}
  for _, e in ipairs(op.edits) do
    if not inside(spr, e.x, e.y) then
      L.fail("E_ARGS", "edit outside the canvas", { field = "edits", reason = "outside the canvas", x = e.x, y = e.y })
    end
    local actual = hex_of(img:getPixel(e.x, e.y))
    if actual ~= e.before then bad[#bad + 1] = { x = e.x, y = e.y, before = e.before, actual = actual } end
    if e.after ~= "." and not ctx.palette[e.after] then off[#off + 1] = { x = e.x, y = e.y, after = e.after } end
  end
  if #bad > 0 then L.fail("E_BEFORE_MISMATCH", "before does not match", { mismatches = bad }) end
  if #off > 0 then L.fail("E_COLOR", "after is not a palette colour", { colors = off, palette = ctx.palette_list }) end
  for _, e in ipairs(op.edits) do img:drawPixel(e.x, e.y, value_of(e.after)) end
  put_image(spr, layer, op.frame, img)
  return { frame = op.frame, layer = layer.name, px = count_changes(old, img, spr.width, spr.height) }
end

-- copy {frame, layer, from_frame | from_png, rect, at, mode}: a rectangle of another frame (same layer) or of a PNG
-- (the reference) onto this frame. mode "exact" also copies transparent pixels; "over" only opaque ones.
function OPS.copy(spr, op, ctx)
  check_frame(spr, op.frame)
  local layer = pick_layer(spr, op.layer)
  local src
  if op.from_png then
    src = Image { fromFile = op.from_png }
    if not src then L.fail("E_NOT_FOUND", "cannot read the source picture", { kind = "png", name = "reference" }) end
    if src.colorMode ~= ColorMode.RGB then
      local rgb = Image(src.width, src.height, ColorMode.RGB)
      rgb:drawImage(src)
      src = rgb
    end
  else
    check_frame(spr, op.from_frame)
    src = canvas_image(spr, layer, op.from_frame)
  end
  local x0, y0, w, h = op.rect[1], op.rect[2], op.rect[3], op.rect[4]
  if w < 1 or h < 1 or x0 < 0 or y0 < 0 or x0 + w > src.width or y0 + h > src.height then
    L.fail("E_ARGS", "rect is outside the source", { field = "rect", reason = "outside the source", size = { src.width, src.height } })
  end
  local ax, ay = op.at[1], op.at[2]
  local img = canvas_image(spr, layer, op.frame)
  local old = img:clone()
  local off = {}
  for dy = 0, h - 1 do
    for dx = 0, w - 1 do
      local v = src:getPixel(x0 + dx, y0 + dy)
      local hex = hex_of(v)
      local tx, ty = ax + dx, ay + dy
      if inside(spr, tx, ty) and (op.mode == "exact" or hex ~= ".") then
        if hex ~= "." and not ctx.palette[hex] then
          off[#off + 1] = { x = tx, y = ty, after = hex }
        else
          img:drawPixel(tx, ty, value_of(hex))
        end
      end
    end
  end
  if #off > 0 then L.fail("E_COLOR", "the source has colours outside the palette", { colors = off, palette = ctx.palette_list }) end
  put_image(spr, layer, op.frame, img)
  return { frame = op.frame, layer = layer.name, px = count_changes(old, img, spr.width, spr.height) }
end

-- shift {frame, layer, dx, dy, rect?}: the layer's picture in one frame moves; pixels pushed off the canvas are lost.
-- With rect only that area moves: it is cleared and its opaque pixels land over what is there (an arm a cell up).
function OPS.shift(spr, op, ctx)
  check_frame(spr, op.frame)
  local layer = pick_layer(spr, op.layer)
  local old = canvas_image(spr, layer, op.frame)
  local x0, y0, w, h = 0, 0, spr.width, spr.height
  local img = Image(spr.width, spr.height, ColorMode.RGB)
  if op.rect then
    x0, y0, w, h = rect_of(spr, op.rect)
    img = old:clone()
    for y = y0, y0 + h - 1 do
      for x = x0, x0 + w - 1 do img:drawPixel(x, y, 0) end
    end
  end
  for y = y0, y0 + h - 1 do
    for x = x0, x0 + w - 1 do
      local v = old:getPixel(x, y)
      if PC.rgbaA(v) > 0 and inside(spr, x + op.dx, y + op.dy) then img:drawPixel(x + op.dx, y + op.dy, v) end
    end
  end
  put_image(spr, layer, op.frame, img)
  return { frame = op.frame, layer = layer.name, px = count_changes(old, img, spr.width, spr.height) }
end

-- timing {frame, ms}
function OPS.timing(spr, op, ctx)
  check_frame(spr, op.frame)
  local f = spr.frames[op.frame]
  local was = math.floor(f.duration * 1000 + 0.5)
  f.duration = op.ms / 1000
  return { frame = op.frame, px = 0, ms_from = was, ms_to = op.ms }
end

local function describe(spr)
  local _, palette = palette_set(spr)
  local layers, frames = {}, {}
  visit_layers(spr.layers, function(l) layers[#layers + 1] = { name = l.name, visible = l.isVisible, image = l.isImage } end)
  for i, f in ipairs(spr.frames) do frames[i] = math.floor(f.duration * 1000 + 0.5) end
  return { canvas = { spr.width, spr.height }, color_mode = spr.colorMode == ColorMode.RGB and "rgb" or "other",
           palette = palette, layers = layers, frames = frames }
end

L.run(function(input)
  local spr = app.open(input.file)
  if not spr then L.fail("E_ASEPRITE", "cannot open file", {}) end
  if spr.colorMode ~= ColorMode.RGB then
    L.fail("E_ARGS", "anim tools edit RGB sprites only", { field = "file", reason = "not RGB" })
  end
  local set, list = palette_set(spr)
  local ctx = { palette = set, palette_list = list }
  local results = {}
  for i, op in ipairs(input.args.ops or {}) do
    local fn = OPS[op.op]
    if not fn then L.fail("E_LUA", "unknown op " .. tostring(op.op)) end
    local r = fn(spr, op, ctx)
    r.op = op.op
    results[i] = r
  end
  if input.args.out then spr:saveAs(input.args.out) end
  local res = describe(spr)
  res.results = results
  return res
end)
