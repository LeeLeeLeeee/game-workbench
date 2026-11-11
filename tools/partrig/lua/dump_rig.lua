-- dump_rig.lua: raw dump of a part-rig .aseprite file (spec 4-1 step 1).
-- in.json {file}; out.json {ok, aseprite, width, height, color_mode, transparent, palette,
-- props, layers, cels, frames, tags}. rig_build.py derives everything else.
local L = dofile(app.params.lib)

local MODES = { [ColorMode.RGB] = "rgb", [ColorMode.GRAY] = "gray", [ColorMode.INDEXED] = "indexed" }
local DIRS = { [AniDir.FORWARD] = "forward", [AniDir.REVERSE] = "reverse",
  [AniDir.PING_PONG] = "pingpong", [AniDir.PING_PONG_REVERSE] = "pingpong_reverse" }

L.run(function(input)
  local spr = app.open(input.file)
  if not spr then L.fail("E_NOT_PART_RIG", "cannot open file", { reasons = { "open failed" } }) end
  local D = {
    aseprite = tostring(app.version), width = spr.width, height = spr.height,
    color_mode = MODES[spr.colorMode] or "other", transparent = spr.transparentColor,
    palette = {}, props = L.props(spr, "partspec"), layers = {}, cels = {}, frames = {}, tags = {},
  }
  local pal = spr.palettes[1]
  for i = 0, #pal - 1 do D.palette[#D.palette + 1] = L.color_hex(pal:getColor(i)) end

  for li, l in ipairs(spr.layers) do
    local e = { index = li, name = l.name, visible = l.isVisible, group = l.isGroup,
      tilemap = l.isTilemap, opacity = l.opacity or 255,
      blend_normal = (l.blendMode == nil) or (l.blendMode == BlendMode.NORMAL),
      props = l.isGroup and {} or L.props(l, "partspec") }
    if l.isGroup then
      e.children = #l.layers
    elseif l.isTilemap then
      local ts = l.tileset
      local sz = ts.grid.tileSize
      e.tile_size = { sz.width, sz.height }
      e.tiles = {}
      for ti = 1, #ts - 1 do
        local t = ts:tile(ti)
        e.tiles[#e.tiles + 1] = { index = ti, variant = t.properties.variant,
          props = L.props(t, "partspec"), hex = L.bytes_hex(t.image.bytes) }
      end
    else
      -- image layer: histogram of used indices over distinct images (palette_reorder)
      local seen, hist = {}, {}
      for _, c in ipairs(l.cels) do
        if not seen[c.image.id] then
          seen[c.image.id] = true
          if spr.colorMode == ColorMode.INDEXED then
            for px in c.image:pixels() do
              local v = px()
              if v ~= spr.transparentColor then
                local k = tostring(v)
                hist[k] = (hist[k] or 0) + 1
              end
            end
          end
        end
      end
      e.used = hist
    end
    D.layers[#D.layers + 1] = e
    if not l.isGroup then
      for _, c in ipairs(l.cels) do
        local ce = { layer = li, frame = c.frameNumber, x = c.position.x, y = c.position.y,
          z = c.zIndex, opacity = c.opacity, image_id = c.image.id,
          w = c.image.width, h = c.image.height }
        if l.isTilemap then ce.tile, ce.flags = L.tile_of(c) end
        D.cels[#D.cels + 1] = ce
      end
    end
  end
  for _, f in ipairs(spr.frames) do D.frames[#D.frames + 1] = math.floor(f.duration * 1000 + 0.5) end
  for _, t in ipairs(spr.tags) do
    D.tags[#D.tags + 1] = { name = t.name, from = t.fromFrame.frameNumber, to = t.toFrame.frameNumber,
      direction = DIRS[t.aniDir] or "forward", ["repeat"] = t.repeats or 0 }
  end
  return D
end)
