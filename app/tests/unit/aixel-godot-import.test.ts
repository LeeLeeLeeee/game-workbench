import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { applyImport, planImport } from '../../src/main/aixel/importApi'
import { runGodotHeadless } from '../../src/main/infra/godotRunner'
import { aixelTorchFixture } from '../fixtures/aixel-torch'

const { processList } = vi.hoisted(() => ({ processList: vi.fn(() => '') }))
vi.mock('node:child_process', async importOriginal => ({
  ...await importOriginal<typeof import('node:child_process')>(),
  execFileSync: processList
}))

const godot = fileURLToPath(new URL('./fixtures/gym/fake-godot.mjs', import.meta.url))
let root: string
let log: string
let fixture: ReturnType<typeof aixelTorchFixture>
const onGodotFailure = vi.fn()
const calls = (): string[][] => existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').map(line => JSON.parse(line)) : []

function install(executable: string | null) {
  const { game, bundle } = fixture
  return applyImport(game, { bundle, planHash: planImport(bundle, game).planHash, answers: {} },
    { godot: executable, onGodotFailure })
}

function headless() {
  const { game } = fixture
  return runGodotHeadless({ executable: godot, cwd: game, args: ['--headless', '--path', game] })
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'workbench-aixel-godot-'))
  log = join(root, 'calls')
  fixture = aixelTorchFixture(root)
  mkdirSync(join(fixture.game, '.godot'))
  processList.mockReset().mockReturnValue('')
  onGodotFailure.mockClear()
  vi.stubEnv('FAKE_GODOT_LOG', log)
  fixture.publish(1, 32)
  const initial = install(null)
  expect(initial.status, JSON.stringify(initial)).toBe('installed')
})

afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(root, { recursive: true, force: true })
})

it('returns the installation while Godot imports and holds headless runs until the import finishes', async () => {
  const release = join(root, 'release')
  vi.stubEnv('FAKE_GODOT_IMPORT_RELEASE', release)
  fixture.publish(2, 48)
  expect(install(godot).status).toBe('updated')

  const running = headless()
  try {
    await vi.waitFor(() => expect(calls()).toEqual([['--headless', '--path', fixture.game, '--import']]), { timeout: 1500 })
  } finally {
    writeFileSync(release, '')
    await running
  }
  expect(calls()).toEqual([
    ['--headless', '--path', fixture.game, '--import'],
    ['--headless', '--path', fixture.game]
  ])
  expect(onGodotFailure).not.toHaveBeenCalled()
})

it.each([
  { reason: 'only metadata changed', height: 32, configured: true, editor: false },
  { reason: 'the game is open in the editor', height: 48, configured: true, editor: true },
  { reason: 'Godot is unset', height: 48, configured: false, editor: false }
])('skips the import when $reason', async ({ height, configured, editor }) => {
  if (editor) processList.mockReturnValue(`100 /test/Godot --path "${fixture.game}" -e\n`)
  fixture.publish(2, height, 9)
  expect(install(configured ? godot : null).status).toBe('updated')
  expect((await headless()).code).toBe(0)
  expect(calls()).toEqual([['--headless', '--path', fixture.game]])
  expect(onGodotFailure).not.toHaveBeenCalled()
})

it('runs one more import if a newer picture is installed during the current scan', async () => {
  const release = join(root, 'release')
  const nextRelease = join(root, 'next-release')
  const importArgs = ['--headless', '--path', fixture.game, '--import']
  vi.stubEnv('FAKE_GODOT_IMPORT_RELEASE', release)
  fixture.publish(2, 48)
  expect(install(godot).status).toBe('updated')

  let running: ReturnType<typeof headless> | undefined
  try {
    await vi.waitFor(() => expect(calls()).toEqual([importArgs]))
    vi.stubEnv('FAKE_GODOT_IMPORT_RELEASE', nextRelease)
    fixture.publish(3, 64)
    expect(install(godot).status).toBe('updated')
    running = headless()
    writeFileSync(release, '')
    await vi.waitFor(() => expect(calls()).toEqual([importArgs, importArgs]))
  } finally {
    writeFileSync(release, '')
    writeFileSync(nextRelease, '')
    await (running ?? headless())
  }
  expect(calls()).toEqual([importArgs, importArgs, ['--headless', '--path', fixture.game]])
  expect(onGodotFailure).not.toHaveBeenCalled()
})

it('keeps the installation and reports a background launch failure', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  try {
    fixture.publish(2, 48)
    expect(install(join(root, 'missing-godot')).status).toBe('updated')
    expect((await headless()).code).toBe(0)
    expect(onGodotFailure).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('Godot 편집기에서 이 게임을 열어 주세요.'))
  } finally {
    warn.mockRestore()
  }
})
