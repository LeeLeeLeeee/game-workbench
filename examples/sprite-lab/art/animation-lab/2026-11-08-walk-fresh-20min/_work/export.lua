local spr = app.sprite
local dir = "/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-walk-fresh-20min/"
for i = 1, #spr.frames do
  local out = Image(spr.spec); out:drawSprite(spr, i)
  out:saveAs(string.format("%sframe-%02d.png", dir, i))
end
