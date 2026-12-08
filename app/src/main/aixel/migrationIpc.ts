import { readFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { app, BrowserWindow, dialog } from 'electron'
import type { MigrationApprovedCopy, MigrationBatchCommand } from '../../shared/migration'
import { getGame, godotPathFor, loadConfig } from '../config'
import { handle, type MainContext } from '../context'
import { registrationPath } from '../assets/registrationOutput'
import { writeJsonAtomic } from '../infra/jsonStore'
import { readLibraryInfo } from './library'
import { createMigration, migrationView } from './migration'
import { migrationPlans, requireCopy } from './migrationFiles'
import { migrationReplay } from './migrationReplay'

const approvalFile = () => join(app.getPath('userData'), 'migration-copies.json')

function approvals(): MigrationApprovedCopy[] {
  try { return JSON.parse(readFileSync(approvalFile(), 'utf8')) as MigrationApprovedCopy[] }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
}

const originals = () => loadConfig().games.flatMap(game => game.aixelLibrary ? [game.path, game.aixelLibrary] : [game.path])
const visible = (copy: MigrationApprovedCopy, gameId: string) => copy.source.mode === 'rehearsal' || copy.source.gameId === gameId

export function registerMigrationIpc(ctx: MainContext) {
  const busy = new Set<string>()
  const pick = async (title: string) => {
    const win = BrowserWindow.getFocusedWindow() ?? ctx.getWindow()
    const options = { title, properties: ['openDirectory' as const] }
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    return result.canceled || !result.filePaths[0] ? null : realpathSync(result.filePaths[0])
  }
  const approved = (gameId: string, root: string) => {
    const copies = approvals()
    const copy = copies.find(item => item.source.root === root && visible(item, gameId))
    if (!copy) throw new Error('이전할 사본을 먼저 고르세요.')
    requireCopy(root, originals(), copy.library?.root)
    if (copy.library) requireCopy(copy.library.root, originals(), root)
    return { copies, copy }
  }
  handle('migrationList', gameId => {
    getGame(gameId)
    const copies = approvals().filter(copy => visible(copy, gameId))
    const plans = copies.flatMap(({ source }) => {
      try { requireCopy(source.root, originals()) } catch { return [] }
      return migrationPlans(source.root).map(plan => migrationView(plan, busy.has(source.root)))
    })
    return { copies, plans }
  })
  handle('migrationPickCopy', async (gameId, rehearsal) => {
    getGame(gameId)
    const root = await pick(rehearsal ? '리그 연습 사본 고르기' : '이전할 게임 사본 고르기')
    if (!root) return null
    const copies = approvals()
    const previous = copies.find(item => item.source.root === root)
    if (previous && (!visible(previous, gameId) || (previous.source.mode === 'rehearsal') !== rehearsal)) {
      throw new Error('이미 다른 게임이나 연습용으로 승인한 사본입니다.')
    }
    requireCopy(root, [...originals(), ...copies.filter(item => item !== previous).map(item => item.source.root),
      ...copies.flatMap(item => item.library ? [item.library.root] : [])])
    if (!rehearsal && !registrationPath(root, 'project.godot').stat?.isFile()) throw new Error('게임 사본의 project.godot를 찾을 수 없습니다.')
    if (!previous) writeJsonAtomic(approvalFile(), [...copies, { source: rehearsal ? { mode: 'rehearsal', root } : { mode: 'game', root, gameId }, library: null }])
    return root
  })
  handle('migrationPickLibrary', async (gameId, root) => {
    const folder = await pick('사본에 쓸 aixel 라이브러리 고르기')
    if (!folder) return
    const { copies, copy } = approved(gameId, root)
    if (busy.has(root)) throw new Error('진행 중에는 라이브러리를 바꿀 수 없습니다.')
    requireCopy(folder, [...originals(), ...copies.map(item => item.source.root)])
    const info = readLibraryInfo(folder)
    if ('why' in info) throw new Error(info.why)
    copy.library = { root: folder, libraryId: info.libraryId }
    writeJsonAtomic(approvalFile(), copies)
  })
  handle('migrationBatch', async (gameId, command: MigrationBatchCommand) => {
    const game = getGame(gameId)
    const service = createMigration({ replay: migrationReplay(godotPathFor(game) ?? process.env.GODOT_BIN ?? null) })
    const perform = async (root: string, run: () => Promise<unknown>) => {
      if (busy.has(root)) return { root, why: '이 사본의 이전이 진행 중입니다.' }
      busy.add(root)
      try { await run(); return { root, why: null } }
      catch (error) { return { root, why: error instanceof Error ? error.message : String(error) } }
      finally { busy.delete(root) }
    }
    const run = (root: string, planId: string, action: Exclude<MigrationBatchCommand['action'], 'survey'>) => perform(root, async () => {
      approved(gameId, root)
      const plan = migrationPlans(root).find(item => item.planId === planId)
      if (!plan || (plan.source.mode === 'game' && plan.source.gameId !== gameId)) throw new Error('승인된 사본의 계획을 고르세요.')
      requireCopy(plan.library.root, [...originals(), ...approvals().map(item => item.source.root)])
      return service.run(root, planId, action, command.action === 'recheck' ? command.entries : [],
        command.action === 'abandon' ? command.entryId : undefined)
    })
    if (command.action === 'survey') {
      return Promise.all(command.copies.map(({ source }) => perform(source.root, async () => {
        const { copy } = approved(gameId, source.root)
        if (!copy.library) throw new Error('사본에 쓸 aixel 라이브러리를 고르세요.')
        await service.survey({ source: copy.source, library: copy.library })
      })))
    }
    if ('plans' in command) return Promise.all(command.plans.map(item => run(item.root, item.planId, command.action)))
    return [await run(command.root, command.planId, command.action)]
  })
}
