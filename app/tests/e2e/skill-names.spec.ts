import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { newSkill } from '../../src/shared/playAssets'
import type { AppConfig } from '../../src/shared/types'

const appDir = join(__dirname, '../..')
const example = join(appDir, '../examples/sprite-lab')
const pathFor = (id: string) => `res://assets/skills/${id}/skill.json`

test('keeps import wiring available in a connected game and requires a current addon', async () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-skill-names-e2e-'))
  const game = join(root, 'game')
  const data = join(game, 'data/assets.json')
  const script = join(game, 'scripts/attacks.gd')
  const soundScript = join(game, 'scripts/mine_hud.gd')
  const table = join(game, 'workbench-skills.json')
  const scene = 'main.tscn'
  const addon = join(game, 'addons/workbench_play')
  const assetsScript = join(addon, 'assets.gd')
  const experiments = join(game, 'gym/experiments')
  const oldAddon = '실행 애드온이 옛 판이라 `Assets.skill_path`가 없습니다. 앱 것으로 바꾼 뒤 맡기세요.'
  const sourceNotice = '스킬 경로를 data/assets.json에서 읽는 게임 코드 (scripts/attacks.gd)'
  const originals = { data: JSON.stringify({ skills: { hero_attack_red: pathFor('skill-1'), enemy_attack: pathFor('missing') },
    sounds: { dig: 'res://sounds/dig.ogg' } }), script: 'var skills = JSON.parse_string(FileAccess.get_file_as_string("res://data/assets.json")).skills\n',
    soundScript: 'var sounds = JSON.parse_string(FileAccess.get_file_as_string("res://data/assets.json")).sounds\n' }
  let app: ElectronApplication | undefined
  try {
    cpSync(join(example, 'assets/characters/lava_shaman'), join(game, 'assets/characters/lava_shaman'), { recursive: true })
    const unnamed = join(game, 'assets/characters/unnamed_actor')
    const namedMotion = '불꽃 휘두르기'
    mkdirSync(unnamed)
    cpSync(join(example, 'assets/characters/lava_shaman/attack.png'), join(unnamed, namedMotion + '.png'))
    for (const [id, name, character, motion] of [
      ['skill-1', '붉은 불꽃', 'lava_shaman', 'attack'],
      ['skill-2', '푸른 불꽃', 'lava_shaman', 'attack'],
      ['skill-3', '작은 불꽃', 'unnamed_actor', namedMotion]
    ]) {
      const folder = join(game, 'assets/skills', id)
      mkdirSync(folder, { recursive: true })
      writeFileSync(join(folder, 'skill.json'), JSON.stringify(newSkill(id, name, character, motion, 4, 1, 'melee')))
    }
    for (const folder of ['data', 'scripts', '.workbench']) mkdirSync(join(game, folder))
    writeFileSync(data, originals.data)
    writeFileSync(script, originals.script)
    writeFileSync(soundScript, originals.soundScript)
    cpSync(join(appDir, '../godot/addons/workbench_play'), addon, { recursive: true })
    const appAssets = readFileSync(assetsScript, 'utf8')
    writeFileSync(assetsScript, appAssets.replace('static func skill_path(', 'static func legacy_skill_path('))
    writeFileSync(join(game, 'project.godot'), 'config_version=5\n')
    writeFileSync(join(game, scene), '[gd_scene format=3]\n\n[node name="Main" type="Node2D"]\n')
    writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', defaultFps: 10 }))
    writeFileSync(join(game, '.workbench/play-connection.json'), JSON.stringify({ version: 2, scene, verified: null }))
    const userData = join(root, 'userData')
    mkdirSync(userData)
    // The app still validates the selected scene, with a stand-in for the Godot process. No agent is launched.
    const config = { games: [{ id: 'fixture', path: game, name: '이름 시험', godotPath: '/usr/bin/true' }], godotPath: null,
      agents: { defaultAgent: 'claude', claudePath: null, codexPath: null, autoContinue: false, notify: false },
      last: { gameId: 'fixture', tab: 'skills', item: null } } satisfies Partial<AppConfig>
    writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
    const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] =>
      entry[1] !== undefined && entry[0] !== 'ELECTRON_RENDERER_URL'))
    async function launch() {
      app = await electron.launch({ args: ['.'], cwd: appDir, env: { ...env, WB_USER_DATA: userData } })
      const window = await app.firstWindow()
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 960))
      return window
    }
    async function relaunch() {
      await app?.close()
      app = undefined
      return launch()
    }
    let page = await launch()
    const libraryOf = () => page.getByRole('main', { name: '스킬·이펙트 목록' })
    let library = libraryOf()
    const menu = (name: string) => page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name, exact: true })
    await expect(library.getByText('data/assets.json · 게임 행동 이름 2개')).toBeVisible()
    expect(await page.evaluate(() => window.wb.gymPlayConnection('fixture'))).toMatchObject({ scene, ready: true })
    const card = (name: string) => library.locator('.al-card').filter({ has: page.locator('.al-name').getByText(name, { exact: true }) })
    await library.getByRole('button', { name: '새 스킬', exact: true }).click()
    const form = page.getByRole('main', { name: '새 스킬' })
    const create = form.getByRole('button', { name: '스킬 만들기', exact: true })
    await expect(create).toBeDisabled()
    await form.getByRole('radio', { name: /직접 때림/ }).click()
    await expect(create).toBeEnabled()
    await expect(form.getByRole('combobox', { name: '새 스킬 동작' }).locator('option').first()).toContainText('컷')
    await form.getByRole('button', { name: '그만두기', exact: true }).click()
    await expect.soft(card('붉은 불꽃').locator('.al-subtitle')).toHaveText('용암 주술사', { timeout: 1500 })
    await expect.soft(card('작은 불꽃').locator('.al-subtitle')).toHaveText('불꽃 휘두르기', { timeout: 1500 })
    await expect.soft(card('붉은 불꽃').getByText(/^이펙트 \d+개$/)).toBeVisible({ timeout: 1500 })
    await expect.soft(card('붉은 불꽃').getByText('미사용', { exact: true })).toBeVisible({ timeout: 1500 })
    await expect.soft(card('붉은 불꽃')).not.toContainText('스킬 열기', { timeout: 1500 })
    await page.screenshot({ path: test.info().outputPath('skill-cards.png') })
    await expect(card('붉은 불꽃').locator('..').getByRole('button', { name: '이름 정하기' })).toBeVisible()

    await library.getByRole('button', { name: '대응표로 가져오기' }).click()
    const dialog = page.getByRole('dialog', { name: '게임 이름 가져오기' })
    await expect(dialog).toContainText('hero_attack_red → 붉은 불꽃')
    await expect(dialog).toContainText('가져오지 못함: enemy_attack')
    await expect(dialog).toContainText('대응표 만들기 · 이름 1개')
    expect(existsSync(table)).toBe(false)
    await dialog.getByRole('button', { name: '가져오기', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    await expect(library.getByText(sourceNotice)).toBeVisible()
    await expect(library.getByText(oldAddon, { exact: true })).toBeVisible()
    await expect(library.getByRole('button', { name: '앱 것으로 바꾸기' })).toBeVisible()
    await expect(library.getByRole('button', { name: '에이전트에게 잇기 맡기기' })).toHaveCount(0)
    expect(await page.evaluate((scene) => window.wb.gymWiringRequest('fixture', { scene, skill: 'skill-1', want: '' }), scene))
      .toEqual({ ok: false, message: oldAddon })
    expect(existsSync(experiments)).toBe(false)

    await menu('에셋').click()
    await expect(library).toHaveCount(0)
    await menu('스킬·이펙트').click()
    await expect(library.getByText(sourceNotice)).toBeVisible()
    await expect(library.getByText(oldAddon, { exact: true })).toBeVisible()
    page = await relaunch()
    library = libraryOf()
    await expect(library.getByText(sourceNotice)).toBeVisible()
    await expect(library.getByText(oldAddon, { exact: true })).toBeVisible()
    await library.getByRole('button', { name: '앱 것으로 바꾸기' }).click()
    await expect(library.getByRole('button', { name: '에이전트에게 잇기 맡기기' })).toBeEnabled()
    expect(readFileSync(assetsScript, 'utf8')).toBe(appAssets)
    await expect(card('붉은 불꽃')).toContainText('게임에서 사용 중 · hero_attack_red')
    await library.getByRole('button', { name: '목록', exact: true }).click()
    await expect(library.getByText('게임 이름', { exact: true })).toBeVisible()
    await expect(library.getByText('hero_attack_red', { exact: true })).toBeVisible()
    await expect(library.getByRole('button', { name: '붉은 불꽃', exact: true })).toHaveText('붉은 불꽃 · 스킬 열기')
    await library.getByRole('button', { name: '카드', exact: true }).click()

    const sheet = page.getByRole('region', { name: '스킬 화면' })
    const names = sheet.getByRole('region', { name: '게임에서 부르는 이름' })
    const field = names.getByRole('textbox', { name: '게임에서 부르는 이름' })
    const add = names.getByRole('button', { name: '더하기' })
    const basic = sheet.getByRole('region', { name: '값 직접 고치기' }).getByRole('button', { name: /^기본/ })
    async function open(name: string, gameNames: string): Promise<void> {
      await card(name).click()
      await expect(sheet.getByRole('heading', { name, exact: true })).toBeVisible()
      await expect(basic).toHaveAttribute('aria-expanded', 'false')
      await expect(basic).toContainText(gameNames)
      await basic.click()
      await expect(field).toBeVisible()
    }
    await open('붉은 불꽃', '게임: hero_attack_red')
    await expect(names.locator(':scope > :first-child')).toHaveText('게임에서 부르는 이름')
    await expect(names.getByRole('button', { name: 'hero_attack_red 이름 빼기' })).toBeVisible()
    await field.fill('Invalid')
    await expect(names.getByText(/영문 소문자로 시작/)).toBeVisible()
    await expect(add).toBeDisabled()
    await field.fill('hero_special_red')
    await add.click()
    await names.getByRole('button', { name: 'hero_special_red 이름 빼기' }).click()
    await expect(names.getByRole('button', { name: 'hero_special_red 이름 빼기' })).toHaveCount(0)
    await sheet.getByRole('button', { name: '스킬·이펙트', exact: true }).click()
    await card('푸른 불꽃').locator('..').getByRole('button', { name: '이름 정하기' }).click()
    await expect(sheet.getByRole('heading', { name: '푸른 불꽃', exact: true })).toBeVisible()
    await expect(field).toBeFocused()
    await field.fill('hero_attack_red')
    await add.click()
    await expect(names.getByText('hero_attack_red · 쓰는 중: 붉은 불꽃')).toBeVisible()
    await names.getByRole('button', { name: '이 스킬로 옮기기' }).click()
    await expect(names.getByRole('button', { name: 'hero_attack_red 이름 빼기' })).toBeVisible()
    await basic.click()
    await expect(basic).toContainText('게임: hero_attack_red')
    const confirmations: string[] = []
    page.on('dialog', (shown) => { confirmations.push(shown.message()); void shown.dismiss() })
    await sheet.getByRole('button', { name: '더 보기', exact: true }).click()
    await sheet.getByRole('menuitem', { name: '삭제', exact: true }).click()
    await expect(sheet.getByText('게임에서 hero_attack_red로 부르는 스킬입니다. 이름을 먼저 빼세요.')).toBeVisible()
    expect(confirmations).toEqual([])
    expect(JSON.parse(readFileSync(table, 'utf8'))).toEqual({
      version: 1, skills: { hero_attack_red: { skill: 'skill-2', path: pathFor('skill-2') } }
    })
    await sheet.getByRole('button', { name: '스킬·이펙트', exact: true }).click()
    await library.getByRole('button', { name: '에이전트에게 잇기 맡기기' }).click()
    await expect(page.getByRole('region', { name: '전투 잇기 검사' })).toContainText(scene)
    const ids = readdirSync(experiments, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name)
    expect(ids).toHaveLength(1)
    const attempt = join(experiments, ids[0], 'attempts/a1')
    expect(JSON.parse(readFileSync(join(attempt, 'input.json'), 'utf8'))).toMatchObject({
      kind: 'wiring', request: { want: expect.stringContaining('`data/assets.json`에서 읽던 스킬 경로는 `Assets.skill_path`') },
      wiring: { scene, skill: 'skill-2', names: { hero_attack_red: { skill: 'skill-2', path: pathFor('skill-2') } } }
    })
    expect(readFileSync(join(attempt, 'request.md'), 'utf8')).toContain('소리 설정은 기존 파일에서 계속 읽으세요.')
    expect(readFileSync(data, 'utf8')).toBe(originals.data)
    expect(readFileSync(script, 'utf8')).toBe(originals.script)
    expect(readFileSync(soundScript, 'utf8')).toBe(originals.soundScript)

    writeFileSync(script, 'var skill_path = Assets.skill_path("hero_attack_red")\n')
    page = await relaunch()
    library = libraryOf()
    await menu('스킬·이펙트').click()
    await expect(card('푸른 불꽃')).toContainText('게임에서 사용 중 · hero_attack_red')
    await expect(library.getByText(/스킬 경로를 .*에서 읽는 게임 코드/)).toHaveCount(0)
    await expect(library.getByRole('button', { name: '에이전트에게 잇기 맡기기' })).toHaveCount(0)
  } finally {
    await app?.close()
    rmSync(root, { recursive: true, force: true })
  }
})
