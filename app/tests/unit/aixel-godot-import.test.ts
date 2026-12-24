import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { applyImport, planImport } from '../../src/main/aixel/importApi'
import { ensureGodotImported, openEditor, playGodotScene, reimportGodot, runGodotHeadless, type HeadlessGodotOptions } from '../../src/main/infra/godotRunner'
import { aixelTorchFixture } from '../fixtures/aixel-torch'

const { processList, childExits } = vi.hoisted(() => ({
  processList: vi.fn(() => ''),
  childExits: [] as Promise<void>[]
}))
vi.mock('node:child_process', async importOriginal => {
  const actual = await importOriginal<typeof import('node:child_process')>()
  const spawnWithExit = (...args: Parameters<typeof spawn>) => {
    const child = actual.spawn(...args)
    childExits.push(new Promise<void>(resolve => child.once('close', () => resolve())))
    return child
  }
  return { ...actual, spawn: vi.fn(spawnWithExit), execFileSync: processList }
})

// A busy test runner can take longer to start and reap the fake Godot processes.
vi.setConfig({ testTimeout: 15_000 })
const waitForChild = { timeout: 5000 }
const godot = fileURLToPath(new URL('./fixtures/gym/fake-godot.mjs', import.meta.url))
let root: string
let log: string
let teardown: AbortController
let editorTest: Promise<void> | undefined
let fixture: ReturnType<typeof aixelTorchFixture>
const onGodotFailure = vi.fn()
const calls = (): string[][] => existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').map(line => JSON.parse(line)) : []

function install(executable: string | null) {
  const { game, bundle } = fixture
  return applyImport(game, { bundle, planHash: planImport(bundle, game).planHash, answers: {} },
    { godot: executable, onGodotFailure })
}

function headless(options: Pick<HeadlessGodotOptions, 'ensureImportGamePath' | 'signal' | 'timeoutMs'> = {}) {
  const { game } = fixture
  return runGodotHeadless({ executable: godot, cwd: game, args: ['--headless', '--path', game], ...options })
}

async function afterEditorExit(exited: Promise<unknown>, signal: AbortSignal, next: () => Promise<void>) {
  await exited
  if (signal.aborted) return
  await next()
}

beforeEach(() => {
  teardown = new AbortController()
  editorTest = undefined
  root = mkdtempSync(join(tmpdir(), 'workbench-aixel-godot-'))
  log = join(root, 'calls')
  fixture = aixelTorchFixture(root)
  mkdirSync(join(fixture.game, '.godot'))
  processList.mockReset().mockReturnValue('')
  childExits.length = 0
  vi.mocked(spawn).mockClear()
  onGodotFailure.mockClear()
  vi.stubEnv('FAKE_GODOT_LOG', log)
  fixture.publish(1, 32)
  const initial = install(null)
  expect(initial.status, JSON.stringify(initial)).toBe('installed')
})

afterEach(async () => {
  teardown.abort()
  await editorTest?.catch(() => undefined)
  await ensureGodotImported(godot, fixture.game).catch(() => undefined)
  await Promise.all(childExits)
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
    await vi.waitFor(() => expect(calls()).toEqual([['--headless', '--path', fixture.game, '--import']]), waitForChild)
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
    await vi.waitFor(() => expect(calls()).toEqual([importArgs]), waitForChild)
    vi.stubEnv('FAKE_GODOT_IMPORT_RELEASE', nextRelease)
    fixture.publish(3, 64)
    expect(install(godot).status).toBe('updated')
    running = headless()
    writeFileSync(release, '')
    await vi.waitFor(() => expect(calls()).toEqual([importArgs, importArgs]), waitForChild)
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

it.each(['already imported', 'ensure import'])('holds a headless run (%s) through an import scheduled while it waits', async (mode) => {
  const { game } = fixture
  const release = join(root, 'release')
  const nextRelease = join(root, 'next-release')
  const importArgs = ['--headless', '--path', game, '--import']
  vi.stubEnv('FAKE_GODOT_IMPORT_RELEASE', release)
  const importing = reimportGodot(godot, game)
  const running = headless({ ensureImportGamePath: mode === 'ensure import' ? game : undefined })
  try {
    await vi.waitFor(() => expect(calls()).toEqual([importArgs]), waitForChild)
    vi.stubEnv('FAKE_GODOT_IMPORT_RELEASE', nextRelease)
    fixture.publish(2, 48)
    expect(install(godot).status).toBe('updated')
    writeFileSync(release, '')
    await vi.waitFor(() => expect(calls().filter(args => args.includes('--import'))).toHaveLength(2), waitForChild)
    expect(vi.mocked(spawn).mock.calls.map(call => call[1])).toEqual([importArgs, importArgs])
  } finally {
    writeFileSync(release, '')
    writeFileSync(nextRelease, '')
    await Promise.allSettled([importing, running, ensureGodotImported(godot, game)])
  }
  expect((await running).code).toBe(0)
})

it('waits for an import before opening the editor and skips background imports until the editor exits', () => {
  editorTest = checkImportDuringEditor(teardown.signal)
  return editorTest
})

async function checkImportDuringEditor(signal: AbortSignal) {
  const { game } = fixture
  const importRelease = join(root, 'import-release')
  const editorRelease = join(root, 'editor-release')
  const releaseChildren = () => {
    writeFileSync(importRelease, '')
    writeFileSync(editorRelease, '')
  }
  signal.addEventListener('abort', releaseChildren, { once: true })
  const notice = vi.fn()
  const scene = 'res://room.tscn'
  vi.stubEnv('FAKE_GODOT_IMPORT_RELEASE', importRelease)
  vi.stubEnv('FAKE_GODOT_EDITOR_RELEASE', editorRelease)
  fixture.publish(2, 48)
  expect(install(godot).status).toBe('updated')
  let opening: Promise<void> | undefined
  try {
    await vi.waitFor(() => expect(calls()).toHaveLength(1), waitForChild)
    opening = openEditor(godot, game, scene, notice)
    expect(notice.mock.calls).toEqual([[true]])
    expect(spawn).toHaveBeenCalledTimes(1)
    fixture.publish(3, 64)
    expect(install(godot).status).toBe('updated')
    writeFileSync(importRelease, '')
    await opening
    expect(notice.mock.calls).toEqual([[true], [false]])
    await vi.waitFor(() => expect(calls()[1]).toEqual(['--path', game, '-e', scene]), waitForChild)

    fixture.publish(4, 80)
    expect(install(godot).status).toBe('updated')
    await headless()
    expect(calls().filter(args => args.includes('--import'))).toHaveLength(1)

    const editor = vi.mocked(spawn).mock.results[1].value
    const exited = once(editor, 'exit')
    writeFileSync(editorRelease, '')
    await afterEditorExit(exited, signal, async () => {
      fixture.publish(5, 96)
      expect(install(godot).status).toBe('updated')
      await headless()
      expect(calls().filter(args => args.includes('--import'))).toHaveLength(2)
    })
  } finally {
    signal.removeEventListener('abort', releaseChildren)
    releaseChildren()
    await Promise.allSettled([opening, ensureGodotImported(godot, game)])
    const editor = vi.mocked(spawn).mock.results[1]?.value
    if (editor?.exitCode === null && editor.signalCode === null) await once(editor, 'exit')
  }
}

it('stops a deferred Godot import when teardown starts before the editor exits', async () => {
  const { game } = fixture
  const editorRelease = join(root, 'editor-release')
  vi.stubEnv('FAKE_GODOT_EDITOR_RELEASE', editorRelease)
  await openEditor(godot, game)
  const editor = vi.mocked(spawn).mock.results[0].value
  const resume = afterEditorExit(once(editor, 'exit'), teardown.signal, async () => {
    fixture.publish(2, 48)
    expect(install(godot).status).toBe('updated')
    await headless()
  })
  teardown.abort()
  writeFileSync(editorRelease, '')
  await resume
  expect(calls()).toEqual([['--path', game, '-e']])
})

it('shows the wait while opening a room in Godot after an import', async () => {
  const { game } = fixture
  const release = join(root, 'release')
  const notice = vi.fn()
  vi.stubEnv('FAKE_GODOT_IMPORT_RELEASE', release)
  const importing = reimportGodot(godot, game)
  const scene = 'res://room.tscn'
  const opening = playGodotScene(godot, game, scene, notice)
  try {
    expect(notice.mock.calls).toEqual([[true]])
    expect(spawn).toHaveBeenCalledTimes(1)
    writeFileSync(release, '')
    await opening
    expect(notice.mock.calls).toEqual([[true], [false]])
    expect(spawn).toHaveBeenLastCalledWith(godot, ['--path', game, '--scene', scene, '--', '--workbench-live'], expect.anything())
  } finally {
    writeFileSync(release, '')
    await Promise.allSettled([importing, opening])
    const child = vi.mocked(spawn).mock.results[1]?.value
    if (child?.exitCode === null) await once(child, 'exit')
  }
})

it('cancels or times out only the headless run that is waiting for the shared import', async () => {
  const release = join(root, 'release')
  const cancel = new AbortController()
  vi.stubEnv('FAKE_GODOT_IMPORT_RELEASE', release)
  const importing = reimportGodot(godot, fixture.game)
  const survivor = headless()
  const cancelled = headless({ signal: cancel.signal })
  const timeout = headless({ timeoutMs: 50 })
  try {
    cancel.abort()
    await expect(cancelled).resolves.toMatchObject({ aborted: true, timedOut: false, code: null })
    await expect(timeout).resolves.toMatchObject({ aborted: false, timedOut: true, code: null })
    expect(spawn).toHaveBeenCalledTimes(1)
  } finally {
    writeFileSync(release, '')
    await Promise.allSettled([importing, survivor, cancelled, timeout])
  }
  expect((await importing).code).toBe(0)
  expect((await survivor).code).toBe(0)
  expect(spawn).toHaveBeenCalledTimes(2)
})
