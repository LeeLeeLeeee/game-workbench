import { spawnSync } from 'node:child_process'
import { copyFileSync, cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { previewScripts } from '../../src/main/maker/roomRuntime'
import type { Art, CharacterArt } from '../../src/renderer/assets/character/characterArt'
import { pictureOf, type StatePictures } from '../../src/renderer/assets/character/stagePicture'
import { arenaRules } from '../../src/shared/arenaCombat'
import { fighterStats, type FighterTag } from '../../src/shared/characterSettings'
import { newCutClock, soundsDue } from '../../src/shared/motionSounds'
import { DEFAULT_SCENE } from '../../src/shared/play/types'
import { pickSound, soundPitch } from '../../src/shared/sounds'
import { stageBody, stepStage, type StageFighter, type StageWorld } from '../../src/shared/stageFight'
import type { MotionView } from '../../src/shared/types'
import { testSkill } from '../fixtures/character-game'
import { projectFiles } from '../fixtures/project-files'
import { requirePrereqs } from '../fixtures/test-prereqs'
import { wav } from '../fixtures/wav'

const godot = requirePrereqs('godot').godot ?? ''
const addon = join(__dirname, '../../../godot/addons/workbench_play')

/** A set input, and the numbers both sides pick files and pitches with. */
const RECORD = {
  numbers: Array.from({ length: 40 }, (_, at) => (at * 37 % 100) / 100),
  steps: [
    { keys: ['Right'], frames: 80 }, { keys: [], frames: 12 }, { keys: ['Left'], frames: 50 }, { keys: ['Left', 'Space'], frames: 4 }, { keys: ['Left'], frames: 80 }, { keys: [], frames: 12 },
    ...Array.from({ length: 4 }, () => [{ keys: ['Right'], frames: 4 }, { keys: [], frames: 9 }]).flat(), { keys: ['Space'], frames: 4 }, { keys: [], frames: 80 }
  ]
}
type Heard = [ms: number, sound: string, volume: number, file: number, pitch: number]

/** What the app's stage plays for it: the volume tells the cut. */
function stageRecord(): Heard[] {
  const art = (name: string, count: number, extra: Partial<MotionView> = {}): Art =>
    ({ motion: { name, sheet: { frameWidth: 16, frameHeight: 16, frameCount: count }, ...extra }, ms: Array(count).fill(100), soles: [], feet: 16 }) as unknown as Art
  const step = (cut: number) => ({ cut, sound: 'step', volume: 60 + cut })
  const jump = art('점프', 5, { loop: false, grounded: [true, false, false, false, true], sounds: [{ cut: 0, sound: 'jump', volume: 60 }, { cut: 4, sound: 'land', volume: 64 }] })
  const pictures: StatePictures = {
    idle: art('대기', 6), move: art('뛰기', 6, { strides: Array(6).fill(15), sounds: [step(0), step(3)] }), land: null, hit: null, defeat: null, jump, fall: jump
  }
  const fighter = (tag: FighterTag): StageFighter => ({ tag, settings: { speed: 160 }, stats: fighterStats(tag, { speed: 160 }), skills: [], motions: [], rules: arenaRules('side', DEFAULT_SCENE),
    strides: true, lengths: { land: 0, settle: 100, fell: 100, hit: 0, defeat: 0 } })
  const world: StageWorld = { view: 'side', tile: 16, width: 1280, hero: stageBody(fighter('player'), 200, 1), enemy: stageBody(fighter('enemy'), 1200, -1), awake: false, still: true }
  const heard: Heard[] = [], clock = newCutClock(), shownFor = { name: '', since: 0 }
  let now = 0, used = 0, last = -1
  const number = () => RECORD.numbers[used++ % RECORD.numbers.length]
  for (const { keys, frames } of RECORD.steps) {
    const until = now + frames * 1000 / 60
    for (let jump = keys.includes('Space'); now < until; jump = false) {
      stepStage(world, { dx: keys.includes('Right') ? 1 : keys.includes('Left') ? -1 : 0, jump, skill: null })
      now++
      const shown = pictureOf(world.hero, { scale: 1, base: pictures.idle } as CharacterArt, pictures, now, shownFor, true)
      if (!shown.step) continue
      for (const { sound, volume } of soundsDue(clock, shown.art.motion.name, shown.art.ms.length, shown.art.motion.sounds ?? [], shown.step, now)) {
        if (sound !== 'step') { heard.push([now, sound, volume, 0, 1]); continue }
        last = pickSound(3, last, number())
        heard.push([now, sound, volume, last, soundPitch(8, number())])
      }
    }
  }
  return heard
}

/** Runs a test script in a game whose motions, skill and rooms have sounds, and gives what it printed. */
function play(script: string, clock: string[], silent = false): string {
  const root = mkdtempSync(join(tmpdir(), 'wb-motion-sounds-'))
  const { write, png } = projectFiles(root)
  try {
    write('project.godot', '[application]\nconfig/name="Sounds test"\n')
    write('title.tscn', '[gd_scene format=3]\n\n[node name="Title" type="Node"]\n')
    cpSync(addon, join(root, 'addons/workbench_play'), { recursive: true })
    copyFileSync(join(__dirname, '../fixtures', script), join(root, 'test.gd'))
    copyFileSync(join(__dirname, '../fixtures/sound-cases.json'), join(root, 'cases.json'))
    write('record.json', JSON.stringify(RECORD))
    const sound = (id: string, seconds: number, files = 1) => {
      const names = Array.from({ length: files }, (_, index) => index ? `source-${index + 1}.wav` : 'source.wav')
      for (const name of names) write(`assets/sounds/${id}/${name}`, wav(seconds))
      write(`assets/sounds/${id}/sound.json`, JSON.stringify({ version: files > 1 ? 2 : 1, id, name: id, file: names[0], ...(files > 1 ? { more: names.slice(1), pitch: 8 } : {}), loop: false }))
    }
    sound('step', 0.1, 3)
    for (const id of ['jump', 'land']) sound(id, 0.1)
    for (const id of ['song', 'other']) sound(id, 1)

    const frame = { frameWidth: 16, frameHeight: 16, frameCount: 6, durations: Array(6).fill(100), loop: true }
    const base = { ...frame, frameCount: 1, durations: [100] }
    const sounds = silent ? undefined : [0, 3].map((cut) => ({ cut, sound: 'step', volume: 60 + cut }))
    const walk = { ...frame, strides: [15, 15, 15, 15, 15, 15], sounds }
    const hero = { 기준그림: base, 대기: frame, 뛰기: walk, 걷기: walk, 위걷기: { ...frame, strides: walk.strides, of: '걷기', dir: 'n' }, 맞음: { ...frame, frameCount: 2, durations: [100, 80], loop: false },
      점프: { ...frame, frameCount: 5, durations: Array(5).fill(100), loop: false, grounded: [true, false, false, false, true], sounds: silent ? undefined : [{ cut: 0, sound: 'jump', volume: 60 }, { cut: 4, sound: 'land', volume: 64 }] } }
    const characters: Record<string, Record<string, typeof base>> = { hero, enemy: { 기준그림: base, 대기: frame, 걷기: walk }, plain: { 기준그림: base, 대기: frame, 걷기: { ...frame, sounds } as typeof base } }
    const directions = { set: 'top-down', base: 'e', drawn: ['e', 'n'], flip: { w: 'e' } }
    for (const [name, motions] of Object.entries(characters)) {
      write(`assets/characters/${name}/asset.json`, JSON.stringify({ version: 1, kind: 'character', motions, directions }))
      for (const [motion, entry] of Object.entries(motions)) png(`assets/characters/${name}/${motion}.png`, 16 * entry.frameCount, 16)
    }
    write('assets/skills/ring/skill.json', JSON.stringify(testSkill('ring', 'plain', { motion: '걷기', sounds: [{ at: 'frame', frame: 0, when: 'always', sound: 'song', volume: 100 }] })))
    write('workbench-characters.json', JSON.stringify({ version: 1, characters: { hero: { speed: 160 }, plain: { speed: 160 }, enemy: { speed: 80 } } }))

    const views = { side: { view: 'side', size: [80, 10] }, top: { view: 'top-down', size: [30, 20] } } as const
    const rooms = {
      side: { ...views.side, hero: 'hero' }, top: { ...views.top, hero: 'hero' }, plain: { ...views.top, hero: 'plain' },
      side_song: { ...views.side, hero: 'hero', music: { sound: 'song', volume: 40 } }, top_song: { ...views.top, hero: 'hero', music: { sound: 'song', volume: 80 } },
      side_other: { ...views.side, hero: 'hero', music: { sound: 'other', volume: 50 } }
    }
    for (const [name, { view, size, hero: player, ...room }] of Object.entries(rooms)) {
      const folder = `rooms/${name}`, [columns, rows] = size, ground = [columns * 16, rows * 16]
      for (const file of previewScripts) write(`${folder}/${file}`, readFileSync(join(addon, file)))
      png(`${folder}/ground.png`, ground[0], ground[1])
      write(`${folder}/room.tscn`, `[gd_scene load_steps=2 format=3]\n\n[ext_resource type="Script" path="res://${folder}/room_preview.gd" id="1"]\n\n[node name="RoomPreview" type="Node2D"]\nscript = ExtResource("1")\n`)
      const pass = Array.from({ length: rows }, (_, y) => Array.from({ length: columns }, (_, x) =>
        view === 'side' ? y >= 8 || x === 0 ? '#' : '.' : x === 29 ? '#' : '.').join(''))
      const actor = (asset: string) => ({ file: `res://assets/characters/${asset}/기준그림.png`, size: [16, 16], anchor: [8, 16] })
      const y = view === 'side' ? 128 : 100
      write(`${folder}/map.json`, JSON.stringify({
        version: 2, size, view, tileSize: 16, pass, ground: { file: 'ground.png', size: ground }, ...room,
        actors: [{ asset: player, at: [100, y], tag: 'player', scale: 1, order: 0 }, ...[300, 360, 420].map((x, order) => ({ asset: 'enemy', at: [x, y], tag: 'enemy', scale: 1, order: order + 1 }))],
        actorAssets: { [player]: actor(player), enemy: actor('enemy') }
      }))
    }
    const imported = spawnSync(godot, ['--headless', '--path', root, '--import'], { encoding: 'utf8', timeout: 90_000 })
    expect(imported.status, imported.stdout + imported.stderr).toBe(0)
    const run = spawnSync(godot, ['--headless', '--path', root, ...clock, '--script', 'res://test.gd'], { encoding: 'utf8', timeout: 90_000 })
    const output = run.stdout + run.stderr
    expect(run.status, output).toBe(0)
    expect(output).not.toMatch(/SCRIPT ERROR|Parse Error|FAILED/)
    return output
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

// W202: sounds on the cuts of a motion, sounds of several files and a room's music.
it('plays the sounds of the cuts a body enters, in turn, and one music from room to room', () => {
  expect(play('motion-sounds.gd', ['--fixed-fps', '60'])).toContain('MOTION_SOUNDS_OK')
})

/** Measured in real time from what the game sends to the speakers. */
it('is heard, with the pixel screen on too, and fades between rooms', () => {
  const output = play('sound-loudness.gd', [])
  const row = JSON.parse(/^LOUD (.*)$/m.exec(output)?.[1] ?? 'null') as { cut: [number, number]; skill: [number, number]; silent: number; music: number; fade: number[] }
  // [pixel screen off, on]
  for (const [off, on] of [row.cut, row.skill]) {
    expect(off, output).toBeGreaterThan(0.05)
    expect(on, output).toBeGreaterThan(off * 0.7)
  }
  expect(row.silent, output).toBe(0)
  expect(row.music, output).toBeGreaterThan(0.1)
  // Every 0.1 s after the change: half as loud on the way, silent after half a second.
  expect(row.fade.some((loud) => loud > row.music * 0.2 && loud < row.music * 0.8), output).toBe(true)
  expect(row.fade.slice(8).every((loud) => loud < 0.005), output).toBe(true)
})

it('plays what the stage of the app plays for the same input', () => {
  const output = play('sound-record.gd', ['--fixed-fps', '60'])
  const game = JSON.parse(/^HEARD (.*)$/m.exec(output)?.[1] ?? 'null') as Heard[], app = stageRecord()
  const what = (rows: Heard[]) => rows.map(([, sound, volume, file, pitch]) => `${sound} ${volume} ${file} ${pitch.toFixed(4)}`)
  expect(what(app)).toEqual(what(game))
  expect(app.length).toBeGreaterThan(12)
  // The game steps every 17 ms, the stage every 1.
  for (const [at, [ms]] of game.entries()) expect(Math.abs(ms - app[at][0]), JSON.stringify([game[at], app[at]])).toBeLessThan(40)
})

/** silent-game.json: every fifth frame, written by the add-on of 7ccf1204, before there were sounds on cuts. */
it('leaves a game without the new values as it was', () => {
  const output = play('silent-game.gd', ['--fixed-fps', '60'], true)
  const before: unknown = JSON.parse(readFileSync(join(__dirname, '../fixtures/silent-game.json'), 'utf8'))
  expect(JSON.parse(/^ROWS (.*)$/m.exec(output)?.[1] ?? 'null')).toEqual(before)
  expect(output).toContain('AUDIO 0 false')
})
