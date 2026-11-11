-- E3: slices (keys/pivot/center), user data + properties on every object,
-- tags + frame durations, cel zIndex. Save, reload, print.
local function log(k, v) print(k .. " = " .. tostring(v)) end
local function plain(v)
  local t = type(v)
  if t ~= "userdata" and t ~= "table" then return v end
  local s = tostring(v)
  if s:find("^Point") then return { x = v.x, y = v.y } end
  if s:find("^Rectangle") then return { x = v.x, y = v.y, w = v.width, h = v.height } end
  if s:find("^Size") then return { w = v.width, h = v.height } end
  local out, n = {}, 0
  for k, x in pairs(v) do out[k] = plain(x); n = n + 1 end
  return out
end
local function J(v) local ok, r = pcall(json.encode, plain(v)); return ok and r or ("ERR " .. tostring(r)) end

local spr = Sprite(32, 32, ColorMode.INDEXED)
local pal = Palette(8)
pal:setColor(0, Color{ r=0, g=0, b=0, a=0 })
for i = 1, 7 do pal:setColor(i, Color{ r=i*30, g=10+i*20, b=200-i*20 }) end
spr:setPalette(pal)
for i = 2, 6 do spr:newEmptyFrame() end
app.sprite = spr

local body = spr.layers[1]; body.name = "body"
local head = spr:newLayer(); head.name = "head"
local arm = spr:newLayer(); arm.name = "arm_front"
for f = 1, 6 do
  local b = Image(6, 10, ColorMode.INDEXED); b:clear(3)
  spr:newCel(body, f, b, Point(13, 14 + (f % 2)))
  local h = Image(8, 8, ColorMode.INDEXED); h:clear(5); h:drawPixel(0, 0, 0)
  spr:newCel(head, f, h, Point(12, 6 + (f % 2)))
  local a = Image(2, 6, ColorMode.INDEXED); a:clear(6)
  spr:newCel(arm, f, a, Point(19, 15))
end
-- per-frame draw order: arm behind body on frame 4 only
arm:cel(4).zIndex = -2
log("arm f4 zIndex", arm:cel(4).zIndex)

-- frame durations (seconds in Lua; ms in file/JSON)
for f = 1, 6 do spr.frames[f].duration = (f <= 2) and 0.25 or 0.1 end
log("f1 duration", spr.frames[1].duration)

-- tags as motions
local idle = spr:newTag(1, 2); idle.name = "idle"; idle.aniDir = AniDir.PING_PONG
local walk = spr:newTag(3, 6); walk.name = "walk"; walk.repeats = 0
walk.color = Color{ r=255, g=0, b=0 }
walk.data = "walk cycle"
walk.properties = { fps = 10, loop = true, contact_frames = { 3, 5 } }

-- properties: every type we care about
local okP, errP = pcall(function()
  spr.properties.character = "knight"
  spr.properties.spec = { version = 1, parts = { "head", "body", "arm_front" }, scale = 1.5 }
  head.properties.part = "head"
  head.properties.anchor = Point(4, 7)
  head.properties.box = Rectangle(0, 0, 8, 8)
  head.properties.size = Size(8, 8)
  head.properties.palette_ramp = { 4, 5, 6 }
  head.data = "free text user data"
  head.color = Color{ r=0, g=255, b=0 }
  local c = head:cel(3)
  c.properties = { variant = "neutral", outline = { {0,0}, {7,0}, {7,7}, {0,7} }, nested = { a = { b = { c = 1 } } } }
  c.data = '{"json":"in data string"}'
  -- extension namespace
  c.properties("ai").edited_by = "claude"
end)
log("properties set ok", tostring(okP) .. " " .. tostring(errP))

-- slices
local s = spr:newSlice(Rectangle(12, 6, 8, 8))
s.name = "head_box"
s.pivot = Point(4, 7)
s.center = Rectangle(1, 1, 6, 6)
s.data = "anchor for head"
s.properties.part = "head"
log("slice bounds/pivot/center", tostring(s.bounds) .. " " .. tostring(s.pivot) .. " " .. tostring(s.center))
-- try to set a key for another frame: no API; check what app.frame does
app.frame = spr.frames[3]
s.bounds = Rectangle(12, 7, 8, 8)
log("after app.frame=3, s.bounds=... -> s.bounds", tostring(s.bounds))
local s2 = spr:newSlice(Rectangle(0, 0, 4, 4)); s2.name = "hand_anchor"; s2.pivot = Point(1, 1)

spr:saveAs(app.params.out)
app.sprite:close()

-- reload and dump
local r = app.open(app.params.out)
log("reload spr.properties.character", r.properties.character)
log("reload spr.properties.spec", json.encode(r.properties.spec))
local h2 = r.layers[2]
log("reload head anchor", tostring(h2.properties.anchor))
log("reload head box", tostring(h2.properties.box))
log("reload head size", tostring(h2.properties.size))
log("reload head ramp", json.encode(h2.properties.palette_ramp))
log("reload head data/color", h2.data .. " " .. tostring(h2.color.green))
local c3 = h2:cel(3)
log("reload cel3 props", J(c3.properties))
log("raw json.encode(cel.properties) -> #returns", select("#", json.encode(c3.properties)))
log("type(cel.properties)", type(c3.properties))
log("json.encode(Point) -> #returns", select("#", json.encode(Point(1,2))))
log("json.encode({p=Point}) ->", tostring(json.encode({ p = Point(1,2) })))
log("reload cel3 ai props", J(c3.properties("ai")))
log("reload cel3 data", c3.data)
log("reload cel1 props (should be empty)", J(h2:cel(1).properties))
log("reload arm f4 zIndex", r.layers[3]:cel(4).zIndex)
log("reload walk tag", r.tags[2].name .. " " .. r.tags[2].fromFrame.frameNumber .. "-" .. r.tags[2].toFrame.frameNumber .. " " .. J(r.tags[2].properties))
log("reload idle aniDir", r.tags[1].aniDir)
log("reload durations", r.frames[1].duration .. "," .. r.frames[3].duration)
local rs = r.slices[1]
log("reload slice", rs.name .. " " .. tostring(rs.bounds) .. " pivot " .. tostring(rs.pivot) .. " center " .. tostring(rs.center) .. " props " .. J(rs.properties))
