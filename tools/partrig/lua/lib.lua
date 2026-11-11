-- Shared helpers for partrig Lua scripts. Loaded with dofile(app.params.lib).
-- Values reach Lua only through in.json; nothing is spliced into Lua source.
local M = {}

function M.read_json(path)
  local f = assert(io.open(path, "r"))
  local s = f:read("a")
  f:close()
  return json.decode(s)
end

function M.write_json(path, t)
  local f = assert(io.open(path, "w"))
  f:write(json.encode(t))
  f:close()
end

-- json.decode returns JsonObj userdata: pairs() walks objects only (arrays yield nothing),
-- # counts both, numbers are floats. Properties need plain tables with integers (spec 3-2).
function M.fromjson(v)
  local t = type(v)
  if t == "number" then return math.tointeger(v) or v end
  if t ~= "userdata" then return v end
  local out, is_obj = {}, false
  for k, x in pairs(v) do
    is_obj = true
    if x ~= nil then out[k] = M.fromjson(x) end
  end
  if is_obj then return out end
  for i = 1, #v do out[i] = M.fromjson(v[i]) end
  return out
end

-- Aseprite properties -> plain tables (Point/Rectangle/Size become small tables).
function M.plain(v)
  local t = type(v)
  if t ~= "userdata" and t ~= "table" then return v end
  if t == "userdata" then
    local s = tostring(v)
    if s:find("^Point") then return { x = v.x, y = v.y } end
    if s:find("^Rectangle") then return { x = v.x, y = v.y, w = v.width, h = v.height } end
    if s:find("^Size") then return { w = v.width, h = v.height } end
  end
  local out = {}
  for k, x in pairs(v) do out[k] = M.plain(x) end
  return out
end

function M.props(obj, ns)
  if ns then return M.plain(obj.properties(ns)) end
  return M.plain(obj.properties)
end

-- set: {key: value}, unset: [key]
function M.apply_props(p, set, unset)
  if set then for k, v in pairs(set) do p[k] = v end end
  if unset then for _, k in ipairs(unset) do p[k] = nil end end
end

function M.fail(code, message, details)
  error({ code = code, message = message, details = details or {} }, 0)
end

function M.layer(spr, name)
  for _, l in ipairs(spr.layers) do
    if l.name == name then return l end
  end
  M.fail("E_NOT_FOUND", "no layer " .. tostring(name), { kind = "layer", name = name })
end

function M.hex_bytes(s)
  return (s:gsub("..", function(h) return string.char(tonumber(h, 16)) end))
end

function M.bytes_hex(s)
  return (s:gsub(".", function(c) return string.format("%02x", c:byte()) end))
end

function M.color(hex)
  local r, g, b = tonumber(hex:sub(2, 3), 16), tonumber(hex:sub(4, 5), 16), tonumber(hex:sub(6, 7), 16)
  local a = 255
  if #hex >= 9 then a = tonumber(hex:sub(8, 9), 16) end
  return Color { r = r, g = g, b = b, a = a }
end

function M.color_hex(c)
  return string.format("#%02x%02x%02x%02x", c.red, c.green, c.blue, c.alpha)
end

function M.tile_of(cel)
  local v = cel.image:getPixel(0, 0)
  return app.pixelColor.tileI(v), app.pixelColor.tileF(v)
end

-- Run main(input) and always write out.json: {ok:true,...} or {ok:false,error}.
function M.run(main)
  local input = M.fromjson(M.read_json(app.params["in"]))
  local ok, res = xpcall(main, function(e)
    if type(e) == "table" then return e end
    return { code = "E_LUA", message = tostring(e), details = { traceback = debug.traceback() } }
  end, input)
  if ok then
    res = res or {}
    res.ok = true
    M.write_json(app.params.out, res)
  else
    M.write_json(app.params.out, { ok = false, error = res })
  end
end

return M
