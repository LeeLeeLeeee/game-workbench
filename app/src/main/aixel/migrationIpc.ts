import { readFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { app, BrowserWindow, dialog, shell, type MessageBoxOptions } from 'electron'
import type { GameEntry } from '../../shared/contracts/shell'
import type { MigrationApprovedCopy, MigrationBatchCommand, MigrationSource } from '../../shared/migration'
import { getGame, godotPathFor, loadConfig } from '../config'
import { handle, type MainContext } from '../context'
import { registrationPath } from '../assets/registrationOutput'
import { writeJsonAtomic } from '../infra/jsonStore'
import { readLibraryInfo } from './library'
import { createMigration, migrationView } from './migration'
import { migrationPlans, migrationRealpath, requireCopy, requireMigrationLibrary, requireOriginal } from './migrationFiles'
import { migrationReplay } from './migrationReplay'

const approvalFile = () => join(app.getPath('userData'), 'migration-copies.json')

function approvals(): MigrationApprovedCopy[] {
  try { return JSON.parse(readFileSync(approvalFile(), 'utf8')) as MigrationApprovedCopy[] }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
}

const configuredLibraries = (games: GameEntry[]) => games.flatMap(game => game.aixelLibrary ? [game.aixelLibrary] : [])
const originals = () => {
  const { games } = loadConfig()
  return [...games.map(game => game.path), ...configuredLibraries(games)]
}
const visible = (copy: MigrationApprovedCopy, gameId: string) => copy.source.mode === 'rehearsal' || copy.source.gameId === gameId

function requireOriginalSource(root: string, game: GameEntry, copies: MigrationApprovedCopy[], previous?: MigrationApprovedCopy) {
  const { games } = loadConfig()
  requireOriginal(root, game.path, [
    ...games.filter(item => item.id !== game.id).map(item => item.path),
    ...configuredLibraries(games),
    ...copies.filter(item => item !== previous).map(item => item.source.root),
    ...copies.flatMap(item => item.library ? [item.library.root] : [])
  ])
  if (!registrationPath(root, 'project.godot').stat?.isFile()) throw new Error('게임 원본의 project.godot를 찾을 수 없습니다.')
}

function requireSource(game: GameEntry, copy: MigrationApprovedCopy, copies: MigrationApprovedCopy[]) {
  const { source, library } = copy
  if (source.mode !== 'original') {
    requireCopy(source.root, [...originals(), ...(library ? [library.root] : [])])
    return
  }
  if (source.gameId !== game.id || !source.confirmedAt) throw new Error('현재 게임의 원본 이전을 먼저 확인하세요.')
  requireOriginalSource(source.root, game, copies, copy)
}

function requireLibrary(root: string, game: GameEntry, source: MigrationSource, copies: MigrationApprovedCopy[]) {
  const { games } = loadConfig()
  const ownLibrary = source.mode === 'original' && game.aixelLibrary ? migrationRealpath(game.aixelLibrary) : null
  const libraries = configuredLibraries(games).filter(path => root !== ownLibrary || migrationRealpath(path) !== ownLibrary)
  requireMigrationLibrary(root, [...games.map(item => item.path), ...copies.map(item => item.source.root), ...libraries])
}

function matchesApproval(source: MigrationSource, approved: MigrationSource) {
  if (approved.mode === 'original') {
    return source.mode === 'original' && source.gameId === approved.gameId && source.confirmedAt === approved.confirmedAt
  }
  if (approved.mode === 'rehearsal') return source.mode === 'rehearsal'
  return source.mode === 'game' && source.gameId === approved.gameId
}

export function registerMigrationIpc(ctx: MainContext) {
  const busy = new Set<string>()
  const window = () => BrowserWindow.getFocusedWindow() ?? ctx.getWindow()
  const pick = async (title: string) => {
    const win = window()
    const options = { title, properties: ['openDirectory' as const] }
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    return result.canceled || !result.filePaths[0] ? null : realpathSync(result.filePaths[0])
  }
  const approved = (game: GameEntry, root: string, writing = false) => {
    const copies = approvals()
    const copy = copies.find(item => item.source.root === root && visible(item, game.id))
    if (!copy) throw new Error('현재 게임에서 이전할 사본을 고르거나 원본 이전을 확인하세요.')
    requireSource(game, copy, copies)
    if (writing && copy.source.mode === 'original' && copy.backupConfirmed !== true) {
      throw new Error('게임 원본의 백업을 먼저 확인하세요.')
    }
    return { copies, copy }
  }
  handle('migrationList', gameId => {
    const game = getGame(gameId)
    const records = approvals()
    const copies = records.filter(copy => visible(copy, gameId))
    const plans = copies.flatMap(copy => {
      try { requireSource(game, copy, records) } catch { return [] }
      return migrationPlans(copy.source.root).filter(plan => matchesApproval(plan.source, copy.source))
        .map(plan => migrationView(plan, busy.has(copy.source.root)))
    })
    return { copies, plans }
  })
  handle('migrationPickCopy', async (gameId, rehearsal) => {
    getGame(gameId)
    const root = await pick(rehearsal ? '리그 연습 사본 고르기' : '이전할 게임 사본 고르기')
    if (!root) return null
    const copies = approvals()
    const previous = copies.find(item => item.source.root === root)
    if (previous && (!visible(previous, gameId) || previous.source.mode !== (rehearsal ? 'rehearsal' : 'game'))) {
      throw new Error('이미 다른 게임이나 연습용으로 승인한 사본입니다.')
    }
    requireCopy(root, [...originals(), ...copies.filter(item => item !== previous).map(item => item.source.root),
      ...copies.flatMap(item => item.library ? [item.library.root] : [])])
    if (!rehearsal && !registrationPath(root, 'project.godot').stat?.isFile()) throw new Error('게임 사본의 project.godot를 찾을 수 없습니다.')
    if (!previous) writeJsonAtomic(approvalFile(), [...copies, { source: rehearsal ? { mode: 'rehearsal', root } : { mode: 'game', root, gameId }, library: null }])
    return root
  })
  handle('migrationConfirmOriginal', async gameId => {
    const game = getGame(gameId)
    const root = realpathSync(game.path)
    const validate = () => {
      const copies = approvals()
      const previous = copies.find(item => item.source.mode === 'original' && item.source.root === root && item.source.gameId === gameId)
      requireOriginalSource(root, getGame(gameId), copies, previous)
      return { copies, previous }
    }
    validate()
    const win = window()
    const options: MessageBoxOptions = {
      type: 'warning', title: '원본에 옮기기', message: root,
      detail: '이전을 시작하면 원본의 등록 폴더와 .workbench에 씁니다.',
      buttons: ['취소', '백업했음', '원본 폴더 열기'], defaultId: 0, cancelId: 0, noLink: true
    }
    for (;;) {
      const { response } = win ? await dialog.showMessageBox(win, options) : await dialog.showMessageBox(options)
      if (response === 1) break
      if (response !== 2) return null
      validate()
      const problem = await shell.openPath(root)
      if (problem) throw new Error(problem)
    }
    const { copies, previous } = validate()
    if (previous && previous.backupConfirmed !== true) {
      previous.backupConfirmed = true
      writeJsonAtomic(approvalFile(), copies)
    } else if (!previous) {
      writeJsonAtomic(approvalFile(), [...copies, { source: { mode: 'original', root, gameId, confirmedAt: new Date().toISOString() }, library: null, backupConfirmed: true }])
    }
    return root
  })
  handle('migrationPickLibrary', async (gameId, root) => {
    const folder = await pick('이전에 쓸 aixel 라이브러리 고르기')
    if (!folder) return
    const game = getGame(gameId)
    const { copies, copy } = approved(game, root)
    if (busy.has(root)) throw new Error('진행 중에는 라이브러리를 바꿀 수 없습니다.')
    requireLibrary(folder, game, copy.source, copies)
    const info = readLibraryInfo(folder)
    if ('why' in info) throw new Error(info.why)
    copy.library = { root: folder, libraryId: info.libraryId }
    writeJsonAtomic(approvalFile(), copies)
  })
  handle('migrationBatch', async (gameId, command: MigrationBatchCommand) => {
    const game = getGame(gameId)
    const service = createMigration({ replay: migrationReplay(godotPathFor(game) ?? process.env.GODOT_BIN ?? null) })
    const perform = async (root: string, run: () => Promise<unknown>) => {
      if (busy.has(root)) return { root, why: '이 폴더의 이전이 진행 중입니다.' }
      busy.add(root)
      try { await run(); return { root, why: null } }
      catch (error) { return { root, why: error instanceof Error ? error.message : String(error) } }
      finally { busy.delete(root) }
    }
    const run = (root: string, planId: string, action: Exclude<MigrationBatchCommand['action'], 'survey'>) => perform(root, async () => {
      const game = getGame(gameId)
      const { copies, copy } = approved(game, root, true)
      const plan = migrationPlans(root).find(item => item.planId === planId)
      if (!plan || !matchesApproval(plan.source, copy.source)) throw new Error('승인된 이전 대상의 계획을 고르세요.')
      requireLibrary(plan.library.root, game, copy.source, copies)
      return service.run(root, planId, action, command.action === 'recheck' ? command.entries : [],
        command.action === 'abandon' ? command.entryId : undefined)
    })
    if (command.action === 'survey') {
      return Promise.all(command.copies.map(({ source, withoutStyle }) => perform(source.root, async () => {
        const game = getGame(gameId)
        const { copies, copy } = approved(game, source.root, true)
        if (!copy.library) throw new Error('이전에 쓸 aixel 라이브러리를 고르세요.')
        requireLibrary(copy.library.root, game, copy.source, copies)
        await service.survey({ source: copy.source, library: copy.library,
          ...(copy.source.mode === 'game' && withoutStyle === true ? { withoutStyle } : {}) })
      })))
    }
    if ('plans' in command) return Promise.all(command.plans.map(item => run(item.root, item.planId, command.action)))
    return [await run(command.root, command.planId, command.action)]
  })
}
