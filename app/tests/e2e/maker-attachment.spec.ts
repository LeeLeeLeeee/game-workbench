import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AppConfig } from '../../src/shared/types'
import { addAttachmentWalk, finishAttachedDirections, makeRegisteredCharacter, makeRegisteredItem } from '../fixtures/maker-attachment'
import { MANUAL_AGENTS } from './agents-off'

const APP_DIR = join(__dirname, '..', '..')
let root = ''
let game = ''
let app: ElectronApplication | undefined

test.beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'wb-attach-e2e-'))
  game = join(root, 'game')
  mkdirSync(game)
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Attachment Test"\n')
})

async function launch() {
  const userData = join(root, 'userData')
  mkdirSync(userData)
  const config: AppConfig = {
    games: [{ id: 'attachment', path: game, name: 'Attachment Test', godotPath: null }],
    godotPath: null, agents: MANUAL_AGENTS, last: { gameId: 'attachment', tab: 'assets', item: null }
  }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] =>
    entry[0] !== 'ELECTRON_RENDERER_URL' && entry[1] !== undefined))
  app = await electron.launch({ args: ['.'], cwd: APP_DIR, env: { ...env, WB_USER_DATA: userData } })
  return app.firstWindow()
}

test.afterEach(async () => {
  await app?.close()
  app = undefined
  rmSync(root, { recursive: true, force: true })
})

test('attaches directions from a registered character and explains missing motion directions after registration', async () => {
  const { char, maker, destination } = makeRegisteredCharacter(game)
  addAttachmentWalk(destination)
  const page = await launch()
  const card = page.getByRole('main', { name: '에셋 목록' }).locator(`[data-card="registered:${char}"]`)
  await card.click()
  await page.getByRole('button', { name: '방향 세트 붙이기' }).click()
  const sheet = page.getByRole('region', { name: '에셋 한 장' })
  await expect(sheet.getByRole('heading', { name: '숲의 기사' })).toBeVisible()
  await expect(sheet.getByText('방향 그림', { exact: true }).first()).toBeVisible()
  await expect(sheet.getByRole('button', { name: '실행', exact: true })).toBeVisible()
  finishAttachedDirections(maker)
  await sheet.getByRole('button', { name: '게임에 다시 넣기', exact: true }).click()
  const notice = '기존 동작 1개는 새 방향 그림이 없습니다. 게임은 기준 방향을 뒤집어 씁니다.'
  await expect(sheet.getByRole('status').filter({ hasText: notice })).toBeVisible()
  await sheet.getByRole('button', { name: '에셋', exact: true }).click()
  await card.click()
  const motions = page.getByRole('navigation', { name: '동작' })
  await expect(motions.getByText(notice)).toBeVisible()
  await expect(motions.getByRole('button', { name: '위 방향 요청' })).toBeVisible()
})

test('chooses the character by display name and attaches weapon poses from a registered held item', async () => {
  const { char: actor } = makeRegisteredCharacter(game)
  const { char } = makeRegisteredItem(game)
  const page = await launch()
  await page.getByRole('main', { name: '에셋 목록' }).locator(`[data-card="registered:${char}"]`).click()
  const attach = page.getByRole('button', { name: '무기 자세 붙이기' })
  await expect(attach).toBeDisabled()
  const character = page.getByRole('combobox', { name: '들 캐릭터' })
  await expect(character.getByRole('option', { name: '숲의 기사' })).toHaveAttribute('value', actor)
  await character.selectOption({ label: '숲의 기사' })
  await attach.click()
  const sheet = page.getByRole('region', { name: '에셋 한 장' })
  await expect(sheet.getByRole('heading', { name: '연습용 검' })).toBeVisible()
  await expect(sheet.getByText('무기 자세', { exact: true }).first()).toBeVisible()
  await expect(sheet.getByRole('button', { name: '실행', exact: true })).toBeVisible()
})
