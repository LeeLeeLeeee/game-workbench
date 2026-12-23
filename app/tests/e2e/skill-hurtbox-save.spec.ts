import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { newSkill, skillDefinition } from '../../src/shared/playAssets'
import type { FrameBox } from '../../src/shared/combat'
import type { AppConfig } from '../../src/shared/types'
import { MANUAL_AGENTS } from './agents-off'

const appDir = join(__dirname, '..', '..')
const characters = join(appDir, '..', 'examples', 'sprite-lab', 'assets', 'characters')
const writeJson = (path: string, value: unknown): void => writeFileSync(path, JSON.stringify(value))

test('a new hurt-box edit hides the last success and keeps a failed edit ready to retry', async () => {
  const root = mkdtempSync(join(tmpdir(), 'wb-hurtbox-save-'))
  const game = join(root, 'game')
  const workbench = join(game, '.workbench')
  const userData = join(root, 'userData')
  const skillDir = join(game, 'assets/skills/bolt')
  const batFile = join(game, 'assets/characters/bat_cave/asset.json')
  let app: ElectronApplication | undefined
  try {
    for (const name of ['lava_shaman', 'bat_cave']) {
      cpSync(join(characters, name), join(game, 'assets/characters', name), { recursive: true })
    }
    const bat = JSON.parse(readFileSync(batFile, 'utf8')) as { motions: Record<string, { frameCount: number; hurtboxes?: FrameBox[] }> }
    for (const motion of Object.values(bat.motions)) {
      motion.hurtboxes = [{ id: 'body', from: 0, to: motion.frameCount - 1, box: { x: -12, y: -31, width: 24, height: 30 } }]
    }
    writeJson(batFile, bat)
    for (const dir of [workbench, skillDir, userData]) mkdirSync(dir, { recursive: true })
    writeJson(join(workbench, 'settings.json'), { characterDir: 'assets/characters', view: 'top' })
    writeJson(join(skillDir, 'skill.json'), skillDefinition(newSkill('bolt', '용암 탄', 'lava_shaman', 'attack', 8, 4, 'projectile', 'top')))
    const config: AppConfig = {
      games: [{ id: 'g', path: game, name: 'Game', godotPath: null }],
      godotPath: null, agents: MANUAL_AGENTS, last: { gameId: 'g', tab: 'skills', item: null }
    }
    writeJson(join(userData, 'config.json'), config)
    const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] =>
      entry[1] !== undefined && entry[0] !== 'ELECTRON_RENDERER_URL'))
    app = await electron.launch({ args: ['.'], cwd: appDir, env: { ...env, WB_USER_DATA: userData } })
    const page = await app.firstWindow()
    const sheet = page.getByRole('region', { name: '스킬 화면' })
    await page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name: '스킬·이펙트', exact: true }).click()
    await page.getByRole('button', { name: /용암 탄/ }).first().click()
    const openHurt = async (): Promise<void> => {
      await sheet.getByRole('button', { name: /^맞는 쪽 / }).press('Enter')
      await sheet.getByRole('dialog', { name: '맞는 쪽' }).getByRole('button', { name: '맞는 범위' }).click()
    }
    const ask = sheet.getByRole('group', { name: '맞는 범위 저장' })
    const save = ask.getByRole('button', { name: '저장', exact: true })
    const saved = (): FrameBox['box'][] => Object.values((JSON.parse(readFileSync(batFile, 'utf8')) as typeof bat).motions).flatMap(({ hurtboxes }) => hurtboxes?.map(({ box }) => box) ?? [])
    await openHurt()
    await ask.getByRole('button', { name: '발밑으로 옮기기' }).click()
    await save.click()
    await expect(ask).toHaveCount(0)
    const first = saved().find(({ width }) => width === 16)!
    expect(first).toBeDefined()

    await openHurt()
    await expect(save).toHaveCount(0)
    await sheet.getByRole('button', { name: '맞는 범위', exact: true }).press('ArrowRight')
    await expect(ask).toContainText('등록 캐릭터 파일을 고침')
    await expect(ask.getByRole('alert')).toHaveCount(0)

    // Block only the registration lock path so the save fails with the character still loaded.
    const locks = join(workbench, 'registration-locks')
    const savedLocks = join(workbench, 'saved-locks')
    renameSync(locks, savedLocks)
    try {
      writeFileSync(locks, 'blocked in this test')
      await save.click()
      await expect(ask.getByRole('alert')).toContainText('저장 못 함')
      expect(saved()).toContainEqual(first)
      await expect(save).toBeEnabled()
    } finally {
      rmSync(locks, { force: true })
      renameSync(savedLocks, locks)
    }
    await save.click()
    await expect(ask).toHaveCount(0)
    // The bat faces back, so one step right on the stage is one step left in its own terms.
    expect(saved()).toContainEqual({ ...first, x: first.x - 1 })
  } finally {
    await app?.close()
    rmSync(root, { recursive: true, force: true })
  }
})
