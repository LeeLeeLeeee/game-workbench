import { spawn } from 'node:child_process'
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { PNG } from 'pngjs'
import { expect } from 'vitest'
import { previewScripts } from '../../src/main/maker/roomRuntime'
import { WEAPON_POSES, WEAPON_POSE_ANGLES } from '../../src/shared/weapon'
import type { CharacterSettings, FighterValues } from '../../src/shared/characterSettings'

const addon = join(__dirname, '../../../godot/addons/workbench_play')

export interface TestActor { asset: string; at: [number, number]; tag: string; override?: FighterValues }
export interface TestRoom { view: 'side' | 'top-down' | 'quarter'; pass: string[]; tileSize?: number; actors: TestActor[]; more?: object }
export interface TestGame {
  /** Motion names of each character; every sheet is three 16×16 cuts of 100 ms, 기준그림 one. */
  characters: Record<string, string[]>
  skills?: object[]
  settings?: Record<string, CharacterSettings>
  /** Where each character's hand is, by motion. */
  hands?: Record<string, Record<string, object>>
  /** 16×16 weapons whose four poses are held at [3, 12]. */
  weapons?: string[]
  /** workbench-weapons.json: the skill and shots of each weapon. */
  arms?: Record<string, object>
  /** What each weapon adds to its holder's hits. */
  damage?: Record<string, { add: number; multiply: number }>
  /** 16×16 props and exit frames, at res://assets/<name>. */
  props?: string[]
  rooms: Record<string, TestRoom>
  /** Also writes each room as the game's own (generated/rooms), so that doors lead from one to another. */
  published?: boolean
}

/** A v2 skill on the 공격 motion: three cuts of 100 ms, striking on the second. */
export const testSkill = (id: string, character: string, changes: { kind?: string; combat?: object; [key: string]: unknown } = {}): object => {
  const { kind = 'melee', combat, ...rest } = changes
  return {
    version: 2, id, name: id, description: '', character, motion: '공격', activeStart: 1, activeEnd: 1, hitFrame: 1, damage: 1, cooldownMs: 300,
    staging: { hitstop: 0, flash: 0, knockback: 0, shake: 0, shakeMs: 0, screenFlash: 0, soundOffset: 0, volume: 0 }, effects: [],
    combat: { dashDistance: 0, dashMs: 100, hitstopTarget: 'both', stunMs: 0, recoveryMs: 0, knockMs: 100, knockEase: 'out', knockDirection: 'away',
      reaction: 'light', flashColor: '#ffffff', flashStrength: 0, delivery: { kind }, ...combat },
    hitboxes: kind === 'melee' || kind === 'dash' ? [{ id: 'front', from: 1, to: 1, group: 1, box: { x: 0, y: -12, width: 34, height: 24 } }] : [], ...rest
  }
}

/** Builds the game in a temporary folder, runs tests/fixtures/<script> in it, and expects `<ok>` and no FAILED line. */
export async function playTestGame(godot: string, game: TestGame, script: string, ok: string): Promise<string> {
  const root = mkdtempSync(join(tmpdir(), 'wb-character-game-'))
  const write = (path: string, content: string | Buffer): void => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), content)
  }
  const png = (path: string, width: number, height: number): void => {
    const image = new PNG({ width, height, fill: true })
    image.data.fill(255)
    write(path, PNG.sync.write(image))
  }
  try {
    write('project.godot', '[application]\nconfig/name="Character game test"\n')
    cpSync(addon, join(root, 'addons/workbench_play'), { recursive: true })
    copyFileSync(join(__dirname, script), join(root, 'test.gd'))
    const frame = { frameWidth: 16, frameHeight: 16, frameCount: 3, durations: [100, 100, 100], loop: true }
    for (const [name, motions] of Object.entries(game.characters)) {
      const entries = Object.fromEntries(motions.map((motion) => [motion, {
        ...(motion === '기준그림' ? { ...frame, frameCount: 1, durations: [100] } : frame), ...(game.hands?.[name]?.[motion] && { hand: game.hands[name][motion] }) }]))
      write(`assets/characters/${name}/asset.json`, JSON.stringify({ version: 1, kind: 'character', motions: entries }))
      for (const [motion, entry] of Object.entries(entries)) png(`assets/characters/${name}/${motion}.png`, 16 * entry.frameCount, 16)
    }
    for (const name of game.weapons ?? []) {
      write(`assets/characters/${name}/asset.json`, JSON.stringify({ version: 1, kind: 'item' }))
      png(`assets/characters/${name}/${name}.png`, 16, 16)
      png(`assets/characters/${name}/${name}.poses.png`, 64, 16)
      write(`assets/characters/${name}/item.json`, JSON.stringify({ size: 16, ...(game.damage?.[name] && { combat: { damage: game.damage[name], skills: [] } }), poseSet: { version: 1, sheet: `${name}.poses.png`, madeFor: 'hero',
        poses: Object.fromEntries(WEAPON_POSES.map((pose, cell) => [pose, { cell, grip: [3, 12], tip: [12, 3], angle: WEAPON_POSE_ANGLES[pose] }])) } }))
    }
    for (const skill of game.skills ?? []) write(`assets/skills/${(skill as { id: string }).id}/skill.json`, JSON.stringify(skill))
    for (const prop of game.props ?? []) {
      png(`assets/${prop}/${prop}.png`, 16, 16)
      write(`assets/${prop}/prop.json`, JSON.stringify({ anchor: [8, 16], footprint: [1, 1] }))
    }
    write('workbench-skills.json', JSON.stringify({ version: 1, skills: {} }))
    if (game.settings) write('workbench-characters.json', JSON.stringify({ version: 1, characters: game.settings }))
    if (game.arms) write('workbench-weapons.json', JSON.stringify({ version: 1, weapons: game.arms }))
    for (const [name, room] of Object.entries(game.rooms)) {
      const folder = `rooms/${name}`
      const tile = room.tileSize ?? 16
      const size = [room.pass[0].length, room.pass.length]
      const ground = room.view === 'quarter' ? [(size[0] + size[1]) * tile / 2, (size[0] + size[1]) * tile / 4] : [size[0] * tile, size[1] * tile]
      for (const file of previewScripts) write(`${folder}/${file}`, readFileSync(join(addon, file)))
      png(`${folder}/ground.png`, ground[0], ground[1])
      write(`${folder}/room.tscn`, [
        '[gd_scene load_steps=2 format=3]', '', `[ext_resource type="Script" path="res://${folder}/room_preview.gd" id="1"]`,
        '', '[node name="RoomPreview" type="Node2D"]', 'script = ExtResource("1")', ''
      ].join('\n'))
      const map = {
        version: 2, size, view: room.view, tileSize: tile, pass: room.pass, ground: { file: 'ground.png', size: ground },
        actors: room.actors.map((actor, order) => ({ scale: 1, order, ...actor })),
        actorAssets: Object.fromEntries(room.actors.map(({ asset }) => [asset, { file: `res://assets/characters/${asset}/기준그림.png`, size: [16, 16], anchor: [8, 16] }])),
        ...room.more
      }
      write(`${folder}/map.json`, JSON.stringify(map))
      if (game.published) write(`generated/rooms/${name}/published.tscn`, [
        '[gd_scene load_steps=2 format=3]', '', '[ext_resource type="Script" path="res://addons/workbench_play/room_preview.gd" id="1"]',
        '', '[node name="Room" type="Node2D"]', 'script = ExtResource("1")', `map_folder = "res://${folder}"`,
        `map_json = ${JSON.stringify(JSON.stringify({ ...map, roomId: name }))}`, ''
      ].join('\n'))
    }
    const output = await new Promise<string>((done) => {
      const run = spawn(godot, ['--headless', '--path', root, '--fixed-fps', '60', '--quit-after', '20000', '--script', 'res://test.gd'], { timeout: 60_000 })
      let text = ''
      for (const stream of [run.stdout, run.stderr]) stream.on('data', (data) => { text += data })
      run.on('close', () => done(text))
    })
    expect(output).not.toMatch(/SCRIPT ERROR|Parse Error|FAILED/)
    expect(output).toContain(ok)
    return output
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}
