// A minimal game with two experiment histories for the 할 일 deletion dialog.
import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { MANUAL_AGENTS } from './agents-off'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createExperiment, saveRequest, setVerdict } from '../../src/main/gym/experiments'
import { agentTargetKey } from '../../src/shared/agents'
import { newSpec } from '../../src/shared/maker/spec'
import type { TodoView } from '../../src/shared/todo'
import { IPC } from '../../src/shared/ipc'
import type { AppConfig } from '../../src/shared/types'
import { launchApp } from '../fixtures/launch'

const APP_DIR = join(__dirname, '..', '..')
const previousAttempts = [
  { state: 'waiting', name: '이전 시도 대기', message: '이전 시도(결과 1)로 돌아갑니다. 할 일에 다시 표시됩니다.' },
  { state: 'rejected', name: '이전 시도 제외', message: '이전 시도(결과 1)로 돌아갑니다. 할 일에서는 숨겨집니다.' }
]

test.describe.configure({ mode: 'serial' })

let root = ''
let game = ''
let app: ElectronApplication
let page: Page

const dir = (char: string, gameDir = game): string => join(gameDir, 'art', 'make', char)
const list = (): Locator => page.getByRole('complementary', { name: '할 일 목록' })
// 2026-11-25 (ux-redesign U1): the review screen's 화면 머리 holds the item's name (h1) and its 상태 한 줄 (state · what to do).







test.beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-todo-'))
  game = join(root, 'game')
  mkdirSync(join(game, '.workbench'), { recursive: true })
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Todo Test"\n')
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', palette: null, defaultFps: 10 }))
  const repo = join(APP_DIR, '..')
  const request = { want: '피격 검사', problem: '', keep: '' }
  for (const { state, name } of previousAttempts) {
    const created = createExperiment(game, { name, kind: 'logic', targetLabel: '피격', scene: 'hit', staging: null, importedFrom: null })
    if (!created.ok) throw new Error(created.message)
    expect(saveRequest(game, repo, created.id, request, null)).toEqual({ ok: true, id: 'a1' })
    if (state === 'rejected') {
      expect(setVerdict(game, repo, created.id, 'a1', { kind: 'reject', reason: '사용 안 함' })).toEqual({ ok: true, id: 'a1' })
    }
    expect(saveRequest(game, repo, created.id, request, 'a1')).toEqual({ ok: true, id: 'a2' })
  }
  const userData = join(root, 'userData')
  mkdirSync(userData)
  const config: AppConfig = {
    games: [{ id: 'todo-game', path: game, name: 'Todo Test', godotPath: null }],
    godotPath: null,
    last: { gameId: 'todo-game', tab: 'todo', item: null },
    agents: MANUAL_AGENTS
  }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config, null, 2))
  app = await launchApp(userData)
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
})

test.afterAll(async () => {
  if (app) {
    await app.evaluate(({ dialog }) => { dialog.showMessageBoxSync = () => 1 })
    await app.close()
  }
  if (root) rmSync(root, { recursive: true, force: true })
})

test('describes whether the previous experiment attempt returns to the list', async () => {
  for (const { name, message } of previousAttempts) {
    await list().getByRole('button', { name: new RegExp(name) }).click({ button: 'right' })
    await page.getByRole('menuitem', { name: '삭제', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: '실험 시도 삭제' })
    await expect(dialog.getByText(message, { exact: true })).toBeVisible()
    await dialog.getByRole('button', { name: '취소', exact: true }).click()
  }
})

test('recovers a selected room whose spec could not be read', async () => {
  const char = 'broken_room'
  const target = { kind: 'make', gameId: 'todo-game', char } as const
  const specFile = join(dir(char), 'spec.json')
  mkdirSync(dir(char), { recursive: true })
  writeFileSync(specFile, '{')
  const todo: TodoView = { gameId: target.gameId, items: [{
    key: agentTargetKey(target), target, group: 'review', title: '복구 시험 방', task: '확인 필요', run: null, updatedAt: new Date().toISOString()
  }] }
  // Simulate a row already loaded before spec.json became unreadable.
  await app.evaluate(({ ipcMain, shell, BrowserWindow }, { list, todo }) => {
    ipcMain.removeHandler(list)
    ipcMain.handle(list, () => todo)
    shell.showItemInFolder = (file) => {
      void BrowserWindow.getAllWindows()[0].webContents.executeJavaScript(
        `document.body.dataset.revealedSpec = ${JSON.stringify(file)}`
      )
    }
  }, { list: IPC.todoList, todo })
  await page.reload()
  await list().getByRole('button', { name: /복구 시험 방/ }).click()
  await expect(page.getByRole('alert')).toContainText('spec.json을 고쳐 다시 여세요.')
  await page.getByRole('button', { name: 'spec.json 위치 열기', exact: true }).click()
  await expect(page.locator('body')).toHaveAttribute('data-revealed-spec', specFile)

  const fixed = newSpec(char, { kind: 'map', map: { size: [8, 8], tileSize: 16, view: 'side', tilesets: [], props: [], description: '복구한 방' } }, new Date().toISOString())
  if (!fixed.ok) throw new Error(JSON.stringify(fixed.problems))
  const retry = page.getByRole('button', { name: '다시 열기', exact: true })
  await expect(retry).toBeVisible()
  writeFileSync(specFile, JSON.stringify(fixed.value))
  await retry.click()
  await expect(retry).toHaveCount(0)
  await expect(page.getByRole('main', { name: '결정' }).getByRole('list', { name: '제작 단계' })).toBeVisible()
})
