import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cancelGameExport, exportMacGame, getGameExportState, runningGameExports, startGameExport, stopGameExports } from '../../src/main/gameExport'
import { onRoomRuntimeBackup, roomRuntimeBackupDetail } from '../../src/main/maker/roomRuntime'
import { runGodotHeadless, type HeadlessGodotResult } from '../../src/main/infra/godotRunner'

vi.mock('../../src/main/infra/godotRunner', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../src/main/infra/godotRunner')>(),
  runGodotHeadless: vi.fn()
}))

const { oldFight } = vi.hoisted(() => ({ oldFight: '# old shipped fight script\n' }))
vi.mock('../../src/main/gym/playAddonVersions.json', async (importOriginal) => {
  const { default: versions } = await importOriginal<{ default: typeof import('../../src/main/gym/playAddonVersions.json') }>()
  const { sha256 } = await import('../../src/main/infra/jsonStore')
  return { default: { ...versions, 'side_fight.gd': [...versions['side_fight.gd'], sha256(oldFight)] } }
})

const run = vi.mocked(runGodotHeadless)
const roomScripts = join(__dirname, '../../../godot/addons/workbench_play')
const version = '4.7.2.stable.mono.official.ed1daf0bf\n'
const rendering = '[rendering]\ntextures/vram_compression/import_etc2_astc=true\n'
const oldProject = 'config_version=5\r\n\r\n[rendering]\r\n  textures/vram_compression/import_etc2_astc = false ; keep\r\n\r\n[application]\r\nconfig/name="종탑"\r\n'
const processResult = (patch: Partial<HeadlessGodotResult> = {}): HeadlessGodotResult => ({
  code: 0, timedOut: false, aborted: false, spawnError: null, stdout: '', stderr: '', combinedTail: '', durationMs: 1, ...patch
})

let root: string
let game: { path: string; name: string; godot: string; roomScripts: string }
let project: string
let config: string
let output: string
let template: string

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'wb-export-')))
  game = { path: join(root, 'game'), name: '녹슨 종탑', godot: join(root, 'Godot.app', 'Contents', 'MacOS', 'Godot'), roomScripts }
  project = join(game.path, 'project.godot')
  config = join(game.path, 'export_presets.cfg')
  output = join(root, '내 게임.app')
  template = join(root, 'editor_data', 'export_templates', '4.7.2.stable.mono', 'macos.zip')
  mkdirSync(game.path)
  mkdirSync(dirname(game.godot), { recursive: true })
  writeFileSync(game.godot, '')
  writeFileSync(join(root, '._sc_'), '')
  writeFileSync(project, rendering)
  run.mockReset()
  run.mockImplementation(async ({ args }) => {
    if (args.includes('--version')) return processResult({ stdout: version })
    const app = args.at(-1)!
    mkdirSync(join(app, 'Contents', 'Resources'), { recursive: true })
    writeFileSync(join(app, 'Contents', 'Info.plist'), 'plist')
    writeFileSync(join(app, 'Contents', 'Resources', 'game.pck'), 'pack')
    return processResult()
  })
})

afterEach(() => {
  onRoomRuntimeBackup(undefined)
  rmSync(root, { force: true, recursive: true })
})

function installFakeTemplate(path = template) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, '')
}

it('finds the selected portable Godot template and creates an export-all macOS app with the JSON filter', async () => {
  installFakeTemplate()
  const choose = vi.fn(async () => output)
  const progress = vi.fn()
  const result = await exportMacGame(game, undefined, choose, progress)
  expect(result).toEqual({ kind: 'done', path: output, bytes: 9 })
  expect(choose).toHaveBeenCalledWith(join(root, '녹슨 종탑.app'))
  const text = readFileSync(config, 'utf8')
  expect(text).toContain('platform="macOS"')
  expect(text).toContain('export_filter="all_resources"')
  expect(text).toContain('include_filter="*.json"')
  expect(text).toContain('application/bundle_identifier="com.example.nokseun-jongtap"')
  expect(text).toContain('export_path="../내 게임.app"')
  expect(run).toHaveBeenNthCalledWith(1, expect.objectContaining({ executable: game.godot, args: ['--headless', '--version'] }))
  const invocation = run.mock.calls[1][0]
  expect(invocation.cwd).toBe(game.path)
  expect(invocation.args.slice(0, -1)).toEqual(['--headless', '--path', game.path, '--export-release', 'macOS'])
  expect(basename(invocation.args.at(-1)!)).toBe(basename(output))
  expect(readdirSync(root).some((entry) => entry.startsWith('.workbench-export-'))).toBe(false)
  expect(existsSync(join(game.path, 'generated'))).toBe(false)
  expect(progress.mock.calls.flat()).toEqual(['choosing', 'exporting', 'finishing'])
})

it.each(['generated/rooms/_runtime', 'generated/workbench_room_runtime'])('refreshes %s before export and preserves room data', async (runtimePath) => {
  installFakeTemplate()
  const rooms = join(game.path, 'generated/rooms')
  const runtime = join(game.path, runtimePath)
  const loader = join(runtime, 'map.gd')
  const preview = join(runtime, 'room_preview.gd')
  const published = join(rooms, 'bell/published.tscn')
  const registered = join(game.path, 'assets/characters/bell/map.json')
  mkdirSync(runtime, { recursive: true })
  const edited = '# my loader\n'
  writeFileSync(loader, edited)
  writeFileSync(join(runtime, 'room_links.gd'), '# my room links\n')
  const fight = join(runtime, 'side_fight.gd')
  writeFileSync(fight, oldFight)
  const notice = vi.fn((directory: string, files: string[], gameFolder: string) => {
    const originalFolder = join(directory, runtimePath)
    expect(gameFolder).toBe(game.path)
    expect(files).toEqual([`${runtimePath}/map.gd`, `${runtimePath}/room_links.gd`])
    expect(roomRuntimeBackupDetail(directory, files, gameFolder)).toBe(
      `${runtimePath}/\n  map.gd\n  room_links.gd\n\n보관 폴더 (게임 폴더 기준)\n.workbench/\nroom-runtime-backups/\n${basename(directory)}`
    )
    expect(readdirSync(originalFolder).sort()).toEqual(['map.gd', 'room_links.gd'])
    expect(readFileSync(join(originalFolder, 'map.gd'), 'utf8')).toBe(edited)
    expect(readFileSync(join(originalFolder, 'room_links.gd'), 'utf8')).toBe('# my room links\n')
  })
  onRoomRuntimeBackup(notice)
  writeFileSync(preview, readFileSync(join(roomScripts, 'room_preview.gd')))
  utimesSync(preview, 1, 1)
  for (const file of [published, registered]) {
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, 'room data')
    utimesSync(file, 1, 1)
  }
  const exportProcess = run.getMockImplementation()!
  const filesAtExport: (Buffer | undefined)[][] = []
  run.mockImplementation(async (options) => {
    if (options.args.includes('--export-release')) {
      expect(notice).toHaveBeenCalledOnce()
      filesAtExport.push([loader, join(runtime, 'room_objects.gd')].map((path) =>
        existsSync(path) ? readFileSync(path) : undefined))
    }
    return exportProcess(options)
  })
  const exportGame = () => exportMacGame(game, undefined, async () => output, vi.fn())
  const firstExport = await exportGame()
  expect(firstExport, JSON.stringify(firstExport)).toMatchObject({ kind: 'done' })
  expect(filesAtExport[0]?.[0]?.toString('utf8')).toBe(readFileSync(join(roomScripts, 'map.gd'), 'utf8'))
  expect(filesAtExport[0]?.[1]).toEqual(readFileSync(join(roomScripts, 'room_objects.gd')))
  expect(readFileSync(fight)).toEqual(readFileSync(join(roomScripts, 'side_fight.gd')))
  rmSync(output, { recursive: true })
  utimesSync(loader, 1, 1)
  expect(await exportGame()).toMatchObject({ kind: 'done' })
  for (const file of [loader, preview, published, registered]) expect(statSync(file).mtimeMs).toBe(1000)
  for (const file of [published, registered]) expect(readFileSync(file, 'utf8')).toBe('room data')
})

it('lists each original runtime folder once when backup paths are mixed', () => {
  expect(roomRuntimeBackupDetail(join(game.path, '.workbench/room-runtime-backups/runtime-test'), [
    'generated/rooms/_runtime/map.gd',
    'generated/workbench_room_runtime/map.gd',
    'generated/rooms/_runtime/room_links.gd'
  ], game.path)).toBe(
    'generated/rooms/_runtime/\n  map.gd\n  room_links.gd\n\n' +
    'generated/workbench_room_runtime/\n  map.gd\n\n' +
    '보관 폴더 (게임 폴더 기준)\n.workbench/\nroom-runtime-backups/\nruntime-test'
  )
})

it('returns the editor installation notice before preparing or changing the game when the template is missing', async () => {
  installFakeTemplate(join(dirname(dirname(template)), '4.7.2.stable', 'macos.zip'))
  writeFileSync(project, oldProject)
  const choose = vi.fn(async () => output)
  const progress = vi.fn()
  expect(await exportMacGame(game, undefined, choose, progress)).toMatchObject({
    kind: 'editor', message: '실행 파일을 만드는 데 필요한 내보내기 템플릿이 없습니다. 아래에서 Godot 편집기를 열고 「편집기 → 내보내기 템플릿 관리」에서 설치한 뒤 다시 내보내세요.'
  })
  expect(run).toHaveBeenCalledTimes(1)
  expect(choose).not.toHaveBeenCalled()
  expect(progress).not.toHaveBeenCalled()
  expect(existsSync(config)).toBe(false)
  expect(readFileSync(project, 'utf8')).toBe(oldProject)
})

it('asks before enabling ETC2 and preserves the rest of the project after confirmation', async () => {
  installFakeTemplate()
  writeFileSync(project, oldProject)
  const choose = vi.fn<() => Promise<string | undefined>>().mockResolvedValueOnce(undefined).mockResolvedValueOnce(output)
  const progress = vi.fn()
  const approval = { enableEtc2: true, withoutJson: false }
  expect(await exportMacGame(game, undefined, choose, progress)).toEqual({ kind: 'review', approval })
  expect(choose).not.toHaveBeenCalled()
  expect(await exportMacGame(game, approval, choose, progress)).toEqual({ kind: 'cancelled' })
  expect(readFileSync(project, 'utf8')).toBe(oldProject)
  expect(existsSync(config)).toBe(false)
  expect(await exportMacGame(game, approval, choose, progress)).toMatchObject({ kind: 'done' })
  expect(readFileSync(project, 'utf8')).toBe(oldProject.replace('false ;', 'true ;'))
})

it('adds the rendering setting to an older project without a rendering section', async () => {
  installFakeTemplate()
  const original = 'config_version=5\n[application]\nconfig/name="종탑"\n'
  writeFileSync(project, original)
  const choose = vi.fn(async () => output)
  const approval = { enableEtc2: true, withoutJson: false }
  expect(await exportMacGame(game, undefined, choose, vi.fn())).toEqual({ kind: 'review', approval })
  expect(await exportMacGame(game, approval, choose, vi.fn())).toMatchObject({ kind: 'done' })
  expect(readFileSync(project, 'utf8')).toBe(original + '\n[rendering]\n\ntextures/vram_compression/import_etc2_astc=true\n')
})

it('warns about an existing preset without the JSON filter and exports with that preset unchanged', async () => {
  installFakeTemplate(join(game.path, 'custom.zip'))
  const existing = '[preset.0]\nname="내 배포 설정"\nplatform="macOS"\ninclude_filter="*.csv"\nexport_path="../old.app"\n\n' +
    '[preset.0.options]\ncustom_template/release="res://custom.zip"\n'
  writeFileSync(config, existing)
  const choose = vi.fn(async () => output)
  const progress = vi.fn()
  const approval = { enableEtc2: false, withoutJson: true }
  expect(await exportMacGame(game, undefined, choose, progress)).toEqual({ kind: 'review', approval })
  expect(run).not.toHaveBeenCalled()
  expect(await exportMacGame(game, approval, choose, progress)).toMatchObject({ kind: 'done' })
  expect(choose).toHaveBeenCalledWith(join(root, 'old.app'))
  expect(run.mock.calls[0][0].args[4]).toBe('내 배포 설정')
  expect(readFileSync(config, 'utf8')).toBe(existing)
})

it('preserves a presets file that has no macOS preset', async () => {
  const existing = '[preset.0]\nname="Windows"\nplatform="Windows Desktop"\n'
  writeFileSync(config, existing)
  const choose = vi.fn(async () => output)
  expect(await exportMacGame(game, undefined, choose, vi.fn())).toMatchObject({ kind: 'editor' })
  expect(readFileSync(config, 'utf8')).toBe(existing)
  expect(choose).not.toHaveBeenCalled()
  expect(run).not.toHaveBeenCalled()
})

it('returns the Godot error and clears the incomplete app when export fails', async () => {
  installFakeTemplate()
  run.mockResolvedValueOnce(processResult({ stdout: version })).mockImplementationOnce(async ({ args }) => {
    mkdirSync(args.at(-1)!)
    return processResult({ code: 1, combinedTail: 'ERROR: export failed' })
  })
  expect(await exportMacGame(game, undefined, async () => output, vi.fn())).toMatchObject({
    kind: 'error', details: 'ERROR: export failed'
  })
  expect(existsSync(output)).toBe(false)
  expect(readdirSync(root).some((entry) => entry.startsWith('.workbench-export-'))).toBe(false)
})

it('leaves the existing app and project untouched when the destination already exists', async () => {
  installFakeTemplate()
  writeFileSync(project, oldProject)
  mkdirSync(output)
  writeFileSync(join(output, 'keep'), 'original')
  const approval = { enableEtc2: true, withoutJson: false }
  expect(await exportMacGame(game, approval, async () => output, vi.fn())).toMatchObject({ kind: 'error' })
  expect(run).toHaveBeenCalledTimes(1)
  expect(readFileSync(project, 'utf8')).toBe(oldProject)
  expect(existsSync(config)).toBe(false)
  expect(readFileSync(join(output, 'keep'), 'utf8')).toBe('original')
})

it('retains each game’s running state and last result for a reopened settings panel', async () => {
  installFakeTemplate()
  const gameId = 'reopened-settings'
  const notify = vi.fn()
  const work = startGameExport(gameId, (progress, signal) =>
    exportMacGame(game, undefined, async () => output, progress, signal), notify)
  expect(getGameExportState(gameId)).toEqual({ kind: 'running', phase: 'checking' })
  expect(getGameExportState('another-game')).toBeNull()
  const exported = { kind: 'done', path: output, bytes: 9 }
  expect(await work).toEqual(exported)
  expect(getGameExportState(gameId)).toEqual(exported)
  expect(notify).toHaveBeenLastCalledWith({ gameId, state: exported })

  const failed = { kind: 'error', message: 'Godot이 실행 파일을 만들지 못했습니다.' }
  run.mockResolvedValueOnce(processResult({ stdout: version })).mockResolvedValueOnce(processResult({ code: 1 }))
  await startGameExport(gameId, (progress, signal) =>
    exportMacGame(game, undefined, async () => join(root, '재시도.app'), progress, signal), notify)
  expect(getGameExportState(gameId)).toEqual(failed)
  expect(notify).toHaveBeenLastCalledWith({ gameId, state: failed })
})

it('stops the running Godot process and clears the incomplete app before reporting cancellation', async () => {
  installFakeTemplate()
  const gameId = 'stopped-export'
  let releaseGodot: (() => void) | undefined
  let exportSignal: AbortSignal | undefined
  run.mockResolvedValueOnce(processResult({ stdout: version })).mockImplementationOnce(({ args, signal }) => {
    exportSignal = signal
    mkdirSync(args.at(-1)!)
    return new Promise((resolve) => {
      releaseGodot = () => resolve(processResult({ code: null, aborted: signal?.aborted ?? false }))
    })
  })
  const notify = vi.fn()
  const work = startGameExport(gameId, (progress, signal) =>
    exportMacGame(game, undefined, async () => output, progress, signal), notify)
  await vi.waitFor(() => expect(releaseGodot).toBeDefined())
  expect(getGameExportState(gameId)).toEqual({ kind: 'running', phase: 'exporting' })
  cancelGameExport(gameId)
  expect(exportSignal?.aborted).toBe(true)
  expect(getGameExportState(gameId)).toEqual({ kind: 'running', phase: 'stopping' })
  releaseGodot!()
  expect(await work).toEqual({ kind: 'stopped' })
  expect(getGameExportState(gameId)).toEqual({ kind: 'stopped' })
  expect(notify).toHaveBeenLastCalledWith({ gameId, state: { kind: 'stopped' } })
  expect(existsSync(output)).toBe(false)
  expect(readdirSync(root).some((entry) => entry.startsWith('.workbench-export-'))).toBe(false)
  expect(await startGameExport(gameId, (progress, signal) =>
    exportMacGame(game, undefined, async () => output, progress, signal), notify)).toMatchObject({ kind: 'done' })
})

it('cancels a process that ignores SIGTERM without waiting for the timeout', async () => {
  const runner = await vi.importActual<typeof import('../../src/main/infra/godotRunner')>('../../src/main/infra/godotRunner')
  const controller = new AbortController()
  const started = join(root, 'child-started')
  const work = runner.runGodotHeadless({
    executable: process.execPath,
    args: ['-e', 'process.on("SIGTERM", () => {}); require("node:fs").writeFileSync(process.argv[1], ""); setInterval(() => {}, 1000)', started],
    signal: controller.signal, killSignal: 'SIGKILL', timeoutMs: 2000
  })
  try {
    await vi.waitFor(() => expect(existsSync(started)).toBe(true))
  } finally {
    controller.abort()
  }
  expect(await work).toMatchObject({ aborted: true, timedOut: false, code: null })
})

it('stops every export when the app quits and waits until their incomplete apps are gone', async () => {
  installFakeTemplate()
  run.mockResolvedValueOnce(processResult({ stdout: version })).mockImplementationOnce(({ args, signal }) => {
    mkdirSync(args.at(-1)!)
    return new Promise((resolve) => signal!.addEventListener('abort', () => setTimeout(() => resolve(processResult({ code: null, aborted: true })), 50)))
  })
  expect(runningGameExports()).toBe(0)
  const work = startGameExport('quitting', (progress, signal) => exportMacGame(game, undefined, async () => output, progress, signal), vi.fn())
  await vi.waitFor(() => expect(getGameExportState('quitting')).toEqual({ kind: 'running', phase: 'exporting' }))
  expect(runningGameExports()).toBe(1)
  await stopGameExports()
  expect(readdirSync(root).some((entry) => entry.startsWith('.workbench-export-'))).toBe(false)
  expect(runningGameExports()).toBe(0)
  expect(await work).toEqual({ kind: 'stopped' })
})

it('does not wait for an export whose save dialog is still open', async () => {
  installFakeTemplate()
  let close: (() => void) | undefined
  const work = startGameExport('choosing', (progress, signal) =>
    exportMacGame(game, undefined, () => new Promise((resolve) => { close = () => resolve(undefined) }), progress, signal), vi.fn())
  await vi.waitFor(() => expect(close).toBeDefined())
  expect(runningGameExports()).toBe(0)
  await stopGameExports()
  close!()
  expect(await work).toEqual({ kind: 'stopped' })
})

it('ends the Godot processes it started without a window', async () => {
  const runner = await vi.importActual<typeof import('../../src/main/infra/godotRunner')>('../../src/main/infra/godotRunner')
  const started = join(root, 'child-started')
  const work = runner.runGodotHeadless({ executable: process.execPath, timeoutMs: 20_000,
    args: ['-e', 'process.on("SIGTERM", () => {}); require("node:fs").writeFileSync(process.argv[1], ""); setInterval(() => {}, 1000)', started] })
  await vi.waitFor(() => expect(existsSync(started)).toBe(true))
  runner.killHeadlessGodot()
  expect(await work).toMatchObject({ code: null, timedOut: false })
})
