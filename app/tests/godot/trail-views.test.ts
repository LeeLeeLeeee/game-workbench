import { spawn } from 'node:child_process'
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { TrailSettings } from '../../src/shared/characterSettings'
import { snakeHurtbox } from '../../src/shared/characterStage'
import { readMovementTrail } from '../../src/shared/snakeTrail'
import { SNAKE, type SnakeGame } from '../fixtures/snake-game'
import { requirePrereqs } from '../fixtures/test-prereqs'
import { VIEW_ROOMS, writeViewGame } from '../fixtures/trail-view-game'
import { WALKERS } from '../fixtures/walk-game'

const BOX: NonNullable<TrailSettings['box']> = [-8, -10, 14, 12]
const godot = requirePrereqs('godot').godot ?? ''

async function play(what: string, room: string, kind: 'snake' | 'walk', game: SnakeGame = {}): Promise<string> {
  const root = mkdtempSync(join(tmpdir(), 'wb-views-'))
  try {
    writeViewGame(root, kind, { ...game, rooms: [room] })
    copyFileSync(join(__dirname, '../fixtures/trail-views.gd'), join(root, 'test.gd'))
    const output = await new Promise<string>((done) => {
      const run = spawn(godot, ['--headless', '--path', root, '--fixed-fps', '60', '--quit-after', '20000', '--script', 'res://test.gd', '--', what, room], { timeout: 90_000 })
      let text = ''
      for (const stream of [run.stdout, run.stderr]) stream.on('data', (data) => { text += data })
      run.on('close', () => done(text))
    })
    expect(output).not.toMatch(/SCRIPT ERROR|Parse Error|FAILED/)
    expect(output).toContain('VIEWS_OK')
    return output
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

// W223: the room and the fight handle a snake and a walker in quarter and side rooms as they do from above.
describe.each(['snake', 'walk'] as const)('a %s', (kind) => {
  const parts = [{ character: 'fist', at: [6, -20] }, { character: 'fist', at: [6, 12], facing: 'left' }]
  it.concurrent.each(['quarter', 'raised', 'side', 'left'])('is one picture standing on its place (%s)', async (room) => {
    await play('looks', room, kind)
  })
  it.concurrent.each(['quarter', 'raised', 'side', 'left'])('is hit on its one part from both sides (%s)', async (room) => {
    for (const game of [{}, { trail: { enabled: true, box: BOX, walkBox: BOX }, scale: 1.5 }]) {
      const output = await play('hits', room, kind, { settings: { hp: 9 }, ...game })
      // The app's skill screen and its check hit the same place.
      const asset = readMovementTrail(kind === 'walk' ? WALKERS.six : SNAKE)!
      const box = snakeHurtbox({ role: 'enemy', trail: { ...asset, images: { head: '', body: '', tail: '' } }, gameScale: game.scale ?? 1 }, { trail: game.trail ?? { enabled: true } }, VIEW_ROOMS[room].view)!
      const area = JSON.parse(/AREA (.*)/.exec(output)![1]) as number[]
      const told = [room === 'left' ? -box.x - box.width : box.x, box.y, box.width, box.height]
      told.forEach((value, i) => expect(Math.abs(value - area[i]), `${told} ${area}`).toBeLessThan(0.01))
    }
  })
  it.concurrent.each(['quarter', 'corner', 'side', 'left'])('comes at the hero, brings it down and stands there again (%s)', async (room) => {
    await play('chase', room, kind, { settings: { sight: 99, speed: 80 } })
  })
  it.concurrent.each(['quarter', 'side'])('is pushed and felled whole (%s)', async (room) => {
    await play('fells', room, kind)
  })
  it.concurrent.each(['quarter', 'raised', 'side'])('keeps its hands and its weapon in their place (%s)', async (room) => {
    await play('holds', room, kind, { scale: 1.5, settings: { weapon: 'sword', shadow: true, parts } })
  })
  it.concurrent('comes up a stair and strikes there', async () => {
    await play('climbs', 'raised', kind, { settings: { sight: 99, speed: 80 } })
  })
  it.concurrent('hurts by touch from the side', async () => {
    await play('touch', 'side', kind, { settings: { touch: true } })
  })
  it.concurrent('flies whole and comes down when it is felled in the air', async () => {
    await play('flies', 'drop', kind, { settings: { fly: true, sight: 99, speed: 80 } })
  })
  it.concurrent('stops its dash at a wall', async () => {
    await play('dashes', 'walled', kind, { settings: { sight: 1 }, bite: { kind: 'dash', combat: { dashDistance: 160, dashMs: 200 } } })
  })
  it.concurrent('falls and lands', async () => {
    await play('drop', 'drop', kind)
  })
})

// WB_VIEW_CHARACTER=<installed character folder> plays parts made in aixel in every room.
const character = process.env.WB_VIEW_CHARACTER
it.runIf(character).each(['quarter', 'raised', 'side', 'left'])('plays parts made in aixel (%s)', async (room) => {
  for (const what of ['looks', 'fells', 'chase']) await play(what, room, 'snake', { character, settings: { hp: 3, sight: 99, speed: 80 } })
})
