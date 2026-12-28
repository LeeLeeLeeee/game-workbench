import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { dialog, ipcMain } from 'electron'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { DEFAULT_AGENT_SETTINGS } from '../../src/shared/agents'
import { IPC, type InvokeArgs, type InvokeMethod } from '../../src/shared/ipc'

const h = vi.hoisted(() => ({ dir: '', failRename: false }))
vi.mock('electron', () => ({
  app: { getPath: () => h.dir, getAppPath: () => resolve('.') },
  dialog: { showOpenDialog: vi.fn(), showMessageBox: vi.fn(), showMessageBoxSync: vi.fn(() => 0) }, shell: {}, ipcMain: { handle: vi.fn() }
}))
vi.mock('../../src/main/infra/godotRunner', async (original) => ({
  ...await original<typeof import('../../src/main/infra/godotRunner')>(), openEditor: vi.fn(), playGodotScene: vi.fn()
}))
vi.mock('node:fs', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs')>()
  return {
    ...fs,
    renameSync: (...args: Parameters<typeof fs.renameSync>) => {
      if (h.failRename) throw new Error('rename denied')
      fs.renameSync(...args)
    }
  }
})
let file: string

beforeEach(() => {
  h.dir = mkdtempSync(join(tmpdir(), 'wb-config-load-'))
  file = join(h.dir, 'config.json')
  h.failRename = false
  vi.clearAllMocks()
  vi.resetModules()
})
afterEach(() => rmSync(h.dir, { recursive: true, force: true }))

it('starts with defaults for a malformed game list and preserves the original settings', async () => {
  const original = '{"games":{}}'
  writeFileSync(file, original)
  const { configLoadWarning, loadConfig } = await import('../../src/main/config')
  expect(loadConfig().games).toEqual([])
  const backup = readdirSync(h.dir).find((entry) => entry.startsWith('config.json.broken-'))!
  expect(backup).toBeDefined()
  expect(readFileSync(join(h.dir, backup), 'utf8')).toBe(original)
  const lines = configLoadWarning()!.split('원본은 아래에 보관했습니다.\n')[1].split('\n')
  expect(lines.length).toBeGreaterThan(1)
  expect(lines.every((line) => [...line].length <= 24)).toBe(true)
  expect(lines.join('')).toBe(join(h.dir, backup))
})

it('keeps valid games and fields alongside malformed settings', async () => {
  const valid = { id: 'mine', path: '/game', name: 'Mine' }
  writeFileSync(file, JSON.stringify({ games: [null, valid, { id: 'bad', path: 3, name: 'Bad' }],
    last: { gameId: 'mine', tab: 'gym', item: 12 } }))
  const { configLoadWarning, loadConfig } = await import('../../src/main/config')
  const expected = { games: [{ ...valid, godotPath: null }], last: { gameId: 'mine', tab: 'gym', item: null } }
  expect(loadConfig()).toMatchObject(expected)
  expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject(expected)
  expect(configLoadWarning()).toContain('games[0], games[2], last.item')
})

it('leaves an unreadable configuration where it was', async () => {
  mkdirSync(file)
  const { loadConfig } = await import('../../src/main/config')
  expect(loadConfig().games).toEqual([])
  expect(readdirSync(h.dir)).toEqual(['config.json'])
})

it('preserves the original when JSON parsing fails', async () => {
  writeFileSync(file, '{')
  const { loadConfig } = await import('../../src/main/config')
  expect(loadConfig().games).toEqual([])
  const backup = readdirSync(h.dir).find((entry) => entry.startsWith('config.json.broken-'))!
  expect(backup).toBeDefined()
  expect(readFileSync(join(h.dir, backup), 'utf8')).toBe('{')
})

async function register() {
  const config = await import('../../src/main/config')
  const { createContext } = await import('../../src/main/context')
  const gamesChanged = vi.fn()
  config.registerConfigIpc(createContext(() => null), { activeTargets: () => [], waiting: () => null }, gamesChanged,
    async () => { throw new Error('No game is added in this test.') })
  const invoke = <M extends InvokeMethod>(method: M, ...args: InvokeArgs<M>) => {
    const listener = vi.mocked(ipcMain.handle).mock.calls.find(([channel]) => channel === IPC[method])?.[1]
    if (!listener) throw new Error(`Missing IPC handler: ${method}`)
    const event = {} as Parameters<typeof listener>[0]
    return listener(event, ...args)
  }
  return { ...config, gamesChanged, invoke }
}

it('starts a folder retry in the rejected folder and clears it on cancel', async () => {
  const folder = join(h.dir, 'photos')
  mkdirSync(folder)
  writeFileSync(join(folder, 'keep.txt'), 'keep')
  const picker = vi.mocked(dialog.showOpenDialog)
  picker.mockResolvedValueOnce({ canceled: false, filePaths: [folder] })
    .mockResolvedValueOnce({ canceled: true, filePaths: [] })
    .mockResolvedValueOnce({ canceled: true, filePaths: [] })
  const { invoke } = await register()

  await expect(invoke('addGame')).resolves.toEqual({ problem: 'photos · Godot 게임 폴더 또는 빈 폴더 필요' })
  expect(picker.mock.calls[0]?.[0]).toMatchObject({ defaultPath: undefined })
  await expect(invoke('addGame')).resolves.toBeNull()
  expect(picker.mock.calls[1]?.[0]).toMatchObject({ defaultPath: folder })
  await expect(invoke('addGame')).resolves.toBeNull()
  expect(picker.mock.calls[2]?.[0]).toMatchObject({ defaultPath: undefined })
})

it('keeps the ID when a game is re-added, and gives a copy its own ID', async () => {
  const game = join(h.dir, 'game')
  const alias = join(h.dir, 'alias')
  const copy = join(h.dir, 'copy')
  const moved = join(h.dir, 'moved')
  mkdirSync(game)
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Game"\n')
  symlinkSync(game, alias)
  vi.mocked(dialog.showOpenDialog).mockResolvedValueOnce({ canceled: false, filePaths: [game] })
    .mockResolvedValueOnce({ canceled: false, filePaths: [alias] })
    .mockResolvedValueOnce({ canceled: false, filePaths: [copy] })
    .mockResolvedValueOnce({ canceled: false, filePaths: [game] })
    .mockResolvedValueOnce({ canceled: false, filePaths: [moved] })
  const { invoke, loadConfig } = await register()

  await invoke('addGame')
  expect(readdirSync(game)).not.toContain('workbench-screen.json')
  const id = loadConfig().games[0].id
  await invoke('addGame')
  expect(loadConfig().games.map(game => game.id)).toEqual([id])

  invoke('removeGame', id)
  cpSync(game, copy, { recursive: true })
  renameSync(join(game, 'project.godot'), join(game, 'project.godot.bak'))
  await invoke('addGame')
  const copyId = loadConfig().games[0].id
  expect(copyId).not.toBe(id)
  renameSync(join(game, 'project.godot.bak'), join(game, 'project.godot'))
  await invoke('addGame')
  expect(loadConfig().games.map(game => game.id)).toEqual([copyId, id])

  invoke('removeGame', id)
  renameSync(game, moved)
  await invoke('addGame')
  expect(loadConfig().games.map(game => game.id)).toEqual([copyId, id])
})

it('makes a game from a plan with its name, screen, view and mark', async () => {
  const folder = join(h.dir, 'games', 'lantern')
  const { invoke, loadConfig } = await register()
  const request = { screen: 'new-game', folder, name: '등불지기', size: [480, 270] as [number, number], view: 'side', genre: 'side-action', plan: { id: 'plan-1' } } as const
  const made = await invoke('makePlannedGame', request)
  expect(made).toMatchObject({ game: { name: '등불지기', path: folder, genre: 'side-action', screen: { width: 480, height: 270, scale: 3 } } })
  const read = (name: string): unknown => JSON.parse(readFileSync(join(folder, name), 'utf8'))
  expect(read('workbench-screen.json')).toEqual({ version: 1, pause: true, hideHealthInTalk: true })
  expect(read('.workbench/planned.json')).toEqual({ version: 1, plan: 'plan-1', rooms: {} })
  expect(read('.workbench/settings.json')).toMatchObject({ view: 'side' })
  expect(read('art/make/_game.json')).toMatchObject({ view: 'side', tileSize: 16, characterHeightRatio: 3 })
  const project = readFileSync(join(folder, 'project.godot'), 'utf8')
  expect(project).toContain('config/name="등불지기"')
  expect(project).toContain('viewport_width=480\nwindow/size/viewport_height=270\nwindow/size/window_width_override=1440\nwindow/size/window_height_override=810\n')
  expect(loadConfig().games).toHaveLength(1)

  await expect(invoke('makePlannedGame', request)).resolves.toEqual({ problem: expect.stringContaining('이미 있는 폴더') })
  const other = { ...request, folder: join(h.dir, 'other') }
  await expect(invoke('makePlannedGame', { ...other, name: '' })).resolves.toEqual({ problem: expect.stringContaining('이름') })
  expect(readdirSync(h.dir)).not.toContain('other')
  expect(loadConfig().games).toHaveLength(1)
})

it.each([
  [1080, undefined, false], [1080, false, false], [1080, true, true], [720, true, true], [540, true, false]
] as const)('makes a %ip game with smooth fit %s only when chosen on a large screen', async (height, choice, expected) => {
  const folder = join(h.dir, 'large')
  const { invoke } = await register()
  const request = { screen: 'new-game', folder, name: '큰 마을', size: [height * 16 / 9, height] as [number, number], view: 'top', plan: { id: 'p' } } as const
  await invoke('makePlannedGame', request, undefined, choice)
  const project = join(folder, 'project.godot')
  const original = readFileSync(project, 'utf8')
  expect(original.includes('smooth=true')).toBe(expected)
  await invoke('makePlannedGame', request, undefined, !choice)
  expect(readFileSync(project, 'utf8')).toBe(original)
})

it('sets only the view for a planned game without a genre', async () => {
  const folder = join(h.dir, 'angled')
  const { invoke, loadConfig } = await register()
  await invoke('makePlannedGame', { screen: 'new-game', folder, name: 'Angled', size: [640, 360], view: 'angled', plan: { id: 'p' } })
  expect(JSON.parse(readFileSync(join(folder, 'art/make/_game.json'), 'utf8'))).toEqual({ version: 1, view: 'quarter' })
  expect(JSON.parse(readFileSync(join(folder, '.workbench/settings.json'), 'utf8'))).toMatchObject({ view: 'top' })
  expect(loadConfig().games[0].genre).toBeUndefined()
})

it.each([
  { genre: 'side-action' as const, view: 'side' as const, picked: undefined, tileSize: 16, ratio: 5.5, height: 88 },
  { genre: 'quarter-action' as const, view: 'angled' as const, picked: undefined, tileSize: 32, ratio: 2.75, height: 88 },
  { genre: undefined, view: 'top' as const, picked: 5.25, tileSize: undefined, ratio: 5.25, height: 84 }
])('gives the planned hero height to the game and to aixel: $genre', async ({ genre, view, picked, tileSize, ratio, height }) => {
  const folder = join(h.dir, 'clock')
  const { invoke } = await register()
  await invoke('makePlannedGame', { screen: 'new-game', folder, name: '시계방', size: [960, 540], view, ...(genre && { genre }), heroHeight: 86, plan: { id: 'p' } }, picked)
  const make = JSON.parse(readFileSync(join(folder, 'art/make/_game.json'), 'utf8'))
  expect(readFileSync(join(folder, 'project.godot'), 'utf8').includes('quarter_walk=true')).toBe(view === 'angled')
  expect([make.tileSize, make.characterHeightRatio]).toEqual([tileSize, ratio])
  const library = join(h.dir, 'library')
  mkdirSync(library)
  writeFileSync(join(library, 'library.json'), JSON.stringify({ schemaVersion: 1, libraryId: 'l', name: 'L' }))
  const { writeProfile } = await import('../../src/main/aixel/profile')
  expect(writeProfile(folder, 'clock', library)).toMatchObject({ status: 'written' })
  expect(JSON.parse(readFileSync(join(library, 'profiles/clock.json'), 'utf8'))).toMatchObject({ referenceHeight: height })
})

it.each([384, 192])('keeps a smooth hero of %ipx for rooms and paint libraries, with a separate pixel height', async heroHeight => {
  const folder = join(h.dir, 'clock')
  const { invoke } = await register()
  await invoke('makePlannedGame', { screen: 'new-game', folder, name: '시계방', size: [1920, 1080], view: 'side', genre: 'side-action', heroHeight, plan: { id: 'p' } }, undefined, true)
  const { gameReferenceHeight } = await import('../../src/shared/maker/kinds')
  const make = JSON.parse(readFileSync(join(folder, 'art/make/_game.json'), 'utf8'))
  expect(gameReferenceHeight(make)).toBe(heroHeight)
  expect(gameReferenceHeight(make, false)).toBe(112)
  const { roomGameSettings } = await import('../../src/main/maker/roomResources')
  const { standin, STANDIN_ENEMY } = await import('../../src/shared/maker/standin')
  expect(standin(STANDIN_ENEMY, roomGameSettings(folder).characterReferenceHeight).image.height).toBe(heroHeight)
  const { writeProfile } = await import('../../src/main/aixel/profile')
  for (const app of ['aixel-paint', 'aixel-3d', 'aixel', undefined]) {
    const library = join(h.dir, app ?? 'legacy')
    mkdirSync(library)
    writeFileSync(join(library, 'library.json'), JSON.stringify({ schemaVersion: 1, libraryId: 'l', name: 'L', app }))
    expect(writeProfile(folder, 'clock', library)).toMatchObject({ status: 'written' })
    const expected = app === 'aixel-paint' || app === 'aixel-3d' ? heroHeight : 112
    expect(JSON.parse(readFileSync(join(library, 'profiles/clock.json'), 'utf8')).referenceHeight).toBe(expected)
  }
})

it('takes the nearest height a game can have, the taller of two, up to its limit', async () => {
  const { heroHeights, nearestHeroHeight } = await import('../../src/shared/plannedHero')
  const of = (tileSize: number, planned: number) => nearestHeroHeight(heroHeights(tileSize), planned).height
  expect([of(32, 86), of(16, 86), of(32, 48), of(32, 1), of(32, 500), of(16, 500)]).toEqual([88, 88, 48, 16, 112, 112])
})

it('preserves an already listed legacy game ID when it has no profiled imports', async () => {
  const game = join(h.dir, 'game')
  mkdirSync(game)
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Game"\n')
  writeFileSync(file, JSON.stringify({ games: [{ id: 'legacy', path: game, name: 'Game' }] }))
  const { invoke } = await register()
  invoke('removeGame', 'legacy')
  vi.clearAllMocks()
  vi.resetModules()
  const reopened = await register()
  vi.mocked(dialog.showOpenDialog).mockResolvedValueOnce({ canceled: false, filePaths: [game] })
  await expect(reopened.invoke('addGame')).resolves.toMatchObject({ game: { id: 'legacy' } })
})

function legacyGame(game: string, profiles: string[]) {
  mkdirSync(game, { recursive: true })
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Game"\n')
  for (const [index, gameId] of profiles.entries()) {
    const assetId = `00000000-0000-0000-0000-00000000000${index}`
    const source = { type: 'asset-tool', assetId, libraryId: 'library', exportVersion: 1 }
    const imports = join(game, '.workbench/aixel-imports', assetId)
    const dir = `assets/characters/asset-${index}`
    mkdirSync(imports, { recursive: true })
    mkdirSync(join(game, dir), { recursive: true })
    writeFileSync(join(imports, 'registered-v2.json'), JSON.stringify({ source, dir }))
    writeFileSync(join(game, dir, '.workbench-registration'), JSON.stringify({ version: 1, source, profile: { gameId, version: 1 } }))
  }
}

it.each([
  { profiles: ['original', 'original'], owner: false, choice: 1, prompt: true, recovers: true },
  { profiles: ['original'], owner: false, choice: 0, prompt: true, recovers: false },
  { profiles: ['original', 'other'], owner: false, choice: 1, prompt: false, recovers: false },
  { profiles: ['original'], owner: true, choice: 1, prompt: false, recovers: false }
])('only uses an agreed and available legacy profile if selected ($profiles, owner=$owner, choice=$choice)', async ({ profiles, owner, choice, prompt, recovers }) => {
  const game = join(h.dir, 'game')
  legacyGame(game, profiles)
  if (owner) writeFileSync(file, JSON.stringify({ games: [{ id: 'original', path: join(h.dir, 'other'), name: 'Other' }] }))
  const confirm = vi.mocked(dialog.showMessageBoxSync)
  if (prompt) confirm.mockReturnValueOnce(choice)
  vi.mocked(dialog.showOpenDialog).mockResolvedValueOnce({ canceled: false, filePaths: [game] })
  const { invoke, loadConfig } = await register()
  await invoke('addGame')
  const id = loadConfig().games.at(-1)?.id
  if (recovers) expect(id).toBe('original')
  else expect(id).toMatch(/^[0-9a-f-]{36}$/)
  if (prompt) expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ defaultId: 0, cancelId: 0 }))
  else expect(confirm).not.toHaveBeenCalled()
})

it('keeps a legacy copy under its configured ID when both folders are removed and the copy is added first', async () => {
  const original = join(h.dir, 'original')
  const copy = join(h.dir, 'copy')
  legacyGame(original, ['original'])
  cpSync(original, copy, { recursive: true })
  writeFileSync(file, JSON.stringify({ games: [
    { id: 'original', path: original, name: 'Original' },
    { id: 'copy', path: copy, name: 'Copy' }
  ] }))
  const { invoke, loadConfig } = await register()
  invoke('removeGame', 'original')
  invoke('removeGame', 'copy')
  expect(dialog.showMessageBoxSync).toHaveBeenCalledWith(expect.objectContaining({
    buttons: ['현재 프로필 유지', '이전 프로필 쓰기'], defaultId: 0, cancelId: 0
  }))
  vi.mocked(dialog.showOpenDialog).mockResolvedValueOnce({ canceled: false, filePaths: [copy] })
    .mockResolvedValueOnce({ canceled: false, filePaths: [original] })
  await invoke('addGame')
  await invoke('addGame')
  expect(loadConfig().games.map(game => game.id)).toEqual(['copy', 'original'])
  expect(dialog.showMessageBoxSync).toHaveBeenCalledOnce()
})

it('restores a legacy profile selected when removing a previously re-added game', async () => {
  const game = join(h.dir, 'game')
  legacyGame(game, ['original'])
  writeFileSync(file, JSON.stringify({ games: [{ id: 'duplicate', path: game, name: 'Game' }] }))
  vi.mocked(dialog.showMessageBoxSync).mockReturnValueOnce(1)
  vi.mocked(dialog.showOpenDialog).mockResolvedValueOnce({ canceled: false, filePaths: [game] })
  const { invoke } = await register()
  invoke('removeGame', 'duplicate')
  await expect(invoke('addGame')).resolves.toMatchObject({ game: { id: 'original' } })
  expect(dialog.showMessageBoxSync).toHaveBeenCalledOnce()
})

it.each([
  ['openGodotEditor', 'generated/rooms/_runtime'],
  ['playGodotScene', 'generated/rooms/_runtime'],
  ['openGodotEditor', 'generated/workbench_room_runtime'],
  ['playGodotScene', 'generated/workbench_room_runtime']
] as const)('refreshes installed room scripts before %s (%s)', async (method, relativeRuntime) => {
  const game = { id: 'mine', path: join(h.dir, 'game'), name: 'Mine', godotPath: join(h.dir, 'Godot') }
  const runtime = join(game.path, relativeRuntime)
  mkdirSync(runtime, { recursive: true })
  const preview = join(runtime, 'room_preview.gd')
  const edited = '# my preview\n'
  writeFileSync(preview, edited)
  writeFileSync(game.godotPath, '')
  writeFileSync(file, JSON.stringify({ games: [game] }))
  const { openEditor, playGodotScene } = await import('../../src/main/infra/godotRunner')
  const { onRoomRuntimeBackup } = await import('../../src/main/maker/roomRuntime')
  const notice = vi.fn((directory: string, files: string[]) => {
    expect(directory.startsWith(join(game.path, '.workbench/room-runtime-backups') + '/')).toBe(true)
    expect(files).toEqual([`${relativeRuntime}/room_preview.gd`])
    expect(readFileSync(join(directory, relativeRuntime, 'room_preview.gd'), 'utf8')).toBe(edited)
    expect(readFileSync(preview, 'utf8')).toBe(edited)
  })
  onRoomRuntimeBackup(notice)
  const launch = vi.mocked(method === 'openGodotEditor' ? openEditor : playGodotScene)
  launch.mockImplementationOnce(async () => {
    expect(notice).toHaveBeenCalledOnce()
    expect(readFileSync(preview)).toEqual(readFileSync(resolve('../godot/addons/workbench_play/room_preview.gd')))
  })
  const { invoke } = await register()
  const scene = 'res://generated/rooms/bell/1/room.tscn'
  expect(await invoke(method, game.id, scene)).toEqual({ ok: true })
  expect(launch).toHaveBeenCalledWith(game.godotPath, game.path, scene, expect.any(Function), ...method === 'playGodotScene' ? [expect.any(Function), undefined] : [])
})

it('does not replace hand edits or launch Godot when their backup cannot be written', async () => {
  const game = { id: 'mine', path: join(h.dir, 'game'), name: 'Mine', godotPath: join(h.dir, 'Godot') }
  const runtime = join(game.path, 'generated/rooms/_runtime')
  mkdirSync(runtime, { recursive: true })
  mkdirSync(join(game.path, '.workbench'))
  writeFileSync(join(game.path, '.workbench/room-runtime-backups'), '')
  const preview = join(runtime, 'room_preview.gd')
  writeFileSync(preview, '# my preview\n')
  writeFileSync(game.godotPath, '')
  writeFileSync(file, JSON.stringify({ games: [game] }))
  const { openEditor } = await import('../../src/main/infra/godotRunner')
  const { invoke } = await register()
  expect(await invoke('openGodotEditor', game.id)).toMatchObject({
    ok: false, message: expect.stringContaining('직접 고친 방 실행 파일을 보관하지 못했습니다.')
  })
  expect(openEditor).not.toHaveBeenCalled()
  expect(readdirSync(runtime)).toEqual(['room_preview.gd'])
  expect(readFileSync(preview, 'utf8')).toBe('# my preview\n')
})

it('does not point a game at the folder of another one', async () => {
  const [mine, other] = ['mine', 'other'].map((id) => ({ id, path: join(h.dir, id), name: id }))
  for (const { path } of [mine, other]) {
    mkdirSync(path)
    writeFileSync(join(path, 'project.godot'), '[application]\nconfig/name="Game"\n')
  }
  writeFileSync(file, JSON.stringify({ games: [mine, other] }))
  const { getGame, invoke } = await register()
  vi.mocked(dialog.showOpenDialog).mockResolvedValue({ canceled: false, filePaths: [join(other.path, '.')] })
  expect(await invoke('pickGamePath', 'mine')).toEqual({ problem: 'other · 이미 추가한 게임의 폴더' })
  expect(getGame('mine').path).toBe(mine.path)
  // Its own folder again is no problem.
  vi.mocked(dialog.showOpenDialog).mockResolvedValue({ canceled: false, filePaths: [mine.path] })
  expect(await invoke('pickGamePath', 'mine')).toMatchObject({ id: 'mine' })
})

it('keeps the game path, name and watched folders if the settings backup fails', async () => {
  const game = { id: 'mine', path: join(h.dir, 'old'), name: 'Old' }
  const original = JSON.stringify({ games: [game, null] })
  writeFileSync(file, original)
  const picked = join(h.dir, 'new')
  mkdirSync(picked)
  writeFileSync(join(picked, 'project.godot'), '[application]\nconfig/name="New"\n')
  vi.mocked(dialog.showOpenDialog).mockResolvedValue({ canceled: false, filePaths: [picked] })
  h.failRename = true
  const { getGame, gamesChanged, invoke } = await register()

  await expect(invoke('pickGamePath', 'mine')).rejects.toThrow('rename denied')
  expect(readFileSync(file, 'utf8')).toBe(original)
  expect(gamesChanged).toHaveBeenCalledOnce()
  expect(gamesChanged.mock.calls[0][0]).toMatchObject([game])
  expect(getGame('mine')).toMatchObject(game)
})

it('keeps last selection and Godot and agent settings if the atomic save fails', async () => {
  const game = { id: 'mine', path: join(h.dir, 'game'), name: 'Mine', godotPath: '/old/game-godot' }
  const last = { gameId: 'mine', tab: 'todo', item: null }
  const original = JSON.stringify({ games: [game], last, godotPath: '/old/godot', agents: DEFAULT_AGENT_SETTINGS })
  writeFileSync(file, original)
  const { loadConfig, agentSettings, setAgentSettings, invoke } = await register()
  h.failRename = true

  expect(() => invoke('setLast', { ...last, tab: 'gym' })).toThrow('rename denied')
  expect(() => invoke('setGodotPath', null, '/new/godot')).toThrow('rename denied')
  expect(() => invoke('setGodotPath', 'mine', '/new/game-godot')).toThrow('rename denied')
  expect(() => setAgentSettings({ ...DEFAULT_AGENT_SETTINGS, defaultAgent: 'codex' })).toThrow('rename denied')
  expect(readFileSync(file, 'utf8')).toBe(original)
  expect.soft(loadConfig()).toMatchObject({ games: [game], last, godotPath: '/old/godot' })
  expect(agentSettings()).toEqual(DEFAULT_AGENT_SETTINGS)
})

it('backs up duplicate game IDs, then keeps both folders independently selectable', async () => {
  const first = { id: 'same', path: join(h.dir, 'a'), name: 'A' }
  const second = { id: 'same', path: join(h.dir, 'b'), name: 'B' }
  const last = { gameId: 'same', tab: 'assets', item: null }
  const original = JSON.stringify({ games: [first, second], last })
  writeFileSync(file, original)
  const { configLoadWarning, getGame, invoke, loadConfig } = await register()
  expect(configLoadWarning()).toContain('games[1].id')
  const backup = readdirSync(h.dir).find((entry) => entry.startsWith('config.json.broken-'))!
  expect(readFileSync(join(h.dir, backup), 'utf8')).toBe(original)
  const games = loadConfig().games
  expect(games).toMatchObject([first, { ...second, id: expect.any(String) }])
  expect(games[1].id).not.toBe(first.id)
  expect(getGame(games[1].id).path).toBe(second.path)
  expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ games: JSON.parse(JSON.stringify(games)), last })
  invoke('removeGame', games[1].id)
  expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ games: [first], last })
})

it('names the folder when asking to remove one of two games with the same name', async () => {
  const games = ['겨울', '여름'].map((folder) => ({ id: folder, path: join(h.dir, folder), name: 'game' }))
  writeFileSync(file, JSON.stringify({ games }))
  const { dialog } = await import('electron')
  const { invoke, loadConfig } = await register()
  const asked = (): string => (vi.mocked(dialog.showMessageBoxSync).mock.lastCall!.at(-1) as unknown as { message: string }).message
  vi.mocked(dialog.showMessageBoxSync).mockReturnValueOnce(1)
  invoke('removeGame', '여름', true)
  expect(asked()).toContain('“game · 여름”')
  expect(loadConfig().games).toMatchObject([{ id: '겨울', name: 'game' }])
  invoke('removeGame', '겨울', true)
  expect(asked()).toContain('“game”')
})

it('preserves unrecognized settings through unrelated saves', async () => {
  const game = { id: 'mine', path: join(h.dir, 'game'), name: 'Mine', editor: { scale: 2 } }
  const last = { gameId: 'mine', tab: 'todo', item: null, panel: 'future' }
  const agents = { ...DEFAULT_AGENT_SETTINGS, profile: 'work' }
  const original = { games: [game], last, agents, extraSetting: 'keep' }
  writeFileSync(file, JSON.stringify(original))
  const { invoke, setAgentSettings } = await register()
  invoke('setLast', { gameId: 'mine', tab: 'assets', item: null })
  setAgentSettings({ ...DEFAULT_AGENT_SETTINGS, defaultAgent: 'codex' })
  expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({
    ...original, last: { ...last, tab: 'assets' }, agents: { ...agents, defaultAgent: 'codex' }
  })
  expect(readdirSync(h.dir)).toEqual(['config.json'])
})

it('leaves older games at 45 degrees until the user enables floor-line walking', async () => {
  const game = { id: 'mine', path: join(h.dir, 'game'), name: 'Mine' }
  mkdirSync(game.path)
  const project = join(game.path, 'project.godot')
  const original = 'config_version=5\r\n[application]\r\nconfig/name="Mine"\r\nquarter_walk=false'
  writeFileSync(project, original)
  writeFileSync(file, JSON.stringify({ games: [game] }))
  const { invoke } = await register()
  expect(await invoke('getSettings', game.id)).toMatchObject({ quarterWalk: false })
  await invoke('setQuarterWalk', game.id, game.path, false)
  expect(readFileSync(project, 'utf8')).toBe(original)
  await expect(invoke('setQuarterWalk', game.id, 'elsewhere', true)).rejects.toThrow()
  await invoke('setQuarterWalk', game.id, game.path, true)
  expect(readFileSync(project, 'utf8')).toBe(original + '\r\n[workbench_movement]\r\nquarter_walk=true\r\n')
  expect(await invoke('getSettings', game.id)).toMatchObject({ quarterWalk: true })
  const edited = original + '\r\n[workbench_movement]\nquarter_walk = true ; keep\r\n[other]\nquarter_walk=true'
  writeFileSync(project, edited)
  await invoke('setQuarterWalk', game.id, game.path, false)
  expect(readFileSync(project, 'utf8')).toBe(edited.replace(' = true', ' = false'))
})

it.each(['generated/rooms/_runtime', 'generated/workbench_room_runtime'])(
  'aligns an existing game only with confirmation and keeps its project backup (%s)', async runtime => {
  const game = { id: 'mine', path: join(h.dir, 'game'), name: 'Mine' }
  const project = join(game.path, 'project.godot')
  const original = 'config_version=5\r\n\r\n[application]\r\nconfig/name="Mine"'
  const scene = join(game.path, 'generated/rooms/room/published.tscn')
  const sceneText = [
    '[gd_scene load_steps=2 format=3]',
    `[ext_resource type="Script" path="res://${runtime}/room_preview.gd" id="1"]`,
    '[node name="Room" type="Node2D"]',
    'script = ExtResource("1")',
    'map_folder = "res://assets/maps/room"',
    'map_json = "{}"',
    'camera_mode = 1'
  ].join('\n')
  mkdirSync(join(game.path, 'generated/rooms/room'), { recursive: true })
  writeFileSync(scene, sceneText)
  writeFileSync(project, original)
  writeFileSync(file, JSON.stringify({ games: [game] }))
  const { invoke } = await register()
  const confirm = vi.mocked(dialog.showMessageBox)
  confirm.mockResolvedValueOnce({ response: 0, checkboxChecked: false })
    .mockResolvedValueOnce({ response: 1, checkboxChecked: false })

  expect(await invoke('getSettings', game.id)).toMatchObject({ pixelScreen: 'available' })
  await invoke('alignPixelScreen', game.id, game.path)
  expect(readFileSync(project, 'utf8')).toBe(original)
  expect(readdirSync(game.path).sort()).toEqual(['generated', 'project.godot'])
  await invoke('alignPixelScreen', game.id, game.path)
  expect(confirm).toHaveBeenCalledTimes(2)
  expect(readFileSync(scene, 'utf8')).toBe(sceneText)
  expect(readFileSync(project, 'utf8')).toMatch(/^config_version=5\r\n[\s\S]*\r\n\[display\]\r\n/)
  const backups = join(game.path, '.workbench/project-godot-backups')
  expect(readdirSync(backups)).toHaveLength(1)
  expect(readFileSync(join(backups, readdirSync(backups)[0]), 'utf8')).toBe(original)
  expect(await invoke('getSettings', game.id)).toMatchObject({ pixelScreen: 'enabled', smoothScreen: false })
  const pixel = readFileSync(project, 'utf8')
  await expect(invoke('setSmoothScreen', game.id, 'elsewhere', true)).rejects.toThrow()
  await invoke('setSmoothScreen', game.id, game.path, true)
  expect(await invoke('getSettings', game.id)).toMatchObject({ smoothScreen: true, smoothAddonOld: false })
  const addon = join(game.path, 'addons/workbench_play')
  mkdirSync(addon, { recursive: true })
  writeFileSync(join(addon, 'pixel_screen.gd'), 'const OWN_SCREEN_API := 1')
  expect(await invoke('getSettings', game.id)).toMatchObject({ smoothAddonOld: true })
  writeFileSync(join(addon, 'pixel_screen.gd'), 'const SMOOTH_SCREEN_API := 1')
  expect(await invoke('getSettings', game.id)).toMatchObject({ smoothAddonOld: false })
  const smooth = pixel.replace('[workbench_pixel_screen]\r\n', '[workbench_pixel_screen]\r\nsmooth=true\r\n')
  expect(readFileSync(project, 'utf8')).toBe(smooth)
  await invoke('setSmoothScreen', game.id, game.path, false)
  expect(readFileSync(project, 'utf8')).toBe(smooth.replace('smooth=true', 'smooth=false'))
  const mixed = smooth.replace('config_version=5\r\n', 'config_version=5\n').replace('smooth=true', 'smooth = false ; 메모')
  writeFileSync(project, mixed)
  await invoke('setSmoothScreen', game.id, game.path, true)
  expect(readFileSync(project, 'utf8')).toBe(mixed.replace('smooth = false', 'smooth =true'))
  expect(await invoke('getSettings', game.id)).toMatchObject({ hudSize: undefined, hideControls: false })
  await invoke('setHudSize', game.id, game.path, 3)
  await invoke('setHideControls', game.id, game.path, true)
  expect(await invoke('getSettings', game.id)).toMatchObject({ hudSize: 3, hideControls: true, smoothAddonOld: true })
  await invoke('setSmoothScreen', game.id, game.path, false)
  await invoke('setHudSize', game.id, game.path, 2)
  await invoke('setHideControls', game.id, game.path, false)
  expect(await invoke('getSettings', game.id)).toMatchObject({ hudSize: 2, hideControls: false, smoothScreen: false })
})

it.each([
  ['runtime', 'generated/rooms/_runtime', '직접 고친 실행 코드가 있어 자동 적용 불가'],
  ['runtime', 'generated/workbench_room_runtime', '직접 고친 실행 코드가 있어 자동 적용 불가'],
  ['node', 'generated/rooms/_runtime', '직접 고친 방 장면이 있어 자동 적용 불가'],
  ['node', 'generated/workbench_room_runtime', '직접 고친 방 장면이 있어 자동 적용 불가'],
  ['script', 'generated/rooms/_runtime', '직접 고친 방 장면이 있어 자동 적용 불가']
])('refuses pixel scaling for a custom room %s (%s)', async (custom, folder, reason) => {
  const game = { id: 'mine', path: join(h.dir, 'game'), name: 'Mine' }
  const project = join(game.path, 'project.godot')
  const original = '[application]\nrun/main_scene="res://generated/rooms/room/published.tscn"\n'
  const runtime = join(game.path, folder, 'room_preview.gd')
  const scene = join(game.path, 'generated/rooms/room/published.tscn')
  const knownRuntime = readFileSync(resolve('../godot/addons/workbench_play/room_preview.gd'), 'utf8')
  const runtimeContent = custom === 'runtime' ? knownRuntime + '\n# Mine\n' : knownRuntime
  const scriptPath = custom === 'script' ? 'res://custom.gd' : `res://${folder}/room_preview.gd`
  const sceneContent = [
    '[gd_scene load_steps=2 format=3]',
    `[ext_resource type="Script" path="${scriptPath}" id="1"]`,
    '[node name="Room" type="Node2D"]',
    'script = ExtResource("1")',
    'map_folder = "res://assets/maps/room"',
    'map_json = "{}"',
    ...(custom === 'node' ? ['', '[node name="Custom" type="Sprite2D" parent="."]'] : [])
  ].join('\n')
  mkdirSync(join(game.path, folder), { recursive: true })
  mkdirSync(join(game.path, 'generated/rooms/room'), { recursive: true })
  writeFileSync(runtime, runtimeContent)
  writeFileSync(scene, sceneContent)
  writeFileSync(project, original)
  writeFileSync(file, JSON.stringify({ games: [game] }))
  const { invoke } = await register()
  vi.mocked(dialog.showMessageBox).mockResolvedValueOnce({ response: 1, checkboxChecked: false })

  await expect(invoke('alignPixelScreen', game.id, game.path)).rejects.toThrow(
    `${reason} · ${custom === 'runtime' ? runtime : scene}`)
  expect(dialog.showMessageBox).not.toHaveBeenCalled()
  expect(readFileSync(project, 'utf8')).toBe(original)
  expect(readFileSync(runtime, 'utf8')).toBe(runtimeContent)
  expect(readFileSync(scene, 'utf8')).toBe(sceneContent)
})

it('preserves an existing display block without prompting or touching the project', async () => {
  const game = { id: 'mine', path: join(h.dir, 'game'), name: 'Mine' }
  const project = join(game.path, 'project.godot')
  const original = 'config_version=5\n\n[display] ; author settings\nwindow/size/viewport_width=800\n'
  mkdirSync(game.path)
  writeFileSync(project, original)
  writeFileSync(file, JSON.stringify({ games: [game] }))
  const { invoke } = await register()

  expect(await invoke('getSettings', game.id)).toMatchObject({ pixelScreen: 'custom' })
  await expect(invoke('setSmoothScreen', game.id, game.path, true)).rejects.toThrow()
  await invoke('alignPixelScreen', game.id, game.path)
  expect(dialog.showMessageBox).not.toHaveBeenCalled()
  expect(readFileSync(project, 'utf8')).toBe(original)
  expect(readdirSync(game.path)).toEqual(['project.godot'])
})
