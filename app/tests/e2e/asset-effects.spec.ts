import { expect, test, type ElectronApplication, type Page, type Locator } from '@playwright/test'
import { MANUAL_AGENTS } from './agents-off'
import { createHash } from 'node:crypto'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import type { AppConfig } from '../../src/shared/types'
import { launchApp } from '../fixtures/launch'
import { closeAssetPictures, openAssetPictures } from '../fixtures/asset-pictures'

// 에셋 효과 F1 (docs/design/asset-effects/impl-plan.md): the 효과 tab on temp copies of sprite-lab's registered assets.

const APP_DIR = join(__dirname, '../..')
let root = ''
let chars = ''
let game = ''
let app: ElectronApplication
let page: Page

const hash = (file: string): string => createHash('sha256').update(readFileSync(file)).digest('hex')
const effectsFile = (asset: string): { targets: Record<string, { kind: string; on: boolean; values: Record<string, unknown> }[]> } =>
  existsSync(join(chars, asset, 'asset-effects.json')) ? JSON.parse(readFileSync(join(chars, asset, 'asset-effects.json'), 'utf8')) : { targets: {} }

test.beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'wb-asset-fx-'))
  game = join(root, 'game')
  chars = join(game, 'assets/characters')
  mkdirSync(chars, { recursive: true })
  for (const name of ['bat_cave', 'draft_cave_arena', 'draft_cave_rock', 'draft_cave_stone']) {
    cpSync(join(APP_DIR, '../examples/sprite-lab/assets/characters', name), join(chars, name), { recursive: true })
  }
  // A motion that is gone but still has effects (lead decision 1).
  writeFileSync(join(chars, 'bat_cave/asset-effects.json'), JSON.stringify({ version: 1, targets: {
    run: [{ id: 'fx-old', kind: 'glow', on: true, values: { threshold: 70, strength: 40, radius: 3 } }],
    // A hand-edited file with two 빛 번짐 turned on: only the first is drawn (lead decision 5).
    attack: [{ id: 'fx-g1', kind: 'glow', on: true, values: { threshold: 70, strength: 40, radius: 3 } }, { id: 'fx-g2', kind: 'glow', on: true, values: { threshold: 50, strength: 40, radius: 2 } }]
  } }))
  // The save retry test needs two saved walk effects even when run on its own.
  cpSync(join(chars, 'bat_cave'), join(chars, 'bat_save'), { recursive: true })
  writeFileSync(join(chars, 'bat_save/asset-effects.json'), JSON.stringify({ version: 1, targets: {
    ...effectsFile('bat_cave').targets,
    walk: [
      { id: 'fx-walk-glow', kind: 'glow', on: false, values: { threshold: 70, strength: 40, radius: 3 } },
      { id: 'fx-walk-shake', kind: 'shake', on: true, values: { axis: 'x', amount: 2, rate: 4 } }
    ]
  } }))
  // F1 review: motion names that are Object's own (constructor), and file keys like __proto__ and toString.
  cpSync(join(chars, 'bat_cave'), join(chars, 'bat_keys'), { recursive: true })
  cpSync(join(chars, 'bat_keys/idle.png'), join(chars, 'bat_keys/constructor.png'))
  const glow = '{ "id": "fx-k", "kind": "glow", "on": true, "values": { "threshold": 70, "strength": 40, "radius": 3 } }'
  writeFileSync(join(chars, 'bat_keys/asset-effects.json'), `{ "version": 1, "targets": { "__proto__": [${glow}], "toString": [${glow}] } }`)
  // A prop whose only picture is gone, with effects left in its file.
  cpSync(join(chars, 'draft_cave_rock'), join(chars, 'rock_gone'), { recursive: true })
  rmSync(join(chars, 'rock_gone/draft_cave_rock.png'))
  writeFileSync(join(chars, 'rock_gone/asset-effects.json'), `{ "version": 1, "targets": { "draft_cave_rock.png": [${glow}] } }`)
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="Effects"\n')
  mkdirSync(join(game, '.workbench'))
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', palette: null, defaultFps: 12 }))
  const userData = join(root, 'userData')
  mkdirSync(userData)
  const config: AppConfig = { games: [{ id: 'fx', path: game, name: 'Effects', godotPath: null }], godotPath: null, agents: MANUAL_AGENTS, last: { gameId: 'fx', tab: 'assets', item: null } }
  writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
  app = await launchApp(userData)
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setBounds({ width: 1440, height: 960 }))
})

test.afterAll(async () => {
  await app?.close()
  if (root) rmSync(root, { recursive: true, force: true })
})

const open = async (name: string): Promise<void> => {
  await openAssetPictures(page, name)
}
const back = (): Promise<void> => closeAssetPictures(page)

const amountOf = (screen: Locator): Locator => screen.getByRole('button', { name: /^떨기 폭 px/ })
async function setAmount(screen: Locator, amount: number): Promise<void> {
  await amountOf(screen).focus()
  await page.keyboard.press('Enter')
  await screen.getByRole('textbox', { name: '떨기 폭 px' }).fill(String(amount))
  await page.keyboard.press('Enter')
}
async function pull(handle: Locator, dx: number, dy: number): Promise<void> {
  const box = await handle.boundingBox()
  if (!box) throw new Error('no handle')
  const x = box.x + box.width / 2, y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 3 })
  await page.mouse.move(x + dx, y + dy, { steps: 3 })
  await page.mouse.up()
}

test('a character motion keeps its own effects, saved as they change, and the pictures stay as they were', async ({}, testInfo) => {
  const before = { png: hash(join(chars, 'bat_cave/walk.png')), aseprite: hash(join(chars, 'bat_cave/walk.aseprite')) }
  await open('bat_cave')
  const screen = page.getByRole('region', { name: '게임에 넣은 에셋' })
  const list = screen.getByRole('navigation', { name: '동작' })
  // The picture tab does not list the effects whose motion is gone.
  await expect(list.getByText('원본 없음')).toHaveCount(0)
  await screen.getByRole('tab', { name: '효과' }).click()
  await list.getByRole('button', { name: /^walk/ }).click()
  const status = screen.locator('.screen-head-status')
  await expect(status).toContainText('효과 없음')
  const side = screen.getByRole('complementary', { name: '옆 패널' })
  await side.getByRole('button', { name: '떨기', exact: true }).click()
  await expect(side.getByRole('list', { name: 'walk의 효과' }).getByRole('listitem')).toHaveCount(1)
  await expect(side.getByRole('status')).toHaveText('저장됨')
  await expect(status).toContainText('이펙트 재질 없음 · 효과 1개 켬')
  await setAmount(screen, 2)
  await expect.poll(() => effectsFile('bat_cave').targets.walk?.[0]?.values.amount).toBe(2)
  await expect(list.getByRole('button', { name: /^walk/ })).toContainText('8컷 · 효과 1')
  // A pressed frame shows the effects at its start: frame 3 starts at 110 + 70 = 180ms, where a 2px shake at 4회/초 is at
  // floor(2 · sin(2π · 4 · 0.18) + 0.5) = -2px.
  await screen.getByRole('group', { name: '컷' }).getByRole('button', { name: /^컷 3,/ }).click()
  await expect(screen.getByText('지금 x -2px')).toBeVisible()
  // A frame picked on the picture tab sets the clock too: frame 5 starts at 320ms, where the shake is at +2px.
  await screen.getByRole('tab', { name: '그림' }).click()
  await screen.getByRole('group', { name: '컷' }).getByRole('button', { name: /^컷 5,/ }).click()
  await screen.getByRole('tab', { name: '효과' }).click()
  await expect(screen.getByText('지금 x +2px')).toBeVisible()

  // Another motion opens without asking; walk keeps its last value; idle has nothing.
  await list.getByRole('button', { name: /^idle/ }).click()
  await expect(status).toContainText('효과 없음')
  await list.getByRole('button', { name: /^walk/ }).click()
  await expect(amountOf(screen)).toHaveText('2px')
  expect(Object.keys(effectsFile('bat_cave').targets).sort()).toEqual(['attack', 'run', 'walk'])

  // 빛 번짐 goes to the end and is picked; the arrow key moves it first; off says 끔.
  await side.getByRole('button', { name: '빛 번짐', exact: true }).click()
  await expect(screen.getByRole('button', { name: '번짐 3px', exact: true })).toBeVisible()
  // One 빛 번짐 per target; 떨기 can be added again.
  await expect(side.getByRole('button', { name: '빛 번짐', exact: true })).toBeDisabled()
  await expect(side.getByRole('button', { name: '떨기', exact: true })).toBeEnabled()
  // The preview counts the pixels brighter than the threshold for the 읽는 줄 (WebGL2 EffectCanvas).
  await expect(screen.getByText(/기준보다 밝은 픽셀 \d+개/)).toBeVisible()
  await expect(screen.locator('canvas[aria-label="효과 미리보기"]')).toHaveCount(2)
  await page.screenshot({ path: testInfo.outputPath('bat-walk-glow-1440.png') })
  await side.getByRole('listitem').filter({ hasText: '빛 번짐' }).getByRole('button', { name: /^빛 번짐 기준/ }).press('ArrowUp')
  await side.getByRole('checkbox', { name: '빛 번짐 켬' }).uncheck()
  await expect(side.getByRole('list', { name: 'walk의 효과' }).getByRole('listitem').first()).toContainText('끔 · 기준 70% · 3px')
  await expect.poll(() => effectsFile('bat_cave').targets.walk?.map((e) => `${e.kind}:${e.on}`)).toEqual(['glow:false', 'shake:true'])

  // 열었을 때로 되돌리기 empties walk (it had nothing when the screen opened); 되돌리기 전으로 brings it back.
  await side.getByRole('button', { name: '열었을 때로 되돌리기' }).click()
  await expect(side.getByRole('list', { name: 'walk의 효과' })).toHaveCount(0)
  await expect.poll(() => Object.keys(effectsFile('bat_cave').targets).sort()).toEqual(['attack', 'run'])
  await side.getByRole('button', { name: '되돌리기 전으로' }).click()
  await expect(side.getByRole('list', { name: 'walk의 효과' }).getByRole('listitem')).toHaveCount(2)
  await expect.poll(() => effectsFile('bat_cave').targets.walk?.length).toBe(2)
  await page.screenshot({ path: testInfo.outputPath('bat-walk-1440.png') })

  // The motion that is gone is listed apart; nothing can be added to it and its effects stay in the file.
  await list.getByRole('button', { name: /^run/ }).click()
  await expect(status).toContainText('원본을 찾을 수 없음 · assets/characters/bat_cave/run.png')
  await expect(side.getByRole('button', { name: '떨기', exact: true })).toBeDisabled()
  await expect(side.getByRole('checkbox', { name: '빛 번짐 켬' })).toBeDisabled()
  // Only × works there; taking the last effect off removes the target from the file and the list.
  await side.getByRole('button', { name: '빛 번짐 빼기' }).click()
  await expect.poll(() => Object.keys(effectsFile('bat_cave').targets).sort()).toEqual(['attack', 'walk'])
  await expect(list.getByText('원본 없음')).toHaveCount(0)

  // The second 빛 번짐 of a hand-edited file says it is not applied.
  await list.getByRole('button', { name: /^attack/ }).click()
  const attackRows = side.getByRole('list', { name: 'attack의 효과' }).getByRole('listitem')
  await expect(attackRows.nth(0)).not.toContainText('적용 안 됨')
  await expect(attackRows.nth(1)).toContainText('적용 안 됨 · 기준 50% · 2px')
  await attackRows.nth(1).getByRole('button', { name: /빛 번짐/ }).first().click()
  await expect(screen.getByText('적용 안 됨 · 빛 번짐은 하나만')).toBeVisible()

  // The base picture is not a motion the game plays.
  await list.getByRole('button', { name: /^기준 그림/ }).click()
  await expect(status).toContainText('기준 그림 · 다음: 동작 고르기')
  await expect(side.getByRole('button', { name: '떨기', exact: true })).toBeDisabled()

  expect(hash(join(chars, 'bat_cave/walk.png'))).toBe(before.png)
  expect(hash(join(chars, 'bat_cave/walk.aseprite'))).toBe(before.aseprite)
  expect(readdirSync(join(chars, 'bat_cave')).filter((f) => f.includes('asset-effects'))).toEqual(['asset-effects.json'])
  await back()
})

test('a map adds fog and glow on its whole picture with its own clock; a prop compares with the original; a material has no effects tab', async ({}, testInfo) => {
  await open('draft_cave_arena')
  const screen = page.getByRole('region', { name: '게임에 넣은 에셋' })
  await screen.getByRole('tab', { name: '효과' }).click()
  const side = screen.getByRole('complementary', { name: '옆 패널' })
  await expect(side.getByRole('button', { name: '떨기', exact: true })).toHaveCount(0)
  await side.getByRole('button', { name: '안개', exact: true }).click()
  await expect.poll(() => effectsFile('draft_cave_arena').targets['map-preview.png']?.[0]?.kind).toBe('fog')
  await expect(screen.getByText(/오른쪽으로 \d+px 흘러감/)).toBeVisible()
  // Pulled past the middle it blows the other way; the bar beside the picture sets how thick it is.
  const fog = () => effectsFile('draft_cave_arena').targets['map-preview.png']?.[0]?.values
  await page.screenshot({ path: testInfo.outputPath('arena-fog-1440.png') })
  await pull(screen.getByRole('button', { name: '오른쪽으로 2px/초 흐르기', exact: true }), -48, 0)
  await expect.poll(fog).toMatchObject({ direction: 'left', speed: 10 })
  await screen.getByRole('button', { name: '농도 35%', exact: true }).press('ArrowUp')
  await expect.poll(fog).toMatchObject({ density: 36 })
  // The map starts without 원본 beside it; 비교 원본 adds it.
  const preview = screen.getByRole('region', { name: '방 미리보기' })
  await expect(preview.locator('figure')).toHaveCount(1)
  await screen.getByRole('group', { name: '비교' }).getByRole('button', { name: '원본' }).click()
  await expect(preview.locator('figure')).toHaveCount(2)
  await page.screenshot({ path: testInfo.outputPath('arena-compare-1440.png') })
  await preview.click()
  await page.keyboard.press('Space')
  await expect(screen.getByRole('button', { name: '재생' })).toContainText('재생')
  await back()

  await open('draft_cave_rock')
  await screen.getByRole('tab', { name: '효과' }).click()
  await side.getByRole('button', { name: '떨기', exact: true }).click()
  await expect(screen.getByRole('region', { name: '소품 미리보기' }).locator('figure')).toHaveCount(2)
  await expect.poll(() => effectsFile('draft_cave_rock').targets['draft_cave_rock.png']?.[0]?.kind).toBe('shake')
  await back()

  await open('draft_cave_stone')
  await expect(screen.getByRole('tab', { name: '효과' })).toHaveCount(0)
  expect(existsSync(join(chars, 'draft_cave_stone/asset-effects.json'))).toBe(false)
  await back()
})

test('F1 review: own-name targets and an asset with no picture left', async () => {
  const screen = page.getByRole('region', { name: '게임에 넣은 에셋' })
  const status = screen.locator('.screen-head-status')
  const side = screen.getByRole('complementary', { name: '옆 패널' })
  const keysFile = (): Record<string, unknown> => JSON.parse(readFileSync(join(chars, 'bat_keys/asset-effects.json'), 'utf8')).targets

  await open('bat_keys')
  const list = screen.getByRole('navigation', { name: '동작' })
  await screen.getByRole('tab', { name: '효과' }).click()
  await expect(list.getByRole('button', { name: /^__proto__/ })).toBeVisible()
  await expect(list.getByRole('button', { name: /^toString/ })).toBeVisible()
  await list.getByRole('button', { name: /^constructor/ }).click()
  await expect(status).toContainText('효과 없음')
  await side.getByRole('button', { name: '떨기', exact: true }).click()
  await expect.poll(() => Object.keys(keysFile())).toEqual(['__proto__', 'toString', 'constructor'])

  await back()

  // No picture left: the effects tab still opens on what the file keeps, and × clears it.
  await open('rock_gone')
  await expect(screen.getByText('보여 줄 그림 파일이 없습니다.')).toBeVisible()
  await screen.getByRole('tab', { name: '효과' }).click()
  await expect(status).toContainText('원본을 찾을 수 없음 · assets/characters/rock_gone/draft_cave_rock.png')
  await side.getByRole('button', { name: '빛 번짐 빼기' }).click()
  await expect.poll(() => JSON.parse(readFileSync(join(chars, 'rock_gone/asset-effects.json'), 'utf8')).targets).toEqual({})
  await back()
})

test('F2: 이펙트 재질 만들기 follows the effects: none, made and the same, different after a change, a failure keeps the files', async ({}, testInfo) => {
  await open('bat_cave')
  const screen = page.getByRole('region', { name: '게임에 넣은 에셋' })
  const status = screen.locator('.screen-head-status')
  const side = screen.getByRole('complementary', { name: '옆 패널' })
  const box = side.getByRole('region', { name: '이펙트 재질' })
  const make = screen.getByRole('button', { name: '이펙트 재질 만들기' })
  const out = join(game, 'generated/asset-effects/character/bat_cave/idle')
  await screen.getByRole('tab', { name: '효과' }).click()
  await screen.getByRole('navigation', { name: '동작' }).getByRole('button', { name: /^idle/ }).click()
  await expect(status).toContainText('효과 없음')
  await expect(make).toBeDisabled()
  await side.getByRole('button', { name: '떨기', exact: true }).click()
  await expect(status).toContainText('이펙트 재질 없음 · 효과 1개 켬')
  await expect(box).toContainText('이펙트 재질 · idle')
  await expect(box).toContainText('res://generated/asset-effects/character/bat_cave/idle/')
  await expect(box).toContainText('없음')
  await expect(box.getByRole('button', { name: '폴더 열기' })).toBeDisabled()
  // A new file, so no Enter on it (2차 rule).
  await expect(make).not.toHaveAttribute('aria-keyshortcuts')

  await make.click()
  await expect(status).toContainText('이펙트 재질 저장됨 · 현재 효과와 같음')
  await expect(make).toBeDisabled()
  await expect(box).toContainText('현재 효과와 같음')
  await expect(box).toContainText('effect.tres · effect.gdshader')
  await expect(box.getByRole('button', { name: '폴더 열기' })).toBeEnabled()
  const made = readFileSync(join(out, 'effect.gdshader'), 'utf8')
  await page.screenshot({ path: testInfo.outputPath('idle-material-same-1440.png') })

  await setAmount(screen, 3)
  await expect(status).toContainText('이펙트 재질 갱신 필요')
  await expect(box).toContainText('갱신 필요')

  // The folder cannot be written: the reason goes to the 알림 칸, the files made before stay, the same button tries again.
  chmodSync(out, 0o555)
  try {
    await make.click()
    // The notice shows a short reason and opens the full error.
    await expect(status).toContainText('이펙트 재질 만들기 실패')
    await expect(side.getByRole('alert')).toContainText('폴더에 쓸 수 없습니다 · 기존 파일 보존')
    await side.getByText('오류 자세히', { exact: true }).click()
    const details = side.locator('details[open]').filter({ hasText: '오류 자세히' })
    await expect(details).toContainText('EACCES: permission denied')
    await expect(make).toBeEnabled()
    expect(readFileSync(join(out, 'effect.gdshader'), 'utf8')).toBe(made)
  } finally {
    chmodSync(out, 0o755)
  }
  await make.click()
  await expect(status).toContainText('이펙트 재질 저장됨 · 현재 효과와 같음')

  // F2b P2-4: a picture redrawn outside makes the material different, with the button on.
  const png = PNG.sync.read(readFileSync(join(chars, 'bat_cave/idle.png')))
  png.data[3] = png.data[3] === 255 ? 254 : 255
  writeFileSync(join(chars, 'bat_cave/idle.png'), PNG.sync.write(png))
  await expect(status).toContainText('이펙트 재질 갱신 필요')
  await expect(make).toBeEnabled()
  await make.click()
  await expect(status).toContainText('이펙트 재질 저장됨 · 현재 효과와 같음')
  // The same for asset-effects.json changed outside.
  const fx = JSON.parse(readFileSync(join(chars, 'bat_cave/asset-effects.json'), 'utf8')) as { targets: Record<string, { values: Record<string, unknown> }[]> }
  fx.targets.idle[0].values.amount = 4
  writeFileSync(join(chars, 'bat_cave/asset-effects.json'), JSON.stringify(fx))
  await expect(amountOf(screen)).toHaveText('4px')
  await expect(status).toContainText('이펙트 재질 갱신 필요')
  await make.click()
  await expect(status).toContainText('이펙트 재질 저장됨 · 현재 효과와 같음')

  // F2b P3-8: with one file left, only that file is named and the material is different.
  rmSync(join(out, 'effect.tres'))
  await screen.getByRole('navigation', { name: '동작' }).getByRole('button', { name: /^walk/ }).click()
  await screen.getByRole('navigation', { name: '동작' }).getByRole('button', { name: /^idle/ }).click()
  await expect(box).toContainText('갱신 필요')
  await expect(box).toContainText('effect.gdshader')
  await expect(box).not.toContainText('effect.tres')
  await expect(make).toBeEnabled()
  await make.click()
  await expect(box).toContainText('effect.tres · effect.gdshader')

  // Nothing on with a material made before (lead decision 2): nothing to make, and the files stay.
  await side.getByRole('checkbox', { name: '떨기 켬' }).uncheck()
  await expect(status).toContainText('이펙트 재질 갱신 필요 · 켠 효과 없음')
  await expect(make).toBeDisabled()
  expect(existsSync(join(out, 'effect.tres'))).toBe(true)

  // "?" says how to connect the material in Godot, as the note at the top of effect.gdshader does.
  await page.getByRole('button', { name: '이 화면 도움말' }).click()
  const help = page.getByRole('region', { name: '이 화면 도움말' })
  await expect(help).toContainText('지원하는 연결: Sprite2D')
  await expect(help).toContainText('지원하지 않음: 한 사각형에 여러 프레임을 한꺼번에 그리기')
  expect(readFileSync(join(out, 'effect.gdshader'), 'utf8')).toContain('// 지원하지 않음')
  await help.getByRole('button', { name: '도움말 닫기' }).click()
  await back()
})

test('F1 re-review 2: a file change heard while a save failed is read, and a later save does not write over it', async () => {
  const asset = 'bat_save'
  await open(asset)
  const screen = page.getByRole('region', { name: '게임에 넣은 에셋' })
  const list = screen.getByRole('navigation', { name: '동작' })
  const side = screen.getByRole('complementary', { name: '옆 패널' })
  const fileOf = join(chars, asset, 'asset-effects.json')
  type Saved = { version: number; targets: Record<string, { id: string; values: Record<string, unknown> }[]> }
  const saved = (): Saved => JSON.parse(readFileSync(fileOf, 'utf8')) as Saved
  await screen.getByRole('tab', { name: '효과' }).click()
  await list.getByRole('button', { name: /^walk/ }).click()
  // walk's save fails: the asset folder cannot take a new file.
  chmodSync(join(chars, asset), 0o555)
  try {
    await side.getByRole('button', { name: '떨기', exact: true }).click()
    await expect(screen.locator('.screen-head-status')).toContainText('효과 저장 실패 · walk')
    // Someone changes attack's first glow outside the app; the screen reads it although walk did not save.
    const outside = saved()
    outside.targets.attack[0].values.threshold = 25
    writeFileSync(fileOf, JSON.stringify(outside))
    await list.getByRole('button', { name: /^attack/ }).click()
    await expect(side.getByRole('list', { name: 'attack의 효과' }).getByRole('listitem').first()).toContainText('기준 25%')
    await expect(list.getByRole('button', { name: /^walk/ })).toContainText('저장 실패')
  } finally {
    chmodSync(join(chars, asset), 0o755)
  }
  // The next save sends walk again; attack keeps what was written outside.
  await list.getByRole('button', { name: /^idle/ }).click()
  await side.getByRole('button', { name: '빛 번짐', exact: true }).click()
  await expect.poll(() => saved().targets.walk?.length).toBe(3)
  expect(saved().targets.walk.slice(0, 2).map(effect => effect.id)).toEqual(['fx-walk-glow', 'fx-walk-shake'])
  expect(saved().targets.attack[0].values.threshold).toBe(25)
  await back()
})

test('W232: an effect is pulled on its picture: the shake turns, the glow widens, a pixel sets its light, and rows are pulled into order', async () => {
  // The tests before this one leave effects on idle.
  const fx = effectsFile('bat_cave')
  writeFileSync(join(chars, 'bat_cave/asset-effects.json'), JSON.stringify({ ...fx, targets: { ...fx.targets, idle: [] } }))
  await open('bat_cave')
  const screen = page.getByRole('region', { name: '게임에 넣은 에셋' }), side = screen.getByRole('complementary', { name: '옆 패널' })
  await screen.getByRole('tab', { name: '효과' }).click()
  await screen.getByRole('navigation', { name: '동작' }).getByRole('button', { name: /^idle/ }).click()
  await side.getByRole('button', { name: '떨기', exact: true }).click()
  const idle = () => effectsFile('bat_cave').targets.idle ?? []
  await expect.poll(() => idle()[0]?.values).toMatchObject({ axis: 'x', amount: 1, rate: 4 })
  await pull(screen.getByRole('button', { name: /^좌우 \dpx 떨기$/ }), 0, 45)
  await expect.poll(() => idle()[0]?.values).toMatchObject({ axis: 'y' })
  await expect(screen.getByRole('button', { name: /^상하 [2-8]px 떨기$/ })).toBeVisible()
  await pull(screen.getByRole('button', { name: '속도 4회/초', exact: true }), 0, -40)
  await expect.poll(() => idle()[0]?.values).toMatchObject({ rate: 8 })

  await side.getByRole('button', { name: '빛 번짐', exact: true }).click()
  await pull(screen.getByRole('button', { name: '번짐 3px', exact: true }), 30, 0)
  await expect.poll(() => Number((idle()[1]?.values as { radius: number } | undefined)?.radius)).toBeGreaterThan(3)
  // Pressed on the picture, everything from that pixel's light glows.
  const light = screen.locator('.ae-light'), box = (await light.boundingBox())!
  await expect.poll(async () => { await page.mouse.move(box.x + box.width * (0.3 + Math.random() * 0.4), box.y + box.height * (0.4 + Math.random() * 0.4)); return light.locator('b').count() }).toBe(1)
  const said = Number((await light.locator('b').innerText()).match(/(\d+)%/)![1])
  await page.mouse.down()
  await page.mouse.up()
  await expect.poll(() => idle()[1]?.values).toMatchObject({ threshold: said })

  await pull(side.getByRole('button', { name: /^빛 번짐 기준/ }), 0, -40)
  await expect.poll(() => idle().map(({ kind }) => kind)).toEqual(['glow', 'shake'])
})
