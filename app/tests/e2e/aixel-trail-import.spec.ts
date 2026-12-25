// W219: a snake (v4 bundle) comes in with its three pictures, meets a picture edited in the game, and gives them up when asked.
import { expect, test } from '@playwright/test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { aixelAssetName } from '../../src/main/assets/aixelIdentity'
import { trailWay } from '../../src/shared/characterStage'
import type { AppConfig } from '../../src/shared/types'
import { SNAKE, SNAKE_ID, SNAKE_LIBRARY, sendSnake, snakePicture, snakeRed, WALK } from '../fixtures/aixel-snake'
import { launchApp } from '../fixtures/launch'
import { captureDir } from '../fixtures/test-run'

const APP_DIR = join(__dirname, '..', '..')
const SHOTS = captureDir('AIXEL_SHOTS', 'aixel-trail-shots', APP_DIR)
const BASIS = readFileSync(join(APP_DIR, 'tests/fixtures/aixel-bundle/기준그림.png'))

test('a snake is previewed, installed, compared part by part and taken away only when asked', async () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-aixel-trail-'))
  const game = join(root, 'game'), library = join(root, 'library'), userData = join(root, 'user-data')
  const folder = join(library, 'exports', SNAKE_ID), dir = join(game, 'assets/characters', aixelAssetName(SNAKE_ID))
  for (const path of [join(game, '.workbench'), join(game, 'art/make'), library, userData]) mkdirSync(path, { recursive: true })
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="뱀 시험"\n')
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters' }))
  writeFileSync(join(game, 'art/make/_game.json'), JSON.stringify({ version: 1, tileSize: 32, view: 'top-down' }))
  writeFileSync(join(library, 'library.json'), JSON.stringify({ schemaVersion: 1, libraryId: SNAKE_LIBRARY, name: '뱀 시험' }))
  sendSnake(folder, BASIS, 1, { name: '덤불뱀' })
  const config: AppConfig = { games: [{ id: 'snake', path: game, name: '뱀 시험', godotPath: null, aixelLibrary: library }],
    godotPath: null, last: { gameId: 'snake', tab: 'assets', item: null } }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  const trail = () => JSON.parse(readFileSync(join(dir, 'asset.json'), 'utf8')).trail
  const app = await launchApp(userData, { args: [`--user-data-dir=${userData}`] })
  try {
    const page = await app.firstWindow()
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 960))
    const shot = (name: string) => page.screenshot({ path: join(SHOTS, `${name}.png`) })
    const install = page.getByRole('button', { name: '가져오기', exact: true })
    const done = page.getByText('가져옴', { exact: true })
    const reread = async (edition: number) => {
      await page.getByRole('button', { name: '다시 읽기', exact: true }).click()
      await expect(page.locator('.ai-lead')).toContainText(`aixel ${edition}번째 묶음`)
    }
    await page.getByRole('main', { name: '에셋 목록' }).getByRole('button', { name: /^aixel에서 가져오기/ }).click()
    await page.locator('.ai-list').getByRole('button', { name: /덤불뱀/ }).click()
    const preview = page.getByRole('region', { name: '뱀의 몸통', exact: true })
    await expect(preview).toContainText('기본 9마디')
    await expect(preview.locator('.ai-three')).toHaveText(['머리', '몸통', '꼬리'])
    await preview.scrollIntoViewIfNeeded()
    await shot('1-first-install')
    await install.click()
    await expect(done).toBeVisible()
    expect(trail()).toEqual(SNAKE)

    writeFileSync(join(dir, 'trail-head.png'), snakePicture(32, 32, 240))
    sendSnake(folder, BASIS, 2, { name: '덤불뱀', red: { head: 120, body: 200 }, trail: { ...SNAKE, head: { ...SNAKE.head, back: [4, 16] } } })
    await reread(2)
    const head = page.getByRole('region', { name: '뱀의 머리', exact: true })
    await expect(head).toContainText('양쪽 모두 변경')
    await expect(head).toContainText('연결점 바뀜')
    await expect(install).toBeDisabled()
    await head.scrollIntoViewIfNeeded()
    await shot('2-both-changed')
    await head.getByRole('button', { name: /^게임 쪽 선택/ }).click()
    await install.click()
    await expect(done).toBeVisible()
    await shot('3-updated')
    expect([snakeRed(join(dir, 'trail-head.png')), snakeRed(join(dir, 'trail-body.png')), trail()]).toEqual([240, 200, SNAKE])

    // A 모형 comes in without a word about the snake, and the head edited in the game stays.
    sendSnake(folder, BASIS, 3, { name: '덤불뱀', trail: null, version: 3, files: { 'walk.png': snakePicture(32, 32, 5) },
      motions: { walk: { frameWidth: 32, frameHeight: 32, frameCount: 1, pictureSource: 'model' } } })
    await reread(3)
    await expect(install).toBeEnabled()
    await expect(page.getByText('기본 동작만 있습니다')).toHaveCount(0)
    await install.click()
    await expect(done).toBeVisible()
    await shot('4-model')
    expect([snakeRed(join(dir, 'trail-head.png')), snakeRed(join(dir, 'trail-body.png')), trail()]).toEqual([240, 200, SNAKE])

    writeFileSync(join(game, 'workbench-characters.json'), JSON.stringify({ version: 1, characters: { [aixelAssetName(SNAKE_ID)]: { trail: { enabled: true } } } }))
    sendSnake(folder, BASIS, 4, { name: '덤불뱀', trail: null })
    await reread(4)
    const gone = page.getByRole('region', { name: /^빠진/ })
    await expect(gone).toContainText('기본 동작만 있습니다')
    await expect(gone).toContainText('「지나온 길 따라가기」를 켜 두었습니다')
    await expect(install).toBeDisabled()
    await gone.scrollIntoViewIfNeeded()
    await shot('5-removed')
    await gone.locator('.ai-ask').filter({ hasText: '뱀의 몸통' }).getByRole('button', { name: /^지우기/ }).click()
    await install.click()
    await expect(done).toBeVisible()
    expect(trail()).toBeUndefined()
    expect(existsSync(join(dir, 'trail-head.png'))).toBe(false)
  } finally {
    await app.close()
    rmSync(root, { recursive: true, force: true })
  }
})

test('a snake edited in the game meets a walker as one choice, and the walker is then compared part by part', async () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-aixel-walk-'))
  const game = join(root, 'game'), library = join(root, 'library'), userData = join(root, 'user-data')
  const folder = join(library, 'exports', SNAKE_ID), dir = join(game, 'assets/characters', aixelAssetName(SNAKE_ID))
  for (const path of [join(game, '.workbench'), join(game, 'art/make'), library, userData]) mkdirSync(path, { recursive: true })
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="보행 시험"\n')
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters' }))
  writeFileSync(join(game, 'art/make/_game.json'), JSON.stringify({ version: 1, tileSize: 32, view: 'top-down' }))
  writeFileSync(join(library, 'library.json'), JSON.stringify({ schemaVersion: 1, libraryId: SNAKE_LIBRARY, name: '보행 시험' }))
  const name = '풀숲 벌레'
  sendSnake(folder, BASIS, 1, { name })
  const config: AppConfig = { games: [{ id: 'walk', path: game, name: '보행 시험', godotPath: null, aixelLibrary: library }],
    godotPath: null, last: { gameId: 'walk', tab: 'assets', item: null } }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  const trail = () => JSON.parse(readFileSync(join(dir, 'asset.json'), 'utf8')).trail
  const reds = () => (['head', 'body', 'tail'] as const).map(part => snakeRed(join(dir, `trail-${part}.png`)))
  const app = await launchApp(userData, { args: [`--user-data-dir=${userData}`] })
  try {
    const page = await app.firstWindow()
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 960))
    const shot = (name: string) => page.screenshot({ path: join(SHOTS, `${name}.png`) })
    const install = page.getByRole('button', { name: '가져오기', exact: true })
    const done = page.getByText('가져옴', { exact: true })
    const reread = async (edition: number) => {
      await page.getByRole('button', { name: '다시 읽기', exact: true }).click()
      await expect(page.locator('.ai-lead')).toContainText(`aixel ${edition}번째 묶음`)
    }
    await page.getByRole('main', { name: '에셋 목록' }).getByRole('button', { name: /^aixel에서 가져오기/ }).click()
    await page.locator('.ai-list').getByRole('button', { name: /풀숲 벌레/ }).click()
    await install.click()
    await expect(done).toBeVisible()

    writeFileSync(join(dir, 'trail-head.png'), snakePicture(32, 32, 240))
    writeFileSync(join(game, 'workbench-characters.json'), JSON.stringify({ version: 1, characters: { [aixelAssetName(SNAKE_ID)]: { trail: { enabled: true } } } }))
    sendSnake(folder, BASIS, 2, { name, trail: WALK, red: { head: 90, body: 91, tail: 92 } })
    await reread(2)
    const preview = page.getByRole('region', { name: '보행 부위', exact: true })
    await expect(preview).toContainText('다리 4개 · 기본 보폭 24px')
    await expect(preview.locator('.ai-three')).toHaveText(['윗다리', '몸통', '아랫다리'])
    const kinds = page.getByRole('region', { name: '몸통과 움직임 부위', exact: true })
    await expect(kinds).toContainText('게임은 뱀 · aixel 묶음은 보행')
    await expect(kinds).toContainText('머리 → 윗다리')
    await expect(kinds).toContainText('꼬리 → 아랫다리')
    await expect(page.getByText('가져온 뒤 캐릭터 화면에서 맞는 범위를 확인하세요')).toBeVisible()
    await expect(install).toBeDisabled()
    await kinds.scrollIntoViewIfNeeded()
    await shot('6-snake-to-walk')
    await kinds.getByRole('button', { name: /^게임 쪽 선택/ }).click()
    await install.click()
    await expect(done).toBeVisible()
    expect([trail(), reds()]).toEqual([SNAKE, [240, 10, 10]])

    sendSnake(folder, BASIS, 3, { name, trail: WALK, red: { head: 95, body: 91, tail: 92 } })
    await reread(3)
    await kinds.getByRole('button', { name: /^aixel 묶음으로 바꾸기/ }).click()
    await install.click()
    await expect(done).toBeVisible()
    expect([trail(), reds()]).toEqual([WALK, [95, 91, 92]])

    // A walker's part is one choice of its own, and says that the legs moved.
    writeFileSync(join(dir, 'trail-body.png'), snakePicture(32, 24, 240))
    sendSnake(folder, BASIS, 4, { name, trail: { ...WALK, legs: WALK.legs.map(leg => ({ ...leg, foot: [leg.foot[0] + 2, leg.foot[1]] })) }, red: { head: 95, body: 99, tail: 92 } })
    await reread(4)
    const body = page.getByRole('region', { name: '보행 몸통', exact: true })
    await expect(body).toContainText('다리 위치 바뀜')
    await body.scrollIntoViewIfNeeded()
    await shot('7-walk-body')
    await body.getByRole('button', { name: /^게임 쪽 선택/ }).click()
    await install.click()
    await expect(done).toBeVisible()
    expect([trail(), reds()]).toEqual([WALK, [95, 240, 92]])

    sendSnake(folder, BASIS, 5, { name, trail: null })
    await reread(5)
    const gone = page.getByRole('region', { name: '빠진 보행 부위', exact: true })
    await expect(gone).toContainText(`「${trailWay(WALK)}」를 켜 두었습니다`)
    await expect(gone).toContainText('몸통·윗다리·아랫다리')
    await gone.scrollIntoViewIfNeeded()
    await shot('8-walk-removed')
    await gone.getByRole('button', { name: /^게임에 남기기/ }).click()
    await install.click()
    await expect(done).toBeVisible()
    expect([trail(), reds()]).toEqual([WALK, [95, 240, 92]])
  } finally {
    await app.close()
    rmSync(root, { recursive: true, force: true })
  }
})
