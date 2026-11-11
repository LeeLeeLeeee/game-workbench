-- ase_apply.lua: open a copy of an old 4-pose draft.aseprite (already open via CLI), make sure it has N frames
-- (Sprite:newFrame copies), replace each listed cel by a copy of a reused key cel, apply the per-pixel edits with
-- Image:drawPixel, set durations + tag, save.   usage: aseprite -b <copy.aseprite> --script-param job=<job.json> --script ase_apply.lua
-- job: {out, frames:[{index, copyOf, edits:[[x,y,r,g,b,a],..]}], durations:{"1":ms,..}, tag:{name,from,to,repeats}|null, drop_tags:true}
local f = assert(io.open(app.params["job"], "r"))
local job = json.decode(f:read("a"))
f:close()
local spr = app.sprite
assert(spr, "no sprite open")
local layer = spr.layers[1]
local n0 = #spr.frames
local want = 0
for _, fr in ipairs(job.frames) do if fr.index > want then want = fr.index end end
local keys = {}
for j = 1, n0 do keys[j] = Image(layer:cel(j).image) end          -- untouched copies of the reused keys
while #spr.frames < want do spr:newFrame(#spr.frames) end            -- new frames are Aseprite copies of the last frame
local px = app.pixelColor
local total = 0
for _, fr in ipairs(job.frames) do
  local cel = layer:cel(fr.index)
  cel.image = Image(keys[fr.copyOf])                                 -- start from the reused key
  local img = cel.image
  for _, e in ipairs(fr.edits) do
    img:drawPixel(e[1], e[2], px.rgba(e[3], e[4], e[5], e[6]))      -- explicit pixel edit inside Aseprite
    total = total + 1
  end
end
for k, ms in pairs(job.durations or {}) do spr.frames[tonumber(k)].duration = ms / 1000 end
if job.drop_tags then
  while #spr.tags > 0 do spr:deleteTag(spr.tags[1]) end
end
if job.tag then
  local t = spr:newTag(job.tag.from, job.tag.to)
  t.name = job.tag.name
  if job.tag.repeats then pcall(function() t.repeats = job.tag.repeats end) end
end
spr:saveAs(job.out)
print(string.format("saved %s frames=%d edits=%d", job.out, #spr.frames, total))
