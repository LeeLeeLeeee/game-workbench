import { spawn } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { expect, it } from 'vitest'
import { previewScripts } from '../../src/main/maker/roomRuntime'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''
const addon = join(__dirname, '../../../godot/addons/workbench_play')

// The game's own screen, the window it runs in, the project's stretch, and how many times the usual size the hearts are.
const games = [
  { name: 'small', screen: [480, 270], window: [480, 270], stretch: false, times: 1, text: 16 },
  { name: 'large', screen: [1920, 1080], window: [1920, 1080], stretch: false, times: 4, text: 44 },
  { name: 'large, seen from above', view: 'top-down', screen: [1920, 1080], window: [1920, 1080], stretch: false, times: 4, text: 44 },
  { name: 'small in a large window', screen: [480, 270], window: [1920, 1080], stretch: false, times: 1, text: 16 },
  { name: 'small stretched to a large window', screen: [480, 270], window: [1920, 1080], stretch: true, times: 1, text: 16 },
  { name: 'large in a small window', screen: [1920, 1080], window: [640, 360], stretch: false, times: 1, text: 16 },
  { name: 'tall', screen: [1080, 1920], window: [1080, 1920], stretch: false, times: 2, text: 22 },
  // The pixel screen enlarges the hearts with the room; its text is laid out in window pixels.
  { name: 'pixel screen', screen: [1920, 1080], window: [1920, 1080], stretch: false, pixel: true, times: 1, text: 44, shown: [480, 270, 1] },
  // Chosen on the game map: 960×540 is the game's own screen, and a room that fits it twice keeps the same pixels.
  ...[1, 2, 3].map(times => ({ name: `pixel screen, HUD ${times}`, screen: [960, 540], window: [960, 540], stretch: false,
    pixel: true, own: true, hud: times, times, text: 11 * times, shown: [960, 540, 1], view: 'side' })),
  { name: 'pixel screen of 960×540', screen: [960, 540], window: [1920, 1080], stretch: false, pixel: true, own: true, times: 1, text: 22, shown: [960, 540, 1] },
  { name: 'pixel screen with a 960×540 window written', screen: [960, 540], window: [1920, 1080], stretch: false, pixel: true, times: 1, text: 44, shown: [480, 270, 1] },
  { name: 'pixel screen with a placed piece', screen: [480, 270], window: [960, 540], stretch: false, pixel: true, placed: true, times: 1, text: 22, shown: [480, 270, 1] }
]

// W154 F2: without a screen of its own design, a game with a large screen shows hearts and text as large as a small one.
it.concurrent.each(games)('sizes hearts and text to the game\'s own screen: $name', async (game) => {
  const root = mkdtempSync(join(tmpdir(), 'wb-hud-size-'))
  const png = (path: string, width: number, height: number) => {
    const image = new PNG({ width, height, fill: true })
    image.data.fill(255)
    writeFileSync(join(root, path), PNG.sync.write(image))
  }
  try {
    writeFileSync(join(root, 'project.godot'), [
      '[application]', 'config/name="HUD size test"', '[display]',
      `window/size/viewport_width=${game.screen[0]}`, `window/size/viewport_height=${game.screen[1]}`,
      ...(game.stretch ? ['window/stretch/mode="canvas_items"'] : []),
      ...('pixel' in game ? ['[workbench_pixel_screen]', 'enabled=true'] : []), ...('own' in game ? ['own_size=true'] : []),
      ...('hud' in game ? [`hud_size=${game.hud}`, `hide_controls=${game.hud === 2}`] : []), ''
    ].join('\n'))
    if ('placed' in game) writeFileSync(join(root, 'workbench-screen.json'), JSON.stringify({
      version: 1, coin: { at: { left: 8, top: 26 } }
    }))
    mkdirSync(join(root, 'room'))
    for (const file of previewScripts) copyFileSync(join(addon, file), join(root, 'room', file))
    copyFileSync(join(__dirname, '../fixtures/hud-size.gd'), join(root, 'test.gd'))
    png('room/ground.png', 384, 160)
    png('hero.png', 16, 16)
    writeFileSync(join(root, 'room/room.tscn'), [
      '[gd_scene load_steps=2 format=3]', '', '[ext_resource type="Script" path="res://room/room_preview.gd" id="1"]',
      '', '[node name="RoomPreview" type="Node2D"]', 'script = ExtResource("1")', ''
    ].join('\n'))
    writeFileSync(join(root, 'room/map.json'), JSON.stringify({
      version: 2, size: [24, 10], view: game.view ?? 'side', tileSize: 16, pass: Array.from({ length: 10 }, (_, y) => (y < 8 ? '.' : '#').repeat(24)),
      ground: { file: 'ground.png', size: [384, 160] },
      actors: [{ asset: 'hero', at: [200, 'view' in game ? 120 : 128], tag: 'player', scale: 1, order: 0 }],
      items: [{ asset: 'gem', at: [40, 128], order: 1 }], itemAssets: { gem: { file: 'res://hero.png', anchor: [8, 16] } },
      actorAssets: { hero: { file: 'res://hero.png', size: [16, 16], anchor: [8, 16] } },
      exits: [{ id: 'gate', cell: [23, 7], opens: 'key' }]
    }))
    const output = await new Promise<string>((done) => {
      const run = spawn(godot, ['--headless', '--path', root, '--fixed-fps', '60', '--quit-after', '600', '--script', 'res://test.gd', '--', ...game.window.map(String)], { timeout: 30_000 })
      let text = ''
      for (const stream of [run.stdout, run.stderr]) stream.on('data', (data) => { text += data })
      run.on('close', () => done(text))
    })
    expect(output).not.toMatch(/SCRIPT ERROR|Parse Error/)
    const result = /HUD (\{.*\})/.exec(output)
    expect(result, output).not.toBeNull()
    expect(JSON.parse(result![1])).toEqual({
      heart: 14 * game.times, hearts_inside: true, info: game.text, door: game.text, pickups: game.text, notice: game.text,
      text_inside: true, apart: true, fell_inside: true,
      controls_offset: 'placed' in game ? 16 : 0, ...('shown' in game && { shown: game.shown })
    })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
