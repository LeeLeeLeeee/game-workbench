-- Test fixture (not part of partrig), from the review probe C: change a candidate file outside
-- partrig (eye zIndex -1 in frame 3 = walk:1) and save over it.
-- aseprite -b --script-param file=X.aseprite --script tamper_cand.lua
local spr = app.open(app.params.file)
for _, l in ipairs(spr.layers) do
  if l.name == "eye" then l:cel(3).zIndex = -1 end
end
spr:saveAs(app.params.file)
