import { spawn } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { STATUS_SAMPLES } from '../../src/shared/status/status'
import { SNAKE } from '../fixtures/snake-game'
import { requirePrereqs } from '../fixtures/test-prereqs'
import { WALKERS, writeWalkGame, type WalkGame } from '../fixtures/walk-game'

const godot = requirePrereqs('godot').godot ?? ''
const LOG = process.env.WB_WALK_LOG

async function play(what: string, game: WalkGame = {}, { fps = 60, files = {} }: { fps?: number; files?: Record<string, string> } = {}): Promise<string> {
  const root = mkdtempSync(join(tmpdir(), 'wb-walk-'))
  try {
    writeWalkGame(root, game)
    copyFileSync(join(__dirname, '../fixtures/walk-trail.gd'), join(root, 'test.gd'))
    for (const [file, text] of Object.entries(files)) writeFileSync(join(root, file), text)
    const output = await new Promise<string>((done) => {
      const run = spawn(godot, ['--headless', '--path', root, '--fixed-fps', String(fps), '--quit-after', '20000', '--script', 'res://test.gd', '--', what], { timeout: 60_000 })
      let text = ''
      for (const stream of [run.stdout, run.stderr]) stream.on('data', (data) => { text += data })
      run.on('close', () => done(text))
    })
    if (LOG && what !== 'cases') writeFileSync(LOG, `== ${what} ${JSON.stringify({ ...game, asset: undefined })} count=${(game.asset as { count?: number })?.count ?? 6} fps=${fps}\n${output}\n`, { flag: 'a' })
    expect(output).not.toMatch(/SCRIPT ERROR|Parse Error|FAILED/)
    expect(output).toContain('WALK_OK')
    return output
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

// W222: feet stay where they were set down, whatever the number of legs, the speed and the way.
it.concurrent.each(Object.entries(WALKERS))('walks straight on %s legs without a foot sliding', async (_, asset) => {
  await play('straight', { asset, rooms: ['open'] })
})

it.concurrent.each(['six', 'eight'] as const)('shifts its weight across %s legs and settles on stopping', async (count) => {
  await play('weight', { asset: WALKERS[count], rooms: ['open'] })
})

it.concurrent('walks the same when it is placed larger', async () => {
  await play('straight', { scale: 1.5, rooms: ['open'] })
})

it.concurrent.each(Object.entries(WALKERS))('turns on %s legs without coming apart', async (_, asset) => {
  await play('turns', { asset, rooms: ['open'] })
})

it.concurrent('leaves its feet behind when it is pushed and steps after them', async () => {
  await play('push', { rooms: ['open'] })
})

it.concurrent.each(Object.entries(WALKERS))('keeps %s feet out of the walls of narrow ways', async (_, asset) => {
  await play('walls', { asset, rooms: ['corner'] })
})

it.concurrent('is hit on the body only and goes whole when felled', async () => {
  expect(await play('hits', { rooms: ['open'], trail: { enabled: true, box: [-2, -2, 2, 2] } })).toContain('BOX [P: (-20.0, -13.0), S: (40.0, 26.0)]')
  expect(await play('hits', { rooms: ['open'], scale: 1.5, trail: { enabled: true, stride: 30, box: [-2, -2, 2, 2], walkBox: [-10, -8, 12, 9] } })).toContain('BOX [P: (-15.0, -12.0), S: (33.0, 25.5)]')
})

it.concurrent('has one shadow and the colours of a status on every piece, and stands anew after a leap', async () => {
  await play('looks', { rooms: ['open'], settings: { shadow: true }, status: STATUS_SAMPLES.ice })
})

it.concurrent('dashes on its legs', async () => {
  await play('dash', { rooms: ['open'], bite: { kind: 'dash', combat: { dashDistance: 60, dashMs: 200 } }, settings: { sight: 99, speed: 80 } })
})

it.concurrent('goes the same way at 30, 60 and 120 frames a second', async () => {
  const ways = await Promise.all([30, 60, 120].map(async (fps) => /CHASE (.*)/.exec(await play('chase', { rooms: ['corner'], settings: { sight: 99, speed: 80 } }, { fps }))?.[1]))
  expect(ways[0]).toBeTruthy()
  expect(ways[1]).toBe(ways[0])
  expect(ways[2]).toBe(ways[0])
})

it.concurrent('plays as before when it is off or its parts are wrong', async () => {
  const six = WALKERS.six, [leg, ...legs] = six.legs
  const wrong: WalkGame[] = [
    { trail: null }, { trail: { enabled: false } }, { asset: null }, { trail: { enabled: true, stride: 0 } }, { trail: { enabled: true, stride: 257 } },
    { asset: { ...six, count: 5 } }, { asset: { ...six, count: 8 } }, { asset: { ...six, stride: 0 } }, { asset: { ...six, stride: 2.5 } }, { asset: { ...six, later: 1 } }, { asset: { ...six, kind: 'fly' } },
    { asset: { ...six, body: { width: 41, height: 26 } } }, { asset: { ...six, head: { ...six.head, back: six.head.front } } },
    { asset: { ...six, legs: [{ ...leg, bend: 0 }, ...legs] } }, { asset: { ...six, legs: [{ ...leg, hip: [40, 4] }, ...legs] } }, { asset: { ...six, legs: [{ ...leg, foot: [0, 1025] }, ...legs] } },
    { asset: { ...SNAKE } } // A snake with the leg pictures: their sizes do not match.
  ]
  for (const game of wrong) await play('plain', { ...game, rooms: ['open'] })
}, 120_000)

// WB_WALK_ROOM=<empty folder> writes the game there to open in Godot; WB_WALK_CHARACTER=<installed character folder>
// puts that character in place of the drawn one, here and in the check below.
const character = process.env.WB_WALK_CHARACTER
it.runIf(process.env.WB_WALK_ROOM)('writes the game to look at', () => {
  const root = process.env.WB_WALK_ROOM!
  mkdirSync(root, { recursive: true })
  const legs = (process.env.WB_WALK_LEGS ?? 'six') as keyof typeof WALKERS
  writeWalkGame(root, { character, asset: WALKERS[legs], settings: { sight: 99, speed: 60, shadow: true } })
  copyFileSync(join(__dirname, '../fixtures/walk-trail.gd'), join(root, 'test.gd'))
})
it.runIf(character)('plays legs made in aixel', async () => {
  await play('real', { character, rooms: ['open'] })
  await play('turns', { character, rooms: ['open'] })
  await play('walls', { character, rooms: ['corner'] })
  await play('chase', { character, rooms: ['corner'], settings: { sight: 99, speed: 80 } })
})

// The app's previews step to the same places from this file (tests/unit). WB_WALK_POSES=<cases.json> writes it anew from
// those inputs: a change in walk_trail.gd that moves anything needs that.
interface Pose { at: number[]; body: number[]; angle: number; mirror: number; group: number; gone: number; stepping: boolean; feet: number[][]; legs: [number[], number[], number[], number][] }
const poses = join(__dirname, '../fixtures/walk-poses.json')
it.concurrent('stands and steps where the preview was told', async () => {
  const given = process.env.WB_WALK_POSES
  const cases = JSON.parse(readFileSync(given ?? poses, 'utf8')) as { name: string; poses?: Pose[] }[]
  const output = await play('cases', { rooms: [] }, { files: { 'cases.json': JSON.stringify(cases.map((one) => ({ ...one, poses: undefined }))) } })
  const stepped = JSON.parse(/CASES (.*)/.exec(output)![1]) as Pose[][]
  if (given) writeFileSync(poses, `[\n${cases.map((one, i) => JSON.stringify({ ...one, poses: stepped[i] })).join(',\n')}\n]\n`)
  const flat = ({ at, body, angle, mirror, group, gone, stepping, feet, legs }: Pose): number[] =>
    [...at, ...body, Math.cos(angle), Math.sin(angle), mirror, group, gone, Number(stepping), ...feet.flat(), ...legs.flat(2)]
  if (!given) cases.forEach(({ name, poses: told }, i) => {
    expect(stepped[i], name).toHaveLength(told!.length)
    told!.forEach((pose, at) => {
      const now = flat(stepped[i][at])
      flat(pose).forEach((value, k) => expect(Math.abs(value - now[k]), `${name} ${at}`).toBeLessThan(0.01))
    })
  })
})
