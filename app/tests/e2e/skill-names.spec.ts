import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { newSkill } from '../../src/shared/playAssets'
import type { AppConfig } from '../../src/shared/types'

const appDir = join(__dirname, '../..')
const example = join(appDir, '../examples/sprite-lab')
const pathFor = (id: string) => `res://assets/skills/${id}/skill.json`

test('imports legacy skill names, labels the list and edits or moves a name in the skill sheet', async () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-skill-names-e2e-'))
  const game = join(root, 'game')
  const data = join(game, 'data/assets.json')
  const script = join(game, 'scripts/attacks.gd')
  const table = join(game, 'workbench-skills.json')
  const originals = { data: JSON.stringify({ skills: { hero_attack_red: pathFor('skill-1'), enemy_attack: pathFor('missing') },
    sounds: { dig: 'res://sounds/dig.ogg' } }), script: 'const ASSETS = "res://data/assets.json"\n' }
  let app: ElectronApplication | undefined
  try {
    cpSync(join(example, 'assets/characters/lava_shaman'), join(game, 'assets/characters/lava_shaman'), { recursive: true })
    for (const [id, name] of [['skill-1', '붉은 불꽃'], ['skill-2', '푸른 불꽃']]) {
      const folder = join(game, 'assets/skills', id)
      mkdirSync(folder, { recursive: true })
      writeFileSync(join(folder, 'skill.json'), JSON.stringify(newSkill(id, name, 'lava_shaman', 'attack', 4, 1, 'melee')))
    }
    for (const folder of ['data', 'scripts', '.workbench']) mkdirSync(join(game, folder))
    writeFileSync(data, originals.data)
    writeFileSync(script, originals.script)
    writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', defaultFps: 10 }))
    const userData = join(root, 'userData')
    mkdirSync(userData)
    const config = { games: [{ id: 'fixture', path: game, name: '이름 시험', godotPath: null }], godotPath: null,
      last: { gameId: 'fixture', tab: 'skills', item: null } } satisfies Partial<AppConfig>
    writeFileSync(join(userData, 'config.json'), JSON.stringify(config))
    const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] =>
      entry[1] !== undefined && entry[0] !== 'ELECTRON_RENDERER_URL'))
    app = await electron.launch({ args: ['.'], cwd: appDir, env: { ...env, WB_USER_DATA: userData } })
    const page = await app.firstWindow()
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 960))
    const library = page.getByRole('main', { name: '스킬·이펙트 목록' })
    await expect(library.getByText('data/assets.json에 게임 행동 이름 2개가 있습니다')).toBeVisible()
    const card = (name: string) => library.locator('.al-card').filter({ has: page.locator('.al-name').getByText(name, { exact: true }) })
    await expect(card('붉은 불꽃')).toContainText('게임에서 안 씀')

    await library.getByRole('button', { name: '대응표로 가져오기' }).click()
    const dialog = page.getByRole('dialog', { name: '게임 이름 가져오기' })
    await expect(dialog).toContainText('hero_attack_red')
    await expect(dialog).toContainText('가져오지 못함: enemy_attack')
    expect(existsSync(table)).toBe(false)
    await dialog.getByRole('button', { name: '가져오기', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    await expect(library.getByText(/게임 코드는 아직 data\/assets.json에서 스킬을 찾습니다.*scripts\/attacks.gd/)).toBeVisible()
    await expect(card('붉은 불꽃')).toContainText('게임: hero_attack_red')
    await library.getByRole('button', { name: '목록', exact: true }).click()
    await expect(library.getByText('게임 이름', { exact: true })).toBeVisible()
    await expect(library.getByText('hero_attack_red', { exact: true })).toBeVisible()
    await library.getByRole('button', { name: '카드', exact: true }).click()

    const sheet = page.getByRole('region', { name: '스킬 화면' })
    const names = sheet.getByRole('region', { name: '게임에서 부르는 이름' })
    const field = names.getByRole('textbox', { name: '게임에서 부르는 이름' })
    const add = names.getByRole('button', { name: '더하기' })
    async function open(name: string): Promise<void> {
      await card(name).click()
      await expect(sheet.getByRole('heading', { name, exact: true })).toBeVisible()
      await sheet.getByRole('region', { name: '값 직접 고치기' }).getByRole('button', { name: /^기본/ }).click()
      await expect(field).toBeVisible()
    }
    await open('붉은 불꽃')
    await expect(names.getByRole('button', { name: 'hero_attack_red 이름 빼기' })).toBeVisible()
    await field.fill('Invalid')
    await expect(names.getByText(/영문 소문자로 시작/)).toBeVisible()
    await expect(add).toBeDisabled()
    await field.fill('hero_special_red')
    await add.click()
    await names.getByRole('button', { name: 'hero_special_red 이름 빼기' }).click()
    await expect(names.getByRole('button', { name: 'hero_special_red 이름 빼기' })).toHaveCount(0)
    await sheet.getByRole('button', { name: '스킬·이펙트', exact: true }).click()
    await open('푸른 불꽃')
    await field.fill('hero_attack_red')
    await add.click()
    await expect(names.getByText('hero_attack_red은 skill-1가 쓰는 중입니다.')).toBeVisible()
    await names.getByRole('button', { name: '이 스킬로 옮기기' }).click()
    await expect(names.getByRole('button', { name: 'hero_attack_red 이름 빼기' })).toBeVisible()
    expect(JSON.parse(readFileSync(table, 'utf8'))).toEqual({
      version: 1, skills: { hero_attack_red: { skill: 'skill-2', path: pathFor('skill-2') } }
    })
    expect(readFileSync(data, 'utf8')).toBe(originals.data)
    expect(readFileSync(script, 'utf8')).toBe(originals.script)
  } finally {
    await app?.close()
    rmSync(root, { recursive: true, force: true })
  }
})
