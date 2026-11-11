import { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PNG } from 'pngjs'
import { processAsepriteJob } from '../../src/main/maker/asepriteBridge'

let root: string
let job: string
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'wb-aseprite-')))
  job = join(root, randomUUID())
  mkdirSync(job)
})
afterEach(() => rmSync(root, { recursive: true, force: true }))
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
