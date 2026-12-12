import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ensureImported, gymArgs, runHeadless } from '../../src/main/gym/runner'

const fakeGodot = join(__dirname, 'fixtures', 'gym', 'fake-godot.mjs')
let dir = ''
let game = ''
let logFile = ''

function invocations(): string[][] {
  return readFileSync(logFile, 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l) as string[])
}

function run(mode: string, timeoutMs?: number) {
  process.env.FAKE_GODOT_MODE = mode
  return runHeadless({
    godot: fakeGodot,
    gamePath: game,
    item: 'coyote_time',
    inputPath: '/abs/coyote_time-1.json',
    outPath: join(dir, 'out.json'),
    timeoutMs
  })
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'wb-runner-'))
  game = join(dir, 'game')
  mkdirSync(game)
  logFile = join(dir, 'argv.log')
  process.env.FAKE_GODOT_LOG = logFile
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe('gymArgs', () => {
  it('builds the exact CLI from the spec', () => {
    expect(gymArgs({ gamePath: '/g', item: 'coyote_time', mode: 'run', input: '/g/gym/inputs/coyote_time-1.json', out: '/g/out.json' })).toEqual([
      '--path', '/g', '--headless', '--fixed-fps', '60', 'res://gym/coyote_time.tscn', '--',
      '--gym-mode=run', '--gym-item=coyote_time', '--gym-input=/g/gym/inputs/coyote_time-1.json', '--gym-out=/g/out.json'
    ])
    expect(gymArgs({ gamePath: '/g', item: 'coyote_time', mode: 'play', out: '/g/s' })).toEqual([
      '--path', '/g', 'res://gym/coyote_time.tscn', '--', '--gym-mode=play', '--gym-item=coyote_time', '--gym-out=/g/s'
    ])
    expect(gymArgs({ gamePath: '/g', item: 'enemy_chase', mode: 'run', input: null, out: '/o' })).not.toContain('--gym-input=')
  })
})

describe('runHeadless', () => {
  it('imports first when .godot is missing, then reads the result', async () => {
    const out = await run('result')
    expect(out.error).toBeNull()
    expect(out.result?.verdict).toBe('fail')
    expect(out.result?.judgeFrame).toBe(101)
    const calls = invocations()
    expect(calls[0]).toEqual(['--headless', '--path', game, '--import'])
    expect(calls[1]).toContain('--fixed-fps')
    expect(calls).toHaveLength(2)
    await run('result')
    expect(invocations()).toHaveLength(3)
  })

  it('reports an error line from stderr written before the result', async () => {
    const out = await run('error-before')
    expect(out.error).toEqual({ line: "res://actors/hero.gd:42 · Invalid get index 'velocity' (on base: 'Nil')", frame: 12 })
    expect(out.result).not.toBeNull()
    expect(out.log.some((l) => l.startsWith('SCRIPT ERROR'))).toBe(true)
    expect(out.log.some((l) => l.startsWith('gym: '))).toBe(false)
  })

  it('counts an error written before `gym: result` even when it is read after the result file exists', async () => {
    const out = await run('error-late-chunk')
    expect(out.error).toEqual({ line: "res://actors/hero.gd:42 · Invalid get index 'velocity' (on base: 'Nil')", frame: 98 })
  })

  it('ignores stderr errors after the result was written', async () => {
    const out = await run('error-after')
    expect(out.error).toBeNull()
    expect(out.result?.verdict).toBe('fail')
  })

  it('treats a missing result as an error', async () => {
    const out = await run('none')
    expect(out.result).toBeNull()
    expect(out.error?.line).toMatch(/^결과 파일이 없습니다/)
  })

  it('kills a run that passes the timeout', async () => {
    const started = Date.now()
    const out = await run('hang', 500)
    expect(Date.now() - started).toBeLessThan(5000)
    expect(out.error).toEqual({ line: '0.5초 안에 끝나지 않아 멈췄습니다.', frame: 3 })
  })

  it('waits for an import that already created .godot', async () => {
    process.env.FAKE_GODOT_MODE = 'result'
    const release = join(dir, 'release-import')
    vi.stubEnv('FAKE_GODOT_IMPORT_RELEASE', release)
    const finished = vi.fn()
    // Both calls await the same Godot import through separate async promises.
    const first = ensureImported(fakeGodot, game)
    const imports = [first.then(() => finished('first'))]
    let second: Promise<void>
    try {
      await vi.waitFor(() => expect(existsSync(join(game, '.godot'))).toBe(true), { timeout: 3000 })
      second = ensureImported(fakeGodot, game)
      imports.push(second.then(() => finished('second')))
      await new Promise(resolve => setTimeout(resolve, 100))
      expect(finished).not.toHaveBeenCalled()
    } finally {
      writeFileSync(release, '')
      vi.unstubAllEnvs()
      await Promise.all(imports)
    }
    expect(finished.mock.calls).toEqual([['first'], ['second']])
    expect(invocations().filter(args => args.includes('--import'))).toHaveLength(1)
  })

  it('reports a Godot path that cannot start', async () => {
    mkdirSync(join(game, '.godot'))
    const out = await runHeadless({ godot: join(dir, 'nope'), gamePath: game, item: 'x', inputPath: null, outPath: join(dir, 'o.json') })
    expect(out.error?.line).toMatch(/^Godot을 실행하지 못했습니다/)
  })
})
