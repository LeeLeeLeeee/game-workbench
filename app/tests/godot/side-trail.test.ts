import { spawn } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { SIDE_WALKERS, writeSideGame, type SideGame } from '../fixtures/side-trail'
import { requirePrereqs } from '../fixtures/test-prereqs'
import { WALKERS } from '../fixtures/walk-game'

const godot = requirePrereqs('godot').godot ?? ''
const LOG = process.env.WB_SIDE_LOG

async function play(what: string, game: SideGame, { fps = 60, files = {} }: { fps?: number; files?: Record<string, string> } = {}): Promise<string> {
  const root = mkdtempSync(join(tmpdir(), 'wb-side-trail-'))
  try {
    writeSideGame(root, game)
    copyFileSync(join(__dirname, '../fixtures/side-trail.gd'), join(root, 'test.gd'))
    for (const [file, text] of Object.entries(files)) writeFileSync(join(root, file), text)
    const output = await new Promise<string>((done) => {
      const run = spawn(godot, ['--headless', '--path', root, '--fixed-fps', String(fps), '--quit-after', '20000', '--script', 'res://test.gd', '--', what], { timeout: 60_000 })
      let text = ''
      for (const stream of [run.stdout, run.stderr]) stream.on('data', (data) => { text += data })
      run.on('close', () => done(text))
    })
    if (LOG && what !== 'cases') writeFileSync(LOG, `== ${what} ${JSON.stringify({ ...game, asset: undefined })} count=${(game.asset as { count?: number })?.count ?? '-'} fps=${fps}\n${output}\n`, { flag: 'a' })
    expect(output).not.toMatch(/SCRIPT ERROR|Parse Error|FAILED/)
    expect(output).toContain('SIDE_OK')
    return output
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

// W223: legs drawn from the side, and the ones made for a room seen from above.
const LEGS = Object.entries(SIDE_WALKERS)
const EVERY: [string, object][] = [...LEGS, ...Object.entries(WALKERS).map(([name, asset]): [string, object] => [`${name} from above`, asset])]

it.concurrent.each(EVERY)('walks a level floor on %s legs without a foot sliding', async (_, asset) => {
  await play('straight', { kind: 'walk', asset, rooms: ['flat'] })
})

it.concurrent('walks the same when it is placed larger', async () => {
  await play('straight', { kind: 'walk', scale: 1.5, rooms: ['flat'] })
})

it.concurrent.each(LEGS.filter(([, asset]) => asset.count >= 6))('loads the body and lands the %s feet at different times', async (_, asset) => {
  await play('weight', { kind: 'walk', asset, rooms: ['flat'] })
})

it.concurrent.each(EVERY)('turns round on %s legs with its feet where they are', async (_, asset) => {
  await play('turns', { kind: 'walk', asset, rooms: ['flat'] })
})

it.concurrent.each(LEGS)('sets %s feet on steps, edges and platforms', async (_, asset) => {
  await play('terrain', { kind: 'walk', asset, rooms: ['steps'] })
})

it.concurrent.each(LEGS)('falls and lands on %s legs', async (_, asset) => {
  await play('fall', { kind: 'walk', asset, rooms: ['ledge'] })
})

it.concurrent('crawls along the floor as a snake and turns round on it', async () => {
  await play('snake', { kind: 'snake', rooms: ['flat'] })
  await play('snake', { kind: 'snake', scale: 1.5, rooms: ['flat'] })
})

it.concurrent('hangs over an edge as a snake and follows its head down', async () => {
  await play('drape', { kind: 'snake', rooms: ['ledge'] })
})

it.concurrent('comes down beside a wall as a snake', async () => {
  await play('wall', { kind: 'snake', rooms: ['flat'] })
})

it.concurrent('is pushed aside on the floor', async () => {
  await play('push', { kind: 'walk', rooms: ['steps'] })
  await play('push', { kind: 'snake', rooms: ['steps'] })
})

it.concurrent('hangs in the air when it flies', async () => {
  await play('fly', { kind: 'walk', settings: { fly: true }, rooms: ['flat'] })
  await play('fly', { kind: 'snake', settings: { fly: true }, rooms: ['flat'] })
})

it.concurrent.each(['walk', 'snake'] as const)('goes the same way at 30, 60 and 120 frames a second: %s', async (kind) => {
  const ways = await Promise.all([30, 60, 120].map(async (fps) => /ALONE (.*)/.exec(await play('alone', { kind, rooms: ['steps'] }, { fps }))?.[1]))
  expect(ways[0]).toBeTruthy()
  expect(ways[1]).toBe(ways[0])
  expect(ways[2]).toBe(ways[0])
})

// The app's previews go to the same places from these files (tests/unit). WB_SIDE_POSES=1 writes what came of their
// inputs anew: a change in side_trail.gd that moves anything needs that.
it.concurrent.each(['walk', 'snake'] as const)('goes where the preview was told: %s', async (kind) => {
  const file = join(__dirname, `../fixtures/${kind}-poses-side.json`)
  const cases = JSON.parse(readFileSync(file, 'utf8')) as { name: string; poses?: object[] }[]
  const output = await play('cases', { kind, rooms: [] }, { files: { 'cases.json': JSON.stringify(cases.map((one) => ({ ...one, poses: undefined }))) } })
  const came = JSON.parse(/CASES (.*)/.exec(output)![1]) as object[][]
  if (process.env.WB_SIDE_POSES) return writeFileSync(file, `[\n${cases.map((one, i) => JSON.stringify({ ...one, poses: came[i] })).join(',\n')}\n]\n`)
  const flat = (value: unknown): unknown[] => value !== null && typeof value === 'object' ? Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).flatMap(([key, one]) => [key, ...flat(one)]) : [value]
  cases.forEach(({ name, poses }, i) => {
    expect(came[i], name).toHaveLength(poses!.length)
    poses!.forEach((pose, at) => {
      const now = flat(came[i][at]), told = flat(pose)
      expect(now, `${name} ${at}`).toHaveLength(told.length)
      told.forEach((value, k) => typeof value === 'number' ? expect(Math.abs(value - (now[k] as number)), `${name} ${at}`).toBeLessThan(0.01) : expect(now[k], `${name} ${at}`).toBe(value))
    })
  })
})

// WB_SIDE_ROOM=<empty folder> writes both games there to open in Godot.
it.runIf(process.env.WB_SIDE_ROOM)('writes the games to look at', () => {
  // WB_SIDE_CHARACTER=<installed character folder> adds that one, drawn as its asset.json says.
  const character = process.env.WB_SIDE_CHARACTER
  for (const [name, game] of Object.entries({ snake: { kind: 'snake' }, ...(character && { given: { kind: 'walk', character } }), ...Object.fromEntries(EVERY.map(([legs, asset]) => [legs.replaceAll(' ', '-'), { kind: 'walk', asset }])) } as Record<string, SideGame>)) {
    const root = join(process.env.WB_SIDE_ROOM!, name)
    mkdirSync(root, { recursive: true })
    writeSideGame(root, { ...game, settings: { shadow: true } })
    copyFileSync(join(__dirname, '../fixtures/side-trail.gd'), join(root, 'test.gd'))
  }
})
