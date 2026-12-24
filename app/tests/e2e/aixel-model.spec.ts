import { expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { aixelAssetName } from '../../src/main/assets/aixelIdentity'
import { newSkill, skillDefinition, type SkillFile } from '../../src/shared/playAssets'
import { publishAixelBundle } from '../fixtures/aixel-publish'
import { launchApp } from '../fixtures/launch'

// W201: a 모형 attack is marked where it plays, and gives way to its picture with the skill's values kept.

const ASSET_ID = '5f782fa9-b900-4934-af3c-01e3977223a6'
const NAME = aixelAssetName(ASSET_ID)
let root = '', game = '', library = ''
let app: ElectronApplication, page: Page

function sheet(frames: number, color: [number, number, number]): Buffer {
  const png = new PNG({ width: 32 * frames, height: 32 })
  for (let y = 4; y < 32; y++) for (let x = 0; x < png.width; x++) if (x % 32 >= 8 && x % 32 < 24) png.data.set([...color, 255], (y * png.width + x) * 4)
  return PNG.sync.write(png)
}
function publish(edition: number, cuts: [id: string, ms: number][], model: boolean): void {
  publishAixelBundle(join(library, 'exports', ASSET_ID), 'library-model', {
    version: model ? 3 : 2, assetId: ASSET_ID, exportVersion: edition, kind: 'character', name: '등불지기', goal: 'move',
    motions: { 기준그림: { motionId: '45fdf3de-7797-4fc1-8f61-2b204cefb5ed', cutIds: ['base'] },
      공격: { motionId: '3c1f9d52-6a0e-4b7c-9d15-0e8a7b6c5d41', cutIds: cuts.map(([id]) => id) } }
  }, {
    'asset.json': Buffer.from(JSON.stringify({ version: 1, kind: 'character', motions: {
      기준그림: { frameWidth: 32, frameHeight: 32, frameCount: 1 },
      공격: { frameWidth: 32, frameHeight: 32, frameCount: cuts.length, durations: cuts.map(([, ms]) => ms), loop: false,
        ...(model && { pictureSource: 'model' }) } } })),
    '기준그림.png': sheet(1, [200, 90, 60]), '공격.png': sheet(cuts.length, model ? [150, 140, 130] : [200, 90, 60])
  })
}
const stage = (): Locator => page.getByRole('region', { name: '캐릭터', exact: true })
async function openAssets(): Promise<void> {
  await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '에셋', exact: true }).click()
}
async function openCharacter(): Promise<void> {
  await openAssets()
  await page.getByText('등불지기', { exact: true }).first().click()
  await expect(stage().getByRole('heading', { name: '등불지기' })).toBeVisible()
}
const take = async (): Promise<void> => {
  await page.getByRole('button', { name: '가져오기', exact: true }).click()
  await expect(page.getByText('가져옴', { exact: true })).toBeVisible()
}

test.beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-aixel-model-'))
  game = join(root, 'game')
  library = join(root, 'library')
  mkdirSync(join(game, '.workbench'), { recursive: true })
  mkdirSync(join(game, 'art/make'), { recursive: true })
  mkdirSync(join(game, 'assets/skills/slash'), { recursive: true })
  mkdirSync(library)
  writeFileSync(join(library, 'library.json'), JSON.stringify({ schemaVersion: 1, libraryId: 'library-model', name: '작업실' }))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', defaultFps: 10 }))
  writeFileSync(join(game, 'art/make/_game.json'), JSON.stringify({ version: 1, view: 'side', tileSize: 32 }))
  writeFileSync(join(game, 'project.godot'), 'config_version=5\n')
  writeFileSync(join(game, 'assets/skills/slash/skill.json'), JSON.stringify(skillDefinition({ ...newSkill('slash', '베기', NAME, '공격', 3, 1, 'melee'), damage: 7 })))
  publish(1, [['a', 100], ['b', 100], ['c', 200]], true)
  mkdirSync(join(root, 'user'))
  writeFileSync(join(root, 'user/config.json'), JSON.stringify({ games: [{ id: 'fixture', path: game, name: '시험', godotPath: '/usr/bin/true', aixelLibrary: library }],
    godotPath: null, last: { gameId: 'fixture', tab: 'assets', item: null } }))
  app = await launchApp(join(root, 'user'))
  page = await app.firstWindow()
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 900))
})
test.afterEach(async () => {
  await app?.close()
  rmSync(root, { recursive: true, force: true })
})

test('모형 공격을 가져와 표시하고, 그림이 오면 스킬 값을 지키며 바꾼다', async () => {
  const before = JSON.parse(readFileSync(join(game, 'assets/skills/slash/skill.json'), 'utf8')) as SkillFile
  await page.getByRole('main', { name: '에셋 목록' }).getByRole('button', { name: /^aixel에서 가져오기/ }).click()
  await expect(page.getByRole('button', { name: /^공격 3컷 · 모형/ })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: '주인공', exact: true }).click()
  await take()

  await openCharacter()
  await expect(stage().getByRole('button', { name: 'Z 키, 베기, 모형' })).toBeVisible()
  await expect(stage().locator('.cs-model-tag')).toBeHidden()
  await page.keyboard.press('z')
  await expect(stage().locator('.cs-model-tag')).toBeVisible()

  // Told before the export, and in no one's way.
  await page.getByRole('button', { name: '게임 설정' }).click()
  await page.getByRole('dialog').getByText('내보내기', { exact: true }).click()
  await expect(page.getByText('모형이 남은 동작 1개 · 등불지기 공격')).toBeVisible()
  await expect(page.getByRole('button', { name: '모형인 채로 내보내기' })).toBeEnabled()
  await page.getByRole('button', { name: '보러 가기' }).click()
  await expect(stage().getByRole('heading', { name: '등불지기' })).toBeVisible()
  await page.getByRole('button', { name: '내보내기로 돌아가기' }).click()
  await page.getByRole('dialog').getByRole('button', { name: '닫기', exact: true }).last().click()

  // The picture has a new cut in front of the hit, and holds the hit longer.
  publish(2, [['a', 100], ['new', 60], ['b', 100], ['c', 240]], false)
  await openCharacter()
  const go = stage().getByRole('button', { name: /^aixel에서 가져오기/ })
  await expect(go.getByRole('img', { name: '새로 온 그림 1개' })).toBeVisible()
  await go.click()
  const card = page.getByRole('region', { name: '공격 모형' })
  await expect(card).toContainText('모형 자리에 그림이 들어갑니다')
  await expect(card).toContainText('새 2번 60ms')
  await expect(card).toContainText('3번 → 4번 200 → 240ms')
  await take()
  await openCharacter()
  await expect(stage().getByRole('button', { name: 'Z 키, 베기', exact: true })).toBeVisible()
  await expect(go.getByRole('img')).toHaveCount(0)

  const after = JSON.parse(readFileSync(join(game, 'assets/skills/slash/skill.json'), 'utf8')) as SkillFile
  expect(after).toEqual({ ...before, activeStart: before.activeStart + 1, activeEnd: before.activeEnd + 1, hitFrame: before.hitFrame + 1,
    hitboxes: before.hitboxes?.map((box) => ({ ...box, from: box.from + 1, to: box.to + 1 })) })
})
