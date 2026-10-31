import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { assetMotionFacts, getCharacter, listCharacters, setAssetJudgment, setAssetMemo, setFps } from '../../src/main/assets/scan'
import {
  readJudgments,
  readSettings,
  updateJudgments,
  writeSettings
} from '../../src/main/workbench'

let game: string

function writePng(file: string, frames: number, color: [number, number, number]): void {
  const png = new PNG({ width: frames * 4, height: 4 })
  for (let i = 0; i < png.data.length; i += 4) png.data.set([...color, 255], i)
  writeFileSync(file, PNG.sync.write(png))
}

beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'wb-game-'))
  mkdirSync(join(game, 'assets/characters/knight'), { recursive: true })
  mkdirSync(join(game, 'palettes'))
  writeFileSync(join(game, 'palettes/p.gpl'), 'GIMP Palette\nName: p\n48 64 80 body\n')
  writePng(join(game, 'assets/characters/knight/walk.png'), 8, [48, 64, 80])
  writePng(join(game, 'assets/characters/knight/idle.png'), 4, [48, 64, 80])
  writePng(join(game, 'assets/characters/knight/attack.png'), 5, [48, 64, 80])
  writeSettings(game, {
    characterDir: 'assets/characters',
    frameWidth: 4,
    frameHeight: 4,
    frameCounts: { idle: 4, walk: 8, attack: 6 },
    palette: 'palettes/p.gpl',
    defaultFps: 10
  })
})

afterEach(() => {
  rmSync(game, { recursive: true, force: true })
})

describe('workbench store', () => {
  it('writes settings as 2-space JSON and creates .workbench/.gitignore', () => {
    const text = readFileSync(join(game, '.workbench/settings.json'), 'utf8')
    expect(text).toContain('\n  "characterDir": "assets/characters",\n')
    expect(readFileSync(join(game, '.workbench/.gitignore'), 'utf8')).toBe('runs/\nattempts/\n')
    expect(readSettings(game).frameCounts).toEqual({ idle: 4, walk: 8, attack: 6 })
  })

  it('normalizes missing settings fields to null / {}', () => {
    writeFileSync(join(game, '.workbench/settings.json'), '{ "frameWidth": 32, "frameCounts": { "idle": "x" } }')
    expect(readSettings(game)).toEqual({
      characterDir: null,
      frameWidth: 32,
      frameHeight: null,
      frameCounts: {},
      palette: null,
      defaultFps: null
    })
  })

  it('returns empty judgments when the file is missing and round-trips updates', () => {
    expect(readJudgments(game)).toEqual({ version: 1, assets: {}, fps: {}, gym: {} })
    updateJudgments(game, (j) => {
      j.gym.coyote_time = [{ at: '2026-10-31T05:02:00.000Z', session: '20261031-140200', verdict: 'fix', memo: '뜨지 않음' }]
    })
    expect(readJudgments(game).gym.coyote_time[0].memo).toBe('뜨지 않음')
    expect(readFileSync(join(game, '.workbench/judgments.json'), 'utf8')).toMatch(/^\{\n {2}"version": 1,/)
  })
})

describe('asset judgments and change detection', () => {
  it('orders motions by settings and starts unchecked', () => {
    const knight = getCharacter(game, 'knight')
    expect(knight?.motions.map((m) => m.name)).toEqual(['idle', 'walk', 'attack'])
    expect(knight?.summary).toBe('4×4 · 동작 3개 · 기준 팔레트 p.gpl')
    expect(knight?.dir).toBe('assets/characters/knight')
    expect(knight?.paletteSwatches).toEqual(['#304050'])
    expect(knight?.badge).toEqual({ text: '미확인', tier: 'notyet' })
    expect(knight?.paletteIssue).toBeNull()
    const attack = knight?.motions[2]
    expect(attack?.autoBadge).toEqual({ text: '실패 1', tier: 'attention' })
    expect(attack?.framesLabel).toBe('5 / 6')
    expect(attack?.fps).toBe(10)
    expect(attack?.file).toBe('assets/characters/knight/attack.png')
    expect(attack?.sheet.image.startsWith('data:image/png;base64,')).toBe(true)
    expect(listCharacters(game).characters).toEqual([
      expect.objectContaining({ name: 'knight', badge: { text: '미확인', tier: 'notyet' } })
    ])
    expect(getCharacter(game, '../knight')).toBeNull()
  })

  it('says when a set palette is missing or has no colors instead of skipping or failing every pixel', () => {
    const paletteCheck = () => getCharacter(game, 'knight')?.motions[0].checks.find((c) => c.id === 'palette')
    rmSync(join(game, 'palettes/p.gpl'))
    expect(getCharacter(game, 'knight')?.summary).toBe('4×4 · 동작 3개 · 기준 팔레트 p.gpl (파일을 찾을 수 없음)')
    expect(getCharacter(game, 'knight')?.paletteIssue).toBe('파일을 찾을 수 없음')
    expect(paletteCheck()).toMatchObject({ status: 'no_baseline', detail: '기준 팔레트 p.gpl (파일을 찾을 수 없음)' })
    writeFileSync(join(game, 'palettes/p.gpl'), 'not a palette\n')
    expect(paletteCheck()).toMatchObject({ status: 'no_baseline', detail: '기준 팔레트 p.gpl (색이 없음)' })
  })

  it('marks a judged motion changed when the PNG changes, until it is judged again', () => {
    setAssetJudgment(game, 'knight', 'walk', 'good', '')
    const walk = () => getCharacter(game, 'knight')?.motions.find((m) => m.name === 'walk')
    expect(walk()?.judgment).toEqual({ verdict: 'good', memo: '', changed: false })
    expect(walk()?.judgmentBadge).toEqual({ text: '좋음', tier: 'done' })

    writePng(join(game, 'assets/characters/knight/walk.png'), 8, [10, 20, 30])
    expect(walk()?.judgment.changed).toBe(true)
    expect(walk()?.judgmentBadge).toEqual({ text: '바뀜', tier: 'review' })

    // memo edits keep 바뀜, also one that ends with the text it started with
    setAssetMemo(game, 'knight', 'walk', '색이 바뀜')
    expect(walk()?.judgment).toEqual({ verdict: 'good', memo: '색이 바뀜', changed: true })
    setAssetMemo(game, 'knight', 'walk', '')
    expect(walk()?.judgment).toEqual({ verdict: 'good', memo: '', changed: true })
    setAssetMemo(game, 'knight', 'walk', '색이 바뀜')

    // pressing G again re-judges the current file
    setAssetJudgment(game, 'knight', 'walk', 'good', '색이 바뀜')
    expect(walk()?.judgment.changed).toBe(false)
  })

  it('counts motions needing a look and remembers fps', () => {
    expect(assetMotionFacts(game)).toHaveLength(3)
    setAssetJudgment(game, 'knight', 'idle', 'good', '')
    setAssetJudgment(game, 'knight', 'attack', 'fix', '5 / 6')
    const facts = assetMotionFacts(game)
    expect(facts.map((f) => f.verdict)).toEqual(['good', null, 'fix'])
    // Main artboard: idle 좋음, walk 미확인, attack 수정 필요 → 확인 2.
    expect(getCharacter(game, 'knight')?.badge).toEqual({ text: '확인 2', tier: 'review' })

    setFps(game, 'knight', 'walk', 8)
    expect(getCharacter(game, 'knight')?.motions[1].fps).toBe(8)

    setAssetJudgment(game, 'knight', 'attack', null, '')
    expect(readJudgments(game).assets['knight/attack']).toBeUndefined()

    // a memo without a verdict, then cleared
    setAssetMemo(game, 'knight', 'attack', '팔')
    expect(readJudgments(game).assets['knight/attack']).toMatchObject({ verdict: null, memo: '팔' })
    setAssetMemo(game, 'knight', 'attack', '')
    expect(readJudgments(game).assets['knight/attack']).toBeUndefined()
  })
})
