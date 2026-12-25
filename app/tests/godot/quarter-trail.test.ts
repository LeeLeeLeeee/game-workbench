import { spawn } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { QUARTER_WALKERS, writeQuarterGame, type QuarterGame } from '../fixtures/quarter-trail'
import { requirePrereqs } from '../fixtures/test-prereqs'
import { WALKERS } from '../fixtures/walk-game'

const godot = requirePrereqs('godot').godot ?? ''
const LOG = process.env.WB_QUARTER_LOG

async function play(what: string, game: QuarterGame, { fps = 60, files = {} }: { fps?: number; files?: Record<string, string> } = {}): Promise<string> {
  const root = mkdtempSync(join(tmpdir(), 'wb-quarter-'))
  try {
    writeQuarterGame(root, game)
    copyFileSync(join(__dirname, '../fixtures/quarter-trail.gd'), join(root, 'test.gd'))
    for (const [file, text] of Object.entries(files)) writeFileSync(join(root, file), text)
    const output = await new Promise<string>((done) => {
      const run = spawn(godot, ['--headless', '--path', root, '--fixed-fps', String(fps), '--quit-after', '20000', '--script', 'res://test.gd', '--', what], { timeout: 60_000 })
      let text = ''
      for (const stream of [run.stdout, run.stderr]) stream.on('data', (data) => { text += data })
      run.on('close', () => done(text))
    })
    if (LOG && !what.endsWith('cases')) writeFileSync(LOG, `== ${what} ${game.kind} count=${(game.asset as { count?: number })?.count ?? ''} fps=${fps}\n${output}\n`, { flag: 'a' })
    expect(output).not.toMatch(/SCRIPT ERROR|Parse Error|FAILED/)
    expect(output).toContain('QUARTER_OK')
    return output
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

// W223: on the floor of a quarter room, drawn at half height, by the same steps and the same way as from above.
const walkers = Object.entries({ ...QUARTER_WALKERS, 'six (made for a room seen from above)': WALKERS.six })
it.concurrent.each(walkers)('walks every way on %s legs without a foot sliding', async (_, asset) => {
  await play('legs_straight', { kind: 'walk', asset, rooms: ['wide'] })
})

it.concurrent.each(['six', 'eight'] as const)('shifts its weight over %s legs and settles on stopping', async (count) => {
  await play('legs_weight', { kind: 'walk', asset: QUARTER_WALKERS[count], rooms: ['wide'] })
})

it.concurrent.each(walkers)('turns on %s legs and stays whole when pushed', async (_, asset) => {
  await play('legs_turns', { kind: 'walk', asset, rooms: ['wide'] })
  await play('legs_push', { kind: 'walk', asset, rooms: ['wide'] })
})

it.concurrent.each(walkers)('keeps %s feet out of walls and on the height of their own floor', async (_, asset) => {
  await play('legs_walls', { kind: 'walk', asset, rooms: ['corner'] })
  await play('legs_steps', { kind: 'walk', asset, rooms: ['steps'] })
})

it.concurrent.each([1, 1.5])('lays a snake along its way, shorter up the screen (scale %s)', async (scale) => {
  await play('snake_shape', { kind: 'snake', scale, rooms: ['wide'] })
})

it.concurrent('keeps a snake whole between walls and on stairs', async () => {
  await play('snake_push', { kind: 'snake', rooms: ['corner'] })
  await play('snake_steps', { kind: 'snake', rooms: ['steps'] })
})

it.concurrent.each(['walk', 'snake'] as const)('stands on its mark, with one shadow, in both kinds of quarter room (%s)', async (kind) => {
  await play('looks', { kind, rooms: ['open', 'steps'], settings: { shadow: true } })
})

it.concurrent.each(['walk', 'snake'] as const)('goes the same way at 30, 60 and 120 frames a second (%s)', async (kind) => {
  const ways = await Promise.all([30, 60, 120].map(async (fps) => /CHASE (.*)/.exec(await play('chase', { kind, rooms: ['corner'], settings: { sight: 99, speed: 80 } }, { fps }))?.[1]))
  expect(ways[0]).toBeTruthy()
  expect(ways[1]).toBe(ways[0])
  expect(ways[2]).toBe(ways[0])
})

// The app's previews go to the same places from these files. WB_QUARTER_POSES=1 writes their poses anew: a change that
// moves anything in a quarter room needs that.
it.concurrent.each(['walk', 'snake'] as const)('stands where the preview was told (%s)', async (kind) => {
  const file = join(__dirname, `../fixtures/${kind}-poses-quarter.json`)
  const cases = JSON.parse(readFileSync(file, 'utf8')) as { name: string; poses?: unknown }[]
  const output = await play(`${kind}_cases`, { kind, rooms: ['wide'] }, { files: { 'cases.json': JSON.stringify(cases.map((one) => ({ ...one, poses: undefined }))) } })
  const now = JSON.parse(/CASES (.*)/.exec(output)![1]) as unknown[]
  if (process.env.WB_QUARTER_POSES) {
    writeFileSync(file, `[\n${cases.map((one, i) => JSON.stringify({ ...one, poses: now[i] })).join(',\n')}\n]\n`)
    return
  }
  const same = (a: unknown, b: unknown, where: string): void => {
    if (typeof a === 'number' && typeof b === 'number') return void expect(Math.abs(a - b), where).toBeLessThan(0.01)
    if (a === null || typeof a !== 'object') return void expect(b, where).toEqual(a)
    expect(Object.keys(b as object), where).toEqual(Object.keys(a))
    for (const [key, value] of Object.entries(a)) same(value, (b as Record<string, unknown>)[key], `${where}.${key}`)
  }
  cases.forEach(({ name, poses }, i) => same(poses, now[i], name))
})

// WB_QUARTER_ROOM=<folder> writes a walking and a snake game there to open in Godot or to draw (args shots <folder> <room>).
it.runIf(process.env.WB_QUARTER_ROOM)('writes the games to look at', () => {
  for (const [name, asset] of [...Object.entries(QUARTER_WALKERS), ['above', WALKERS.six], ['snake', undefined]] as const) {
    const root = join(process.env.WB_QUARTER_ROOM!, name)
    if (!existsSync(root)) mkdirSync(root, { recursive: true })
    writeQuarterGame(root, { kind: name === 'snake' ? 'snake' : 'walk', asset, settings: { sight: 99, speed: 60, shadow: true } })
    copyFileSync(join(__dirname, '../fixtures/quarter-trail.gd'), join(root, 'test.gd'))
  }
})
