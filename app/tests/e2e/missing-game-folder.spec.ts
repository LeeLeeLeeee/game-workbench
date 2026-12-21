import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AppConfig } from '../../src/shared/types'
import { MANUAL_AGENTS } from './agents-off'

const missingTitle = '게임 폴더를 찾을 수 없습니다'
const project = '[application]\nconfig/name="온보딩"\n'

async function openWorkbench() {
  const root = mkdtempSync(join(tmpdir(), 'wb-missing-game-'))
  const missing = join(root, '온보딩')
  const moved = join(root, '옮긴 온보딩')
  const healthy = join(root, '정상 게임')
  const userData = join(root, 'userData')
  for (const folder of [moved, healthy, userData]) mkdirSync(folder)
  writeFileSync(join(moved, 'project.godot'), project)
  writeFileSync(join(healthy, 'project.godot'), '[application]\nconfig/name="정상 게임"\n')
  const configFile = join(userData, 'config.json')
  const config: AppConfig = {
    games: [
      { id: 'onboarding', name: '온보딩', displayName: '내 온보딩', path: missing, godotPath: null },
      { id: 'healthy', name: '정상 게임', path: healthy, godotPath: null }
    ],
    godotPath: null,
    agents: MANUAL_AGENTS,
    last: { gameId: 'onboarding', tab: 'todo', item: null }
  }
  writeFileSync(configFile, JSON.stringify(config))
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => name !== 'ELECTRON_RENDERER_URL'))
  try {
    const app = await electron.launch({ args: ['.'], cwd: join(__dirname, '..', '..'), env: { ...env, WB_USER_DATA: userData } })
    return { app, root, missing, moved, config, configFile }
  } catch (error) {
    rmSync(root, { recursive: true, force: true })
    throw error
  }
}

function chooseFolder(app: ElectronApplication, folder: string | null) {
  return app.evaluate(({ dialog }, picked) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: picked === null, filePaths: picked === null ? [] : [picked] })
  }, folder)
}

test('shows recovery in every menu and reconnects the existing game to its new folder', async () => {
  const { app, root, missing, moved, config, configFile } = await openWorkbench()
  try {
    const page = await app.firstWindow()
    const nav = page.getByRole('navigation', { name: '주 메뉴' })
    const heading = page.getByRole('heading', { name: missingTitle })
    const pick = page.getByRole('button', { name: '다른 폴더 고르기' })
    const manage = page.getByRole('combobox', { name: '게임', exact: true })
    await expect(nav.getByRole('button', { name: '할 일', exact: true })).toHaveAttribute('aria-current', 'page')
    for (const name of ['할 일', '에셋', '방', '스킬·이펙트', '검사', '정리']) {
      const menu = nav.getByRole('button', { name, exact: true })
      await menu.click()
      await expect(menu).toHaveAttribute('aria-current', 'page')
      await expect(heading).toBeVisible()
      await expect(page.getByText(`· ${missing}`, { exact: true })).toBeVisible()
      await expect(pick).toBeEnabled()
      await expect(manage).toBeEnabled()
      await expect(page.getByRole('button', { name: '목록에서 빼기' })).toHaveCount(0)
      await expect(page.getByText('할 일을 불러오는 중…')).toHaveCount(0)
    }
    await nav.getByRole('button', { name: '할 일', exact: true }).click()

    const games = page.getByRole('combobox', { name: '게임', exact: true })
    await expect(games).toHaveValue('내 온보딩')
    const gamePosition = await games.boundingBox()
    await games.click()
    const absent = page.getByRole('option', { name: '내 온보딩 폴더 없음' })
    await expect(absent).toBeVisible()
    expect(await games.boundingBox()).toEqual(gamePosition)
    await page.getByRole('option', { name: '정상 게임', exact: true }).click()
    await expect(page.getByRole('heading', { name: '할 일', exact: true })).toBeVisible()
    await games.click()
    await absent.click()
    await expect(heading).toBeVisible()

    await chooseFolder(app, null)
    await pick.click()
    await expect(pick).toBeEnabled()
    await expect(heading).toBeVisible()
    expect(JSON.parse(readFileSync(configFile, 'utf8')).games).toEqual(config.games)

    await chooseFolder(app, root)
    await pick.click()
    await expect(page.getByRole('alert')).toContainText('project.godot를 찾을 수 없습니다.')
    expect(JSON.parse(readFileSync(configFile, 'utf8')).games).toEqual(config.games)

    await chooseFolder(app, moved)
    await pick.click()
    await expect(page.getByRole('heading', { name: '할 일', exact: true })).toBeVisible()
    await expect(heading).toHaveCount(0)
    expect(JSON.parse(readFileSync(configFile, 'utf8')).games).toEqual([{ ...config.games[0], path: moved }, config.games[1]])

    const parked = join(root, '다시 옮긴 온보딩')
    renameSync(moved, parked)
    await expect(heading).toBeVisible()
    await expect(page.getByText(`· ${moved}`, { exact: true })).toBeVisible()
    renameSync(parked, moved)
    await expect(page.getByRole('heading', { name: '할 일', exact: true })).toBeVisible()
  } finally {
    await app.close()
    rmSync(root, { recursive: true, force: true })
  }
})

test('confirms removal once and only removes the configuration entry', async () => {
  const { app, root, missing, moved, config, configFile } = await openWorkbench()
  try {
    const page = await app.firstWindow()
    await page.getByRole('combobox', { name: '게임', exact: true }).click()
    await page.getByRole('option', { name: '게임 관리…', exact: true }).click()
    const remove = page.getByRole('button', { name: '게임 목록에서 빼기' })
    const chooseRemoval = (answer: number) => app.evaluate(({ dialog }, { answer, missing, moved }) => {
      let calls = 0
      dialog.showMessageBoxSync = (windowOrOptions: Electron.BaseWindow | Electron.MessageBoxSyncOptions, options?: Electron.MessageBoxSyncOptions) => {
        const confirmation = options ?? ('message' in windowOrOptions ? windowOrOptions : null)
        if (++calls > 1 || confirmation?.buttons?.join('/') !== '취소/목록에서 빼기') throw new Error('Unexpected confirmation')
        // The folder may come back while the user is deciding whether to remove the entry.
        if (answer === 1) process.getBuiltinModule('node:fs').renameSync(moved, missing)
        return answer
      }
    }, { answer, missing, moved })
    await chooseRemoval(0)
    await remove.click()
    await expect(remove).toBeEnabled()
    await expect(page.getByRole('heading', { name: missingTitle })).toBeVisible()
    expect(JSON.parse(readFileSync(configFile, 'utf8')).games).toEqual(config.games)

    await chooseRemoval(1)
    await remove.click()
    await expect(page.getByRole('combobox', { name: '게임', exact: true })).toHaveValue('정상 게임')
    await expect(page.getByRole('heading', { name: '할 일', exact: true })).toBeVisible()
    expect(JSON.parse(readFileSync(configFile, 'utf8'))).toMatchObject({
      games: [config.games[1]], last: { gameId: 'healthy', tab: 'todo' }
    })
    expect(readdirSync(missing)).toEqual(['project.godot'])
    expect(readFileSync(join(missing, 'project.godot'), 'utf8')).toBe(project)
  } finally {
    await app.close()
    rmSync(root, { recursive: true, force: true })
  }
})
