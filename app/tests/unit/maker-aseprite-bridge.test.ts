import { existsSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PNG } from 'pngjs'
import { exportAnimationSheet, processAsepriteJob, sweepAsepriteJobs } from '../../src/main/maker/asepriteBridge'

let root: string
let job: string
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'wb-aseprite-')))
  job = join(root, randomUUID())
  mkdirSync(job)
})
afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(root, { recursive: true, force: true })
})
const result = (): unknown => JSON.parse(readFileSync(join(job, 'result.json'), 'utf8')) as unknown
const request = (value: object): string => {
  const path = join(job, 'request.json')
  writeFileSync(path, JSON.stringify({ version: 1, session: 'live', ...value }))
  return path
}

it('builds only the fixed Lua job, with validated PNG layers and no agent-supplied paths', async () => {
  const png = new PNG({ width: 2, height: 1 })
  writeFileSync(join(job, 'layer-0.png'), PNG.sync.write(png))
  const run = vi.fn(async (_args: string[]) => { writeFileSync(join(job, 'output.aseprite'), 'built') })
  await processAsepriteJob(root, request({ operation: 'build', canvas: [2, 1], palette: ['#123456'], layers: ['base'], script: '/evil.lua' }), 'live', '/repo/parts.lua', run)
  expect(result()).toEqual({ ok: true })
  expect(run).toHaveBeenCalledWith(['-b', '--script-param', `in=${join(job, 'in.json')}`, '--script', '/repo/parts.lua'])
  const payload = JSON.parse(readFileSync(join(job, 'in.json'), 'utf8')) as { layers: { name: string; png: string }[] }
  expect(payload.layers).toEqual([{ name: 'base', png: join(job, 'layer-0.png') }])
})

it.each(['expired', 'command', 'symlink', 'size', 'output'])('rejects invalid requests before starting Aseprite: %s', async (failure) => {
  const png = new PNG({ width: 2, height: 1 })
  writeFileSync(join(job, 'layer-0.png'), PNG.sync.write(png))
  if (failure === 'symlink') symlinkSync(join(job, 'layer-0.png'), join(job, 'source.aseprite'))
  if (failure === 'output') symlinkSync(join(job, 'layer-0.png'), join(job, 'output.aseprite'))
  const path = request({ operation: failure === 'symlink' ? 'export' : failure === 'command' ? 'exec' : 'build',
    session: failure === 'expired' ? 'old' : 'live', canvas: failure === 'size' ? [3, 1] : [2, 1], palette: ['#123456'], layers: ['base'] })
  const run = vi.fn(async (_args: string[]) => undefined)
  await processAsepriteJob(root, path, 'live', '/repo/parts.lua', run)
  expect(result()).toMatchObject({ ok: false })
  expect(run).not.toHaveBeenCalled()
})

it('keeps process diagnostics and ignores duplicate completion events', async () => {
  writeFileSync(join(job, 'source.aseprite'), 'aseprite')
  const path = request({ operation: 'export' })
  const run = vi.fn(async (_args: string[]) => { throw Object.assign(new Error('failed'), { code: 134, stdout: 'out', stderr: 'launchservicesd', signal: 'SIGABRT' }) })
  await processAsepriteJob(root, path, 'live', '/repo/parts.lua', run)
  expect(result()).toMatchObject({ ok: false, code: 134, stdout: 'out', stderr: 'launchservicesd' })
  await processAsepriteJob(root, path, 'live', '/repo/parts.lua', run)
  expect(run).toHaveBeenCalledTimes(1)
})

it('builds animation frames with their individual times using the fixed script', async () => {
  for (let i=0;i<2;i++) writeFileSync(join(job, `frame-${i}.png`), PNG.sync.write(new PNG({ width: 4, height: 4 })))
  const run = vi.fn(async (_args: string[]) => { writeFileSync(join(job, 'output.aseprite'), 'animation') })
  await processAsepriteJob(root, request({ operation: 'animation', canvas: [4, 4], palette: ['#123456'], durations: [80, 160] }), 'live', '/repo/parts.lua', run)
  expect(result()).toEqual({ ok: true })
  expect(JSON.parse(readFileSync(join(job, 'in.json'), 'utf8'))).toMatchObject({ frames: [
    { png: join(job, 'frame-0.png'), duration: 80 }, { png: join(job, 'frame-1.png'), duration: 160 }
  ] })
})

it('keeps time-only patches free of PNG inputs and returns a guarded drawing conflict', async () => {
  writeFileSync(join(job, 'source.aseprite'), 'aseprite')
  const png = PNG.sync.write(new PNG({ width: 4, height: 4 }))
  writeFileSync(join(job, 'frame-2.png'), png)
  writeFileSync(join(job, 'expected-2.png'), png)
  const run = vi.fn(async (_args: string[]) => { writeFileSync(join(job, 'conflict.json'), '{"frame":2}') })
  await processAsepriteJob(root, request({ operation: 'patch-frames', canvas: [4, 4], count: 2, frames: [
    { frame: 1, duration: 130, pixels: false }, { frame: 2, expected: true }
  ] }), 'live', '/repo/parts.lua', run)
  expect(result()).toEqual({ ok: true })
  expect(JSON.parse(readFileSync(join(job, 'in.json'), 'utf8')).frames).toEqual([
    { frame: 1, duration: 130 },
    { frame: 2, png: join(job, 'frame-2.png'), expected: join(job, 'expected-2.png') }
  ])
  expect(existsSync(join(job, 'output.aseprite'))).toBe(false)
})

it('restores one frame from the preserved draft with the fixed script, and refuses a frame outside the clip', async () => {
  writeFileSync(join(job, 'source.aseprite'), 'draft')
  writeFileSync(join(job, 'baseline.aseprite'), 'baseline')
  const run = vi.fn(async (_args: string[]) => { writeFileSync(join(job, 'output.aseprite'), 'restored') })
  await processAsepriteJob(root, request({ operation: 'restore-frames', canvas: [4, 4], count: 6, frame: 3, script: '/ignored.lua' }), 'live', '/repo/parts.lua', run)
  expect(result()).toEqual({ ok: true })
  expect(run).toHaveBeenCalledWith(['-b', '--script-param', `in=${join(job, 'in.json')}`, '--script', '/repo/restore_frames.lua'])
  expect(JSON.parse(readFileSync(join(job, 'in.json'), 'utf8'))).toEqual({
    source: join(job, 'source.aseprite'), baseline: join(job, 'baseline.aseprite'), file: join(job, 'output.aseprite'),
    mismatch: join(job, 'mismatch.json'), canvas: [4, 4], count: 6, frame: 3
  })
  job = join(root, randomUUID())
  mkdirSync(job)
  writeFileSync(join(job, 'source.aseprite'), 'draft')
  writeFileSync(join(job, 'baseline.aseprite'), 'baseline')
  const refused = vi.fn(async (_args: string[]) => undefined)
  await processAsepriteJob(root, request({ operation: 'restore-frames', canvas: [4, 4], count: 6, frame: 7 }), 'live', '/repo/parts.lua', refused)
  expect(result()).toMatchObject({ ok: false })
  expect(refused).not.toHaveBeenCalled()
})

it('builds a layered rig with its frame times and tags using the fixed script', async () => {
  const png = PNG.sync.write(new PNG({ width: 2, height: 1 }))
  for (const name of ['body-0.png', 'body-1.png', 'fx-1-0.png']) writeFileSync(join(job, name), png)
  const run = vi.fn(async (_args: string[]) => { writeFileSync(join(job, 'output.aseprite'), 'rig') })
  const tags = [{ name: 'idle', from: 1, to: 2 }]
  const path = request({ operation: 'rig-build', canvas: [2, 1], palette: ['#123456'], fx: ['fx_spark'],
    frames: [{ ms: 80, fx: [] }, { ms: 160, fx: [0], body: '/ignored.png' }], tags, script: '/ignored.lua' })
  await processAsepriteJob(root, path, 'live', '/repo/parts.lua', run)
  expect(result()).toEqual({ ok: true })
  expect(run).toHaveBeenCalledWith(['-b', '--script-param', `in=${join(job, 'in.json')}`, '--script', '/repo/build.lua'])
  expect(JSON.parse(readFileSync(join(job, 'in.json'), 'utf8'))).toEqual({
    file: join(job, 'output.aseprite'), canvas: [2, 1], palette: ['#123456'], fx: ['fx_spark'], tags,
    frames: [{ ms: 80, body: join(job, 'body-0.png'), fx: {} },
      { ms: 160, body: join(job, 'body-1.png'), fx: { fx_spark: join(job, 'fx-1-0.png') } }]
  })
})

it.each(['fx-index', 'fx-symlink', 'tag-range'])('rejects invalid rig input before running Aseprite: %s', async (failure) => {
  const body = join(job, 'body-0.png')
  const effect = join(job, 'fx-0-0.png')
  const png = PNG.sync.write(new PNG({ width: 2, height: 1 }))
  writeFileSync(body, png)
  if (failure === 'fx-symlink') symlinkSync(body, effect)
  else writeFileSync(effect, png)
  const path = request({ operation: 'rig-build', canvas: [2, 1], palette: ['#123456'], fx: ['fx_spark'],
    frames: [{ ms: 80, fx: [failure === 'fx-index' ? 1 : 0] }],
    tags: [{ name: 'idle', from: 1, to: failure === 'tag-range' ? 2 : 1 }] })
  const run = vi.fn(async (_args: string[]) => undefined)
  await processAsepriteJob(root, path, 'live', '/repo/parts.lua', run)
  expect(result()).toMatchObject({ ok: false })
  expect(run).not.toHaveBeenCalled()
})

it('exports horizontal animation pixels and timing metadata together', async () => {
  writeFileSync(join(job, 'source.aseprite'), 'source')
  const run = vi.fn(async (_args: string[]) => {
    writeFileSync(join(job, 'output.png'), 'pixels')
    writeFileSync(join(job, 'output.json'), '{}')
  })
  await processAsepriteJob(root, request({ operation: 'animation-export' }), 'live', '/repo/parts.lua', run)
  expect(result()).toEqual({ ok: true })
  expect(run).toHaveBeenCalledWith(['-b', join(job, 'source.aseprite'), '--sheet-type', 'horizontal', '--format', 'json-array', '--sheet', join(job, 'output.png'), '--data', join(job, 'output.json')])
})

it('reads a complete baseline PNG when Aseprite writes it but hangs before exiting', async () => {
  const source = join(job, 'saved.aseprite')
  const output = join(job, 'sheet.png')
  const png = PNG.sync.write(new PNG({ width: 2, height: 1 }))
  writeFileSync(source, png)
  writeFileSync(join(job, 'aseprite'), `#!${process.execPath}
const { readFileSync, writeFileSync, appendFileSync } = require('node:fs')
const [, , , source, , , , output] = process.argv
const bytes = readFileSync(source)
writeFileSync(output, bytes.subarray(0, -12))
setTimeout(() => appendFileSync(output, bytes.subarray(-12)), 650)
setTimeout(() => writeFileSync(output + '.exited', ''), 2200)
`, { mode: 0o755 })
  vi.stubEnv('PATH', `${job}:${process.env.PATH ?? ''}`)

  const sheet = await exportAnimationSheet(source, output)

  expect(existsSync(`${output}.exited`)).toBe(false)
  expect(sheet).toEqual({ bytes: png, width: 2, height: 1 })
})

it('sweeps job folders: done ones after 10 minutes, failed ones after 7 days, never finished ones after a day', () => {
  // Finished jobs were never removed: 578 folders whose files the app kept open until Aseprite could not start (2026-11-24).
  const now = Date.now()
  const minutes = 60_000
  const made = (result: object | null, age: number, name: string = randomUUID()): string => {
    const dir = join(root, name)
    mkdirSync(dir)
    writeFileSync(join(dir, 'request.json'), '{}')
    if (result) writeFileSync(join(dir, 'result.json'), JSON.stringify(result))
    const at = new Date(now - age)
    utimesSync(result ? join(dir, 'result.json') : dir, at, at)
    return dir
  }
  const gone = [made({ ok: true }, 11 * minutes), made({ ok: false, error: 'spawn EBADF' }, 8 * 24 * 60 * minutes), made(null, 25 * 60 * minutes)]
  const kept = [made({ ok: true }, 9 * minutes), made({ ok: false, error: 'spawn EBADF' }, 6 * 24 * 60 * minutes), made(null, 23 * 60 * minutes),
    made({ ok: true }, 30 * 24 * 60 * minutes, 'not-a-job')]
  writeFileSync(join(root, 'host.json'), '{}')

  sweepAsepriteJobs(root, now)
  expect(gone.filter((dir) => existsSync(dir))).toEqual([])
  expect(kept.filter((dir) => !existsSync(dir))).toEqual([])
  expect(existsSync(join(root, 'host.json'))).toBe(true)
})

const reviewRequest = (patch: object = {}): string => request({ operation: 'review', by: 'claude', model: 'claude-fable-5-2', effort: null,
  prompt: '이 동작이 자연스러운가', schema: { type: 'object' }, pictures: 1, ...patch })

it('runs a review a run without network left here, with the pictures in the job, and keeps its log', async () => {
  // 2026-11-24: a Codex run's commands have no network, so tools/make/model_review.py asks the app to run the review.
  writeFileSync(join(job, 'picture-0.png'), 'png')
  const review = vi.fn(async () => ({ text: '{"natural":true}', log: 'model log', returncode: 0 }))
  await processAsepriteJob(root, reviewRequest(), 'live', '/repo/parts.lua', vi.fn(), review)
  expect(result()).toEqual({ ok: true, text: '{"natural":true}', returncode: 0 })
  expect(review).toHaveBeenCalledWith({ by: 'claude', model: 'claude-fable-5-2', effort: null, prompt: '이 동작이 자연스러운가',
    schema: { type: 'object' }, dir: job, pictures: [join(job, 'picture-0.png')] })
  expect(readFileSync(join(job, 'log.txt'), 'utf8')).toBe('model log')
})

it.each([
  ['a program other than claude or codex', { by: 'sh' }],
  ['a model that reads as an option', { model: '--dangerously-skip-permissions' }],
  ['a thinking depth the program does not take', { effort: 'turbo' }],
  ['a picture that is not in the job', { pictures: 2 }]
])('refuses a review before running it: %s', async (_case, patch) => {
  writeFileSync(join(job, 'picture-0.png'), 'png')
  const review = vi.fn(async () => ({ text: '', log: '', returncode: 0 }))
  await processAsepriteJob(root, reviewRequest(patch), 'live', '/repo/parts.lua', vi.fn(), review)
  expect(result()).toMatchObject({ ok: false })
  expect(review).not.toHaveBeenCalled()
})

it('says it cannot review when the app was set up without a reviewer', async () => {
  writeFileSync(join(job, 'picture-0.png'), 'png')
  await processAsepriteJob(root, reviewRequest(), 'live', '/repo/parts.lua', vi.fn(), null)
  expect(result()).toEqual({ ok: false, error: '이 앱은 판단을 실행할 수 없습니다' })
})
