// The import screen's answer carry-over against the real merge core (M3-import-ui review 1). Skipped until
// M3-merge is linked: the stand-in raises no picture choices.
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applyImport, mergeCoreLinked, planImport } from '../../src/main/aixel/importApi'
import { carryAnswers } from '../../src/renderer/assets/aixel/carry'

const ASSET_ID = '5f782fa9-b900-4934-af3c-01e3977223a6'
let root = ''
let game = ''
let bundle = ''
const sha = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex')

/** An 8×8 picture in one colour with the listed pixels painted. */
function picture(paint: [number, [number, number, number]][] = []): Buffer {
  const png = new PNG({ width: 8, height: 8 })
  for (let i = 0; i < 64; i++) png.data.set([120, 60, 30, 255], i * 4)
  for (const [at, rgb] of paint) png.data.set([...rgb, 255], at * 4)
  return PNG.sync.write(png)
}

function publish(version: number, base: Buffer): void {
  mkdirSync(bundle, { recursive: true })
  const asset = Buffer.from(JSON.stringify({ version: 1, kind: 'character', motions: { 기준그림: { frameWidth: 8, frameHeight: 8, frameCount: 1 } } }))
  writeFileSync(join(bundle, 'asset.json'), asset)
  writeFileSync(join(bundle, '기준그림.png'), base)
  writeFileSync(join(bundle, 'export.json'), JSON.stringify({
    version: 1, libraryId: 'lib', assetId: ASSET_ID, exportVersion: version, kind: 'character', name: '주술사',
    motions: { 기준그림: { motionId: '45fdf3de-7797-4fc1-8f61-2b204cefb5ed' } },
    files: { 'asset.json': sha(asset), '기준그림.png': sha(base) }, profile: null, rig: { body: null, weaponPart: false, hasPartRig: false }
  }))
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'aixel-screen-core-'))
  game = join(root, 'game')
  bundle = join(root, 'library/exports', ASSET_ID)
  mkdirSync(join(game, '.workbench'), { recursive: true })
  writeFileSync(join(game, 'project.godot'), '')
  writeFileSync(join(game, '.workbench/settings.json'), JSON.stringify({ characterDir: 'assets/characters', palette: null }))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

describe.skipIf(!mergeCoreLinked())('answers against the merge core', () => {
  it('asks the picture again when the game saved it after the pick, never overwriting the new save', () => {
    publish(1, picture())
    const first = planImport(bundle, game)
    const done = applyImport(game, { bundle, planHash: first.planHash, answers: {}, gameValues: first.suggested ?? undefined })
    expect(done).toMatchObject({ status: 'installed' })
    if (done.status !== 'installed') return
    const file = join(game, done.dir, '기준그림.png')

    writeFileSync(file, picture([[0, [10, 200, 240]]]))
    publish(2, picture([[63, [90, 160, 60]]]))
    const plan = planImport(bundle, game)
    const choice = plan.choices.find((c) => c.kind === 'file')
    expect(choice).toBeDefined()
    if (!choice) return
    const answers = { [choice.id]: { kind: 'file', pick: 'take-bundle' } } as const

    // The game paints the picture again before 「v2 가져오기」.
    const resaved = picture([[0, [10, 200, 240]], [9, [250, 250, 0]]])
    writeFileSync(file, resaved)
    expect(applyImport(game, { bundle, planHash: plan.planHash, answers })).toMatchObject({ status: 'stale' })
    const again = planImport(bundle, game)
    const carried = carryAnswers(plan, again, answers)
    expect(carried).toEqual({})
    expect(applyImport(game, { bundle, planHash: again.planHash, answers: carried })).toMatchObject({ status: 'needs-choices' })
    expect(readFileSync(file).equals(resaved)).toBe(true)

    // Picked again on the re-read plan: keep-game installs v2 and the file read back is the game's.
    const keep = { [choice.id]: { kind: 'file', pick: 'keep-game' } } as const
    expect(applyImport(game, { bundle, planHash: again.planHash, answers: keep })).toMatchObject({ status: 'updated', to: 2 })
    expect(readFileSync(file).equals(resaved)).toBe(true)
  })
})
