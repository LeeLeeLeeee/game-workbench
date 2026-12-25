import { spawn } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { SNAKE, writeSnakeGame, type SnakeGame } from '../fixtures/snake-game'
import { STATUS_SAMPLES } from '../../src/shared/status/status'
import { requirePrereqs } from '../fixtures/test-prereqs'

const godot = requirePrereqs('godot').godot ?? ''

async function play(what: string, game: SnakeGame = {}, { fps = 60, files = {} }: { fps?: number; files?: Record<string, string> } = {}): Promise<string> {
  const root = mkdtempSync(join(tmpdir(), 'wb-snake-'))
  try {
    writeSnakeGame(root, game)
    copyFileSync(join(__dirname, '../fixtures/snake-trail.gd'), join(root, 'test.gd'))
    for (const [file, text] of Object.entries(files)) writeFileSync(join(root, file), text)
    const output = await new Promise<string>((done) => {
      const run = spawn(godot, ['--headless', '--path', root, '--fixed-fps', String(fps), '--quit-after', '20000', '--script', 'res://test.gd', '--', what], { timeout: 60_000 })
      let text = ''
      for (const stream of [run.stdout, run.stderr]) stream.on('data', (data) => { text += data })
      run.on('close', () => done(text))
    })
    expect(output).not.toMatch(/SCRIPT ERROR|Parse Error|FAILED/)
    expect(output).toContain('SNAKE_OK')
    return output
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

// W219: the body follows the way the head walked, joined to within 1 px of the pictures.
it.concurrent.each([1, 1.5])('keeps the pieces joined on the way the head walked (scale %s)', async (scale) => {
  await play('shape', { scale, rooms: ['open'] })
})

it.concurrent('lets the body out as it walks and keeps it out of walls when it is pushed', async () => {
  await play('tight', { rooms: ['tight'] })
})

it.concurrent('turns straight back between walls without coming apart', async () => {
  await play('back', { rooms: ['corner'] })
})

it.concurrent('is hit on the head only, moves whole when pushed and goes whole when felled', async () => {
  expect(await play('hits', { rooms: ['open'] })).toContain('BOX [P: (-16.0, -16.0), S: (32.0, 32.0)]')
  expect(await play('hits', { rooms: ['open'], scale: 1.5, trail: { enabled: true, box: [-10, -8, 12, 9] } })).toContain('BOX [P: (-15.0, -12.0), S: (33.0, 25.5)]')
})

it.concurrent('has one shadow, and the colours of a status on every piece', async () => {
  await play('looks', { rooms: ['open'], settings: { shadow: true, weapon: 'sword' }, status: STATUS_SAMPLES.ice })
})

it.concurrent('goes on by its own dash', async () => {
  await play('dash', { rooms: ['open'], bite: { kind: 'dash', combat: { dashDistance: 60, dashMs: 200 } }, settings: { sight: 99, speed: 80 } })
})

it.concurrent('goes the same way at 30, 60 and 120 frames a second', async () => {
  const ways = await Promise.all([30, 60, 120].map(async (fps) => /CHASE (.*)/.exec(await play('chase', { rooms: ['corner'], settings: { sight: 99, speed: 80 } }, { fps }))?.[1]))
  expect(ways[0]).toBeTruthy()
  expect(ways[1]).toBe(ways[0])
  expect(ways[2]).toBe(ways[0])
})

it.concurrent('plays as before when it is off or its parts are wrong', async () => {
  const wrong: SnakeGame[] = [
    { trail: null }, { trail: { enabled: false } }, { asset: null },
    { asset: { ...SNAKE, count: 2 } }, { asset: { ...SNAKE, head: { ...SNAKE.head, back: [16, 16] } } },
    { asset: { ...SNAKE, tail: { ...SNAKE.tail, front: [0, 8] } } }, { asset: { ...SNAKE, body: { ...SNAKE.body, front: [18, 9] } } },
    { asset: { ...SNAKE, head: { ...SNAKE.head, width: 30 } } }, { trail: { enabled: true, count: 2 } }
  ]
  for (const game of wrong) await play('plain', { ...game, rooms: ['open'] })
})

// WB_SNAKE_ROOM=<empty folder> writes the game there to open in Godot; WB_SNAKE_CHARACTER=<installed character folder>
// puts that snake in place of the drawn one, here and in the check below.
const character = process.env.WB_SNAKE_CHARACTER
it.runIf(process.env.WB_SNAKE_ROOM)('writes the game to look at', () => {
  const root = process.env.WB_SNAKE_ROOM!
  mkdirSync(root, { recursive: true })
  writeSnakeGame(root, { character, settings: { sight: 99, speed: 80, shadow: true } })
  copyFileSync(join(__dirname, '../fixtures/snake-trail.gd'), join(root, 'test.gd'))
})
it.runIf(character)('plays a snake made in aixel', async () => {
  await play('chase', { character, rooms: ['corner'], settings: { sight: 99, speed: 80 } })
  await play('real', { character, rooms: ['open'] })
  await play('hits', { character, rooms: ['open'] })
})

// The app's preview draws the same places from this file (tests/unit/snake-trail-stage.test.ts).
interface Pose { head: number; bodies: [number[], number[]][]; tail: [number[], number] }
it.concurrent('places the pieces where the preview was told', async () => {
  const cases = JSON.parse(readFileSync(join(__dirname, '../fixtures/snake-poses.json'), 'utf8')) as { trail: object; count: number; scale: number; turned: number | null; way: number[][]; pose: Pose }[]
  const output = await play('cases', { rooms: [] }, { files: { 'cases.json': JSON.stringify(cases.map((one) => ({ ...one, trail: { ...one.trail, count: one.count } }))) } })
  const placed = JSON.parse(/CASES (.*)/.exec(output)![1]) as Pose[]
  expect(placed).toHaveLength(cases.length)
  const flat = ({ head, bodies, tail }: Pose): number[] => [Math.cos(head), Math.sin(head), ...bodies.flat(2), ...tail[0], Math.cos(tail[1]), Math.sin(tail[1])]
  cases.forEach(({ pose }, i) => {
    const now = flat(placed[i])
    expect(now).toHaveLength(flat(pose).length)
    flat(pose).forEach((value, at) => expect(Math.abs(value - now[at])).toBeLessThan(0.01))
  })
})
