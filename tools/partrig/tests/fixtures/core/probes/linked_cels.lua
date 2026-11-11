local spr = app.open(app.params.file)
local arm
for _, l in ipairs(spr.layers) do if l.name == "arm" then arm = l end end
app.range.layers = { arm }
app.range.frames = { spr.frames[1], spr.frames[2] }
app.command.LinkCels()
local c1, c2 = arm:cel(1), arm:cel(2)
print("after link ids", c1.image.id, c2.image.id, "z", c1.zIndex, c2.zIndex, "props f2", c2.properties("partspec").note)
c2.position = Point(13, 11)
print("move f2 -> f1 pos", c1.position.x, c1.position.y, "f2", c2.position.x, c2.position.y)
spr:saveAs(app.params.out)
local s2 = app.open(app.params.out)
for _, l in ipairs(s2.layers) do if l.name == "arm" then arm = l end end
local d1, d2, d3 = arm:cel(1), arm:cel(2), arm:cel(3)
print("reopen ids", d1.image.id, d2.image.id, d3.image.id, "same12", d1.image.id == d2.image.id, "same13", d1.image.id == d3.image.id)
-- unlink f2 then move only f2
app.activeSprite = s2
app.range.layers = { arm }
app.range.frames = { s2.frames[2] }
app.command.UnlinkCel()
local e1, e2 = arm:cel(1), arm:cel(2)
e2.position = Point(14, 12)
print("after unlink ids", e1.image.id, e2.image.id, "f1", e1.position.x, e1.position.y, "f2", e2.position.x, e2.position.y)
