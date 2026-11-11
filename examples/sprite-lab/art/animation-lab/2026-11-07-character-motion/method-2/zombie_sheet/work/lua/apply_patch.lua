-- apply_patch.lua : apply hand-planned drawing patches to a .aseprite draft INSIDE Aseprite and log every pixel change.
--   aseprite -b --script-param job=<job.json> --script apply_patch.lua
-- job.json = { draft, log, meta{asset,clip,requestId,model}, step, patches:[{name,frame(0-based),kind,reason,ops:[...]}] }
-- ops: {op:"pixels", list:[{x,y,before:[r,g,b,a],after:[r,g,b,a]}]}   -> Image:drawPixel, `before` is verified first (stop on mismatch)
--      {op:"line",  x0,y0,x1,y1,color:[r,g,b,a]}                       -> Image:drawPixel along a Bresenham line
--      {op:"rect",  x0,y0,x1,y1,color:[r,g,b,a],fill:bool}             -> Image:drawPixel over a rectangle (fill or outline)
--      {op:"clear", x0,y0,x1,y1}                                       -> Image:drawPixel(transparent) over a rectangle
-- Every changed pixel (compared per patch on the flattened frame) is appended to log.records with
-- {frame,x,y,before,after,reason,kind,patch,step}.  Cels stay full-canvas RGBA; no indexed-colour transparency.
local function readAll(p) local f = io.open(p, "r"); if not f then return nil end; local s = f:read("a"); f:close(); return s end
-- Aseprite JSON decodes as userdata: objects iterate with pairs, arrays with ipairs.
-- Materialize both before re-encoding and extending the cumulative pixel journal.
local function plain(v)
  if type(v) ~= "userdata" and type(v) ~= "table" then return v end
  local result = {}
  for k, value in pairs(v) do result[k] = plain(value) end
  for k, value in ipairs(v) do result[k] = plain(value) end
  return result
end
local job = plain(json.decode(readAll(app.params["job"])))
local spr = app.open(job.draft)
assert(spr, "cannot open draft " .. tostring(job.draft))
assert(spr.colorMode == ColorMode.RGB, "draft must be RGB (RGBA), not indexed")
local layer = spr.layers[1]
local W, H = spr.width, spr.height
local rgba, R, G, B, A = app.pixelColor.rgba, app.pixelColor.rgbaR, app.pixelColor.rgbaG, app.pixelColor.rgbaB, app.pixelColor.rgbaA
local function full(frameNumber)
  local img = Image(W, H, ColorMode.RGB)
  img:drawSprite(spr, frameNumber)
  return img
end
local function put(frameNumber, img) spr:newCel(layer, frameNumber, img, Point(0, 0)) end
local function unpack4(c) return { R(c), G(c), B(c), A(c) } end
local function col(t) if t[4] == 0 then return rgba(0, 0, 0, 0) end return rgba(t[1], t[2], t[3], t[4]) end
local function same(a, b) return a[1] == b[1] and a[2] == b[2] and a[3] == b[3] and a[4] == b[4] end

local function bres(x0, y0, x1, y1, f)
  local dx, dy = math.abs(x1 - x0), -math.abs(y1 - y0)
  local sx, sy = (x0 < x1) and 1 or -1, (y0 < y1) and 1 or -1
  local err = dx + dy
  while true do
    f(x0, y0)
    if x0 == x1 and y0 == y1 then break end
    local e2 = 2 * err
    if e2 >= dy then err = err + dy; x0 = x0 + sx end
    if e2 <= dx then err = err + dx; y0 = y0 + sy end
  end
end

-- NOTE: Aseprite's json.decode returns userdata, so the running log is NOT re-read here.  Each run writes its own
-- per-step record file (plain tables, json.encode); tool.py merges the step files into pixel-edits.json.
local log = { version = 1, meta = job.meta, step = job.step, records = {},
  run = { script = "apply_patch.lua", aseprite = tostring(app.version), job = app.params["job"], patches = #job.patches } }

local frameImgs = {}
local touched = {}
local totalChanged = 0
for _, p in ipairs(job.patches) do
  local fn = p.frame + 1
  local img = frameImgs[fn] or full(fn)
  frameImgs[fn] = img
  local snap = img:clone()
  for _, op in ipairs(p.ops) do
    if op.op == "pixels" then
      for _, q in ipairs(op.list) do
        local cur = unpack4(img:getPixel(q.x, q.y))
        if cur[4] == 0 then cur = { 0, 0, 0, 0 } end
        local exp = q.before
        if exp[4] == 0 then exp = { 0, 0, 0, 0 } end
        if not same(cur, exp) then
          error(string.format("before-mismatch patch=%s frame=%d x=%d y=%d actual=%s expected=%s", p.name, p.frame, q.x, q.y,
            json.encode(cur), json.encode(exp)))
        end
        img:drawPixel(q.x, q.y, col(q.after))
      end
    elseif op.op == "line" then
      bres(op.x0, op.y0, op.x1, op.y1, function(x, y) img:drawPixel(x, y, col(op.color)) end)
    elseif op.op == "rect" then
      for y = op.y0, op.y1 do for x = op.x0, op.x1 do
        if op.fill or x == op.x0 or x == op.x1 or y == op.y0 or y == op.y1 then img:drawPixel(x, y, col(op.color)) end
      end end
    elseif op.op == "clear" then
      for y = op.y0, op.y1 do for x = op.x0, op.x1 do img:drawPixel(x, y, rgba(0, 0, 0, 0)) end end
    else
      error("unknown op " .. tostring(op.op))
    end
  end
  -- record the pixels this patch actually changed (diff against the snapshot taken before the patch)
  local n = 0
  for y = 0, H - 1 do for x = 0, W - 1 do
    local b, a = unpack4(snap:getPixel(x, y)), unpack4(img:getPixel(x, y))
    if b[4] == 0 then b = { 0, 0, 0, 0 } end
    if a[4] == 0 then a = { 0, 0, 0, 0 } end
    if not same(a, b) then
      n = n + 1
      log.records[#log.records + 1] = { frame = p.frame, x = x, y = y, before = b, after = a,
        reason = p.reason, kind = p.kind, patch = p.name, step = job.step }
    end
  end end
  totalChanged = totalChanged + n
  touched[fn] = true
  print(string.format("PATCH %-34s frame=%d kind=%-9s changed=%d", p.name, p.frame, p.kind, n))
end
for fn in pairs(touched) do put(fn, frameImgs[fn]) end
spr:saveAs(job.draft)
local out = io.open(job.stepLog, "w"); out:write(json.encode(log)); out:close()
print(string.format("DONE step=%s patches=%d changedPixels=%d saved=%s", job.step, #job.patches, totalChanged, job.draft))
