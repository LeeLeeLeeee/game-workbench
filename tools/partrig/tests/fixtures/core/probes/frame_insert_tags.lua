local spr = app.open(app.params.file)
-- 1x2 eye grid
app.command.NewLayer{name="eye", tilemap=true, gridBounds=Rectangle(0,0,1,2)}
local eye = app.layer
local t = spr:newTile(eye.tileset)
local img = Image(1,2,ColorMode.INDEXED); img:drawPixel(0,0,1); img:drawPixel(0,1,1); t.image = img
print("eye tile size", eye.tileset.grid.tileSize.width, eye.tileset.grid.tileSize.height)
local function tags() local r = {} for _, tg in ipairs(spr.tags) do r[#r+1] = tg.name .. " " .. tg.fromFrame.frameNumber .. "-" .. tg.toFrame.frameNumber end return table.concat(r, ", ") end
print("tags before", tags(), "frames", #spr.frames)
spr:newEmptyFrame(3)   -- insert after idle's last frame (2) => new frame 3
print("after newEmptyFrame(3)", tags(), "frames", #spr.frames)
spr:newEmptyFrame(4)   -- insert inside walk (walk now 4-5) at 4
print("after newEmptyFrame(4)", tags(), "frames", #spr.frames)
spr:newEmptyFrame(#spr.frames + 1)   -- append after walk's last
print("after append", tags(), "frames", #spr.frames)
spr:deleteFrame(3)
print("after deleteFrame(3)", tags(), "frames", #spr.frames)
