// 정리 (2026-11-24): the agents' leftover folders by kind, the suggested ones ticked, sent to the trash by the user.
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AppConfig } from '../../src/shared/types'
import { MANUAL_AGENTS } from './agents-off'

const APP_DIR = join(__dirname, '..', '..')
const LEFTOVER = '11111111-1111-4111-8111-111111111111'
let root = ''
let game = ''
let app: ElectronApplication
let page: Page

const make = (...parts: string[]): string => join(game, 'art/make', ...parts)
function folder(path: string, file: string, body: string): void {
  mkdirSync(path, { recursive: true })
  writeFileSync(join(path, file), body)
}

test.beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-cleanup-'))
  game = join(root, 'game')
  mkdirSync(join(root, 'trash'))
  folder(game, 'project.godot', '[application]\nconfig/name="Cleanup"\n')
  folder(join(game, 'assets/characters/spider'), 'asset.json', JSON.stringify({ version: 1, motions: { walk: { frameWidth: 4, frameHeight: 4, frameCount: 2 } } }))
  folder(make('.animations/a1b2c3d4e5f60718', LEFTOVER), 'request.json', JSON.stringify({ version: 1, id: LEFTOVER, asset: 'spider', motion: 'walk', createdAt: '2026-11-24T00:00:00.000Z' }))
  folder(make('spider'), 'status.json', JSON.stringify({ steps: { '05-joints': { state: 'done' }, '06-parts': { state: 'needs_review' } } }))
  folder(make('spider/05-joints/_attempt-1'), 'base.png', 'joints')
  folder(make('spider/06-parts/_attempt-1'), 'base.png', 'parts')
  folder(make('cave'), 'spec.json', JSON.stringify({ kind: 'map' }))
  folder(make('cave'), 'status.json', JSON.stringify({ steps: { '02-pixel': { state: 'done' }, '05-map': { state: 'needs_review' } } }))
  folder(make('cave/02-pixel/_attempt-1'), 'pixel.png', 'first')
  folder(make('cave/02-pixel/_attempt-2'), 'pixel.png', 'second')
  folder(make('cave/05-map/_attempt-1'), 'map.json', '{}')
  // Moved at 01:30 in Seoul (16:30 UTC the day before): 옮긴 날 is the user's day (G-081).
  const night = new Date('2026-11-26T16:30:00.000Z')
  utimesSync(make('cave/02-pixel/_attempt-1'), night, night)
  const userData = join(root, 'userData')
  mkdirSync(userData)
  const config: AppConfig = { games: [{ id: 'cleanup', path: game, name: 'Cleanup', godotPath: null }], godotPath: null, agents: MANUAL_AGENTS, last: { gameId: 'cleanup', tab: 'cleanup', item: null } }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(process.env)) if (value !== undefined && key !== 'ELECTRON_RENDERER_URL') env[key] = value
  app = await electron.launch({ args: ['.'], cwd: APP_DIR, env: { ...env, WB_USER_DATA: userData, TZ: 'Asia/Seoul' } })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
})

test.afterAll(async () => {
  await app?.close()
  if (root) rmSync(root, { recursive: true, force: true })
})

test('lists the leftover folders by kind and sends the ticked ones to the trash', async ({}, testInfo) => {
  await expect(page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '정리', exact: true })).toHaveAttribute('aria-current', 'page')
  // 2차 V4 (Cleanup.dc.html): a review screen; the kinds are the 목록 칸, the folders one row each.
  const main = page.getByRole('region', { name: '정리' })
  const requests = main.getByRole('region', { name: '애니메이션 요청' })
  const attempts = main.getByRole('region', { name: '방 만들기 지난 시도' })
  const checking = main.getByRole('region', { name: '확인 중인 방 단계의 지난 시도' })
  await expect(requests).toHaveCount(0)
  await expect(attempts.getByRole('checkbox', { name: /02 칸 색상표 · 1번째 시도/ })).not.toBeChecked()
  await expect(attempts).toContainText('2026-11-27')
  // A step still being checked keeps its last attempt for comparing: listed in its own kind, not ticked (G-082).
  await expect(checking.getByRole('checkbox', { name: /05 배치 초안 · 1번째 시도/ })).not.toBeChecked()
  await expect(attempts.getByRole('checkbox', { name: /05 배치 초안/ })).toHaveCount(0)
  await expect(main.getByText('0개 고름')).toBeVisible()
  await expect(main.getByRole('button', { name: '고른 것 휴지통으로' })).toBeDisabled()
  await main.getByRole('button', { name: '쓰지 않는 것 2개 고르기' }).click()
  await expect(main.getByText('2개 고름')).toBeVisible()
  await expect(checking.getByRole('checkbox', { name: /05 배치 초안 · 1번째 시도/ })).not.toBeChecked()
  // Only the kind shown counts and goes. The other kind's ticks stay for when it is shown again.
  const kinds = main.getByRole('navigation', { name: '종류' })
  const send = main.getByRole('button', { name: '고른 것 휴지통으로' })
  await expect(kinds.getByRole('button', { name: /Aseprite 연결 작업/ })).toHaveCount(0)
  await kinds.getByRole('button', { name: /확인 중인 방 단계의 지난 시도/ }).click()
  await expect(main.locator('.screen-head-status')).toContainText('0개 고름')
  await expect(send).toBeDisabled()
  await kinds.getByRole('button', { name: /방 만들기 지난 시도/ }).click()
  await expect(main.locator('.screen-head-status')).toContainText('2개 고름')
  await kinds.getByRole('button', { name: /^전체/ }).click()
  await expect(main.locator('.screen-head-status')).toContainText('2개 고름')
  await page.screenshot({ path: testInfo.outputPath('cleanup.png') })

  // Replace OS trash with a move inside the disposable fixture, preserving the user's Trash.
  await app.evaluate(({ shell }, destination) => {
    shell.trashItem = async (path: string) => {
      const fs = process.getBuiltinModule('fs')
      fs.renameSync(path, `${destination}/${fs.readdirSync(destination).length}`)
    }
  }, join(root, 'trash'))
  await send.click()
  await expect(main.getByRole('button', { name: '휴지통으로 옮기기', exact: true })).toBeEnabled()
  expect(existsSync(make('.animations/a1b2c3d4e5f60718', LEFTOVER))).toBe(true)
  await main.getByRole('button', { name: '취소', exact: true }).click()
  await expect(send).toBeEnabled()
  await expect(main.getByText('2개 고름')).toBeVisible()
  await send.click()
  await main.getByRole('button', { name: '휴지통으로 옮기기', exact: true }).click()
  await expect(main.locator('.view-bar').getByRole('status')).toContainText('2개')
  expect(existsSync(make('.animations/a1b2c3d4e5f60718', LEFTOVER))).toBe(true)
  expect(existsSync(make('cave/02-pixel/_attempt-1'))).toBe(false)
  expect(existsSync(make('cave/02-pixel/_attempt-2'))).toBe(false)
  expect(existsSync(make('spider/05-joints/_attempt-1'))).toBe(true)
  expect(existsSync(make('spider/06-parts/_attempt-1'))).toBe(true)
  await expect(requests).toHaveCount(0)
  await expect(checking.getByRole('checkbox', { name: /05 배치 초안 · 1번째 시도/ })).not.toBeChecked()
  await expect(main.getByRole('button', { name: '쓰지 않는 것 0개 고르기' })).toBeDisabled()
  await expect(main.getByRole('checkbox', { name: '확인 중인 방 단계의 지난 시도 모두 고르기' })).toHaveCount(0)
})

// Runs after the first test (same app and fixture, its trash stub in place).
test('old Aseprite jobs stay out of cleanup when the list reloads', async () => {
  // A finished bridge job and a past room attempt; the page reads them on opening.
  const finished = (id: string): void => {
    folder(make('.aseprite-bridge', id), 'result.json', '{}')
    const old = new Date(Date.now() - 120_000)
    utimesSync(make('.aseprite-bridge', id, 'result.json'), old, old)
  }
  finished('22222222-2222-4222-8222-222222222222')
  folder(make('cave/02-pixel/_attempt-3'), 'pixel.png', 'third')
  const menu = page.getByRole('navigation', { name: '주 메뉴' })
  await menu.getByRole('button', { name: '에셋', exact: true }).click()
  await menu.getByRole('button', { name: '정리', exact: true }).click()
  const main = page.getByRole('region', { name: '정리' })
  const kinds = main.getByRole('navigation', { name: '종류' })
  const status = main.locator('.screen-head-status')
  const bridge = main.getByRole('region', { name: 'Aseprite 연결 작업' })
  await expect(bridge).toHaveCount(0)

  await kinds.getByRole('button', { name: /방 만들기 지난 시도/ }).click()
  await main.getByRole('region', { name: '방 만들기 지난 시도' }).getByRole('checkbox', { name: 'cave · 02 칸 색상표 · 3번째 시도' }).check()
  await expect(status).toContainText('1개 고름')

  // Sending the chosen attempt to the trash reloads the list.
  finished('44444444-4444-4444-8444-444444444444')
  const later = make('cave/02-pixel/_attempt-4')
  folder(later, 'pixel.png', 'fourth')
  await main.getByRole('button', { name: '고른 것 휴지통으로' }).click()
  await main.getByRole('button', { name: '휴지통으로 옮기기', exact: true }).click()
  await expect(main.locator('.view-bar').getByRole('status')).toContainText('1개')
  await kinds.getByRole('button', { name: /^전체/ }).click()
  const request = main.getByRole('region', { name: '방 만들기 지난 시도' }).getByRole('checkbox', { name: 'cave · 02 칸 색상표 · 4번째 시도' })
  await expect(request).not.toBeChecked()
  await expect(bridge).toHaveCount(0)
  await expect(status).toContainText('0개 고름')
  await request.check()
  await main.getByRole('button', { name: '고른 것 휴지통으로' }).click()
  await main.getByRole('button', { name: '휴지통으로 옮기기', exact: true }).click()
  await expect.poll(() => existsSync(later)).toBe(false)
  expect(existsSync(make('.aseprite-bridge/22222222-2222-4222-8222-222222222222'))).toBe(true)
  expect(existsSync(make('.aseprite-bridge/44444444-4444-4444-8444-444444444444'))).toBe(true)
})

// T7 review P2-1: an attempt ticked because its step was confirmed is unticked when the step is asked again.
test('a ticked attempt whose step goes back to being checked is unticked', async () => {
  folder(make('cave/02-pixel/_attempt-5'), 'pixel.png', 'fifth')
  const menu = page.getByRole('navigation', { name: '주 메뉴' })
  await menu.getByRole('button', { name: '에셋', exact: true }).click()
  await menu.getByRole('button', { name: '정리', exact: true }).click()
  const main = page.getByRole('region', { name: '정리' })
  await main.getByRole('navigation', { name: '종류' }).getByRole('button', { name: /^전체/ }).click()
  const row = main.getByRole('checkbox', { name: /02 칸 색상표 · 5번째 시도/ })
  await main.getByRole('button', { name: /쓰지 않는 것 \d+개 고르기/ }).click()
  await expect(row).toBeChecked()
  writeFileSync(make('cave/status.json'), JSON.stringify({ steps: { '02-pixel': { state: 'needs_review' }, '05-map': { state: 'pending' } } }))
  await expect(main.getByRole('region', { name: '확인 중인 방 단계의 지난 시도' }).getByRole('checkbox', { name: /02 칸 색상표 · 5번째 시도/ })).not.toBeChecked()
})
