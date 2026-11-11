-- Test fixture (not part of partrig), from the review probe D: rename tag idle to a name with
-- path parts, as a person could type in Aseprite's Tag Properties dialog.
-- aseprite -b --script-param file=X.aseprite --script-param name=../../x --script rename_tag.lua
local spr = app.open(app.params.file)
for _, t in ipairs(spr.tags) do
  if t.name == "idle" then t.name = app.params.name end
end
spr:saveAs(app.params.file)
