import { aixelAssetName } from '../../src/main/assets/aixelIdentity'
import { test, expect } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launchApp } from '../fixtures/launch'
import { publishAixelBundle } from '../fixtures/aixel-publish'
import { fixturePng } from '../fixtures/png'

const json = (value: object) => Buffer.from(JSON.stringify(value))

function source(root: string, name: string, app: string) {
  const path = join(root, name)
  const libraryId = randomUUID()
  const assetId = randomUUID()
  const bundle = join(path, 'exports', assetId)
  mkdirSync(join(path, 'profiles'), { recursive: true })
  writeFileSync(join(path, 'library.json'), json({ schemaVersion: 1, name, libraryId, app }))
  const smooth = app === 'aixel-paint'
  const publish = (exportVersion: number) => publishAixelBundle(bundle, libraryId, { assetId, exportVersion, kind: 'prop', name: '우체통' }, {
    'asset.json': json({ version: 1, kind: 'prop', palette: { file: null, colors: ['#123456', '#ffffff'] } }),
    'prop.json': json({ footprint: [1, 1], tileSize: 16, anchor: [8, 16], collision: { x: 0, y: 8, width: 16, height: 8 }, ...(smooth && { display: 'smooth' }) }),
    'prop.png': fixturePng(16, 16, data => {
      for (let y = 1; y < 16; y++) for (let x = 2; x < 14; x++) {
        if (y >= 11 && (x < 6 || x >= 10) || y === 1 && (x < 4 || x >= 12)) continue
        const slit = y === 5 && x >= 4 && x < 12
        data.writeUInt32BE(slit ? 0xffffffff : smooth ? 0x4097dfff : 0xe95348ff, 4 * (y * 16 + x))
      }
    })
  })
  return { path, libraryId, assetId, bundle, publish }
}

test('두 보관함에서 이름이 같은 소품을 받아 새 판과 연결을 따로 관리한다', async () => {
  const root = mkdtempSync(join(tmpdir(), 'w289-'))
  const userData = join(root, 'userData')
  const game = join(root, 'game')
  mkdirSync(userData)
  mkdirSync(join(game, '.workbench'), { recursive: true })
  writeFileSync(join(game, 'project.godot'), '[application]\nconfig/name="두 보관함"\n')
  writeFileSync(join(game, '.workbench/settings.json'), json({ characterDir: 'assets/characters', palette: null }))
  writeFileSync(join(userData, 'config.json'), json({ games: [{ id: 'pair', path: game, name: '두 보관함', godotPath: null }], godotPath: null, last: { gameId: 'pair', tab: 'assets', item: null } }))
  const dot = source(root, '별마을', 'aixel')
  const paint = source(root, '바닷가', 'aixel-paint')
  const app = await launchApp(userData)
  try {
    const page = await app.firstWindow()
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1280, 820))
    for (const { path, bundle, publish } of [dot, paint]) {
      publish(1)
      await app.evaluate(({ dialog }, folder) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] }) }, path)
      expect(await page.evaluate(() => window.wb.aixelPickLibrary('pair', 'add'))).toMatchObject({ library: path })
      expect(existsSync(join(path, 'profiles', 'pair.json'))).toBe(true)
      const result = await page.evaluate(async bundle => {
        const plan = await window.wb.aixelPlan('pair', bundle)
        return window.wb.aixelApply('pair', { bundle, planHash: plan.planHash, answers: {} })
      }, bundle)
      expect(result).toMatchObject({ status: 'installed' })
      publish(2)
    }
    await page.getByRole('button', { name: '게임 설정', exact: true }).click()
    const settings = page.getByRole('dialog')
    const promote = settings.getByRole('button', { name: '첫 보관함으로' })
    await expect(promote).toHaveCount(1)
    if (process.env.W289_SHOTS) await page.screenshot({ path: join(process.env.W289_SHOTS, 'first-library.png') })
    await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 0, checkboxChecked: false }) })
    for (const library of [paint, dot]) {
      await promote.click()
      await expect(settings.locator('.path-row input.mono[readonly]').first()).toHaveValue(library.path)
    }
    await settings.getByRole('button', { name: '닫기', exact: true }).last().click()
    const names = [dot, paint].map(source => aixelAssetName(source.assetId))
    const created = await page.evaluate(() => window.wb.makerRoomNew('pair', { door: 'left' }))
    if (!created.ok) throw new Error(created.message)
    const room = created.room
    const placed = await page.evaluate(async ({ room, names, session }) => {
      const opened = await window.wb.makerRoomOpen('pair', room)
      if (!('placement' in opened)) return opened
      const props = names.map((name, i) => ({ name, x: 6 + 4 * i, y: 6, order: i + 1 }))
      return window.wb.makerRoomSave('pair', room, session, opened.revision, { ...opened.placement, props }, true)
    }, { room, names, session: randomUUID() })
    expect(placed).toMatchObject({ ok: true })
    const updates = () => page.evaluate(async () => (await window.wb.aixelNotices('pair')).newVersions.map(row => row.assetId))
    expect((await updates()).sort()).toEqual([dot.assetId, paint.assetId].sort())
    await page.getByRole('main', { name: '에셋 목록' }).getByRole('button', { name: /^aixel에서 가져오기/ }).click()
    const tabs = page.locator('.ai-libraries button')
    await tabs.last().click()
    await expect(tabs.last()).toHaveAttribute('aria-pressed', 'true')
    await expect(tabs).toHaveText([/도트 · 별마을.*새 묶음 1/, /2D · 바닷가.*새 묶음 1/])
    await expect(page.locator('.ai-compare-tag.ai-right')).toHaveText('2D 묶음')
    if (process.env.W289_SHOTS) await page.screenshot({ path: join(process.env.W289_SHOTS, 'libraries.png') })
    const focused = await page.evaluate(id => window.wb.aixelLibrary('pair', false, undefined, id), paint.assetId)
    expect(focused).toMatchObject({ library: paint.path })
    const clash = join(paint.path, 'exports', dot.assetId)
    cpSync(dot.bundle, clash, { recursive: true })
    const file = join(clash, 'export.json')
    writeFileSync(file, readFileSync(file, 'utf8').replace(dot.libraryId, paint.libraryId))
    const view = await page.evaluate(path => window.wb.aixelLibrary('pair', false, path), paint.path)
    expect(view).toMatchObject({ entries: expect.arrayContaining([expect.objectContaining({
      source: expect.objectContaining({ assetId: dot.assetId }), status: 'blocked', installed: null
    })]) })
    expect(await page.evaluate(path => window.wb.aixelPlan('pair', path), clash)).toMatchObject({ status: 'blocked' })
    expect((await updates()).sort()).toEqual([dot.assetId, paint.assetId].sort())
    renameSync(dot.path, dot.path + '-off')
    expect(await updates()).toEqual([paint.assetId])
    expect(await page.evaluate(() => window.wb.aixelLibrary('pair', false))).toMatchObject({ library: paint.path })
    renameSync(dot.path + '-off', dot.path)
    await page.evaluate(path => window.wb.aixelUnlinkLibrary('pair', path), paint.path)
    expect(await updates()).toEqual([dot.assetId])
    await expect(tabs).toHaveCount(0)
    await page.getByRole('button', { name: '게임 설정', exact: true }).click()
    await expect(settings.getByRole('button', { name: '라이브러리 바꾸기' })).toBeVisible()
    await expect(promote).toHaveCount(0)
    await settings.getByRole('button', { name: '닫기', exact: true }).last().click()
    await expect(page.locator('.ai-compare-tag.ai-right')).toHaveText('aixel 묶음')
    const reopened = await page.evaluate(room => window.wb.makerRoomOpen('pair', room), room)
    expect(reopened).toMatchObject({ placement: { props: names.map(name => ({ name })) } })
    if (!('props' in reopened)) throw new Error('소품 목록을 읽지 못했습니다.')
    for (const name of names) expect(reopened.props[name]).toBeDefined()
  } finally {
    await app.close()
    rmSync(root, { recursive: true, force: true })
  }
})
