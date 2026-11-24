import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { getCharacter, listCharacters, setFps } from '../../src/main/assets/scan'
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
  writeFileSync(join(game, 'assets/characters/knight/asset.json'), JSON.stringify({
    version: 1,
    motions: {
      idle: { frameWidth: 4, frameHeight: 4, frameCount: 4 },
      walk: { frameWidth: 4, frameHeight: 4, frameCount: 8 },
      attack: { frameWidth: 4, frameHeight: 4, frameCount: 6 }
    }
  }))
  writeSettings(game, {
    characterDir: 'assets/characters',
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
    expect(readSettings(game)).toEqual({ characterDir: 'assets/characters', palette: 'palettes/p.gpl', view: 'side' })
  })

  it('normalizes missing settings fields and ignores legacy game-wide frame fields', () => {
    writeFileSync(join(game, '.workbench/settings.json'), '{ "frameWidth": 32, "frameCounts": { "idle": "x" } }')
    expect(readSettings(game)).toEqual({
      characterDir: null,
      palette: null,
      view: 'side',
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
  it('orders motions by the asset manifest and starts unchecked', () => {
    const knight = getCharacter(game, 'knight')
    expect(knight?.motions.map((m) => m.name)).toEqual(['idle', 'walk', 'attack'])
    expect(knight?.summary).toBe('4×4 · 동작 3개 · 기준 팔레트 p.gpl')
    expect(knight?.dir).toBe('assets/characters/knight')
    expect(knight?.paletteSwatches).toEqual(['#304050'])
    expect(knight?.badge).toEqual({ text: '실패 1', tier: 'attention' })
    expect(knight?.paletteIssue).toBeNull()
    const attack = knight?.motions[2]
    expect(attack?.autoBadge).toEqual({ text: '실패 1', tier: 'attention' })
    expect(attack?.framesLabel).toBe('5 / 6')
    expect(attack?.fps).toBe(12)
    expect(attack?.file).toBe('assets/characters/knight/attack.png')
    expect(attack?.sheet.image.startsWith('data:image/png;base64,')).toBe(true)
    expect(listCharacters(game).characters).toEqual([
      expect.objectContaining({ name: 'knight', kind: 'character', badge: { text: '실패 1', tier: 'attention' } })
    ])
    expect(getCharacter(game, '../knight')).toBeNull()
  })

  it('labels finished assets with the kind saved by the maker', () => {
    mkdirSync(join(game, 'assets/characters/iron_sword'), { recursive: true })
    writePng(join(game, 'assets/characters/iron_sword/idle.png'), 1, [48, 64, 80])
    const dir = join(game, 'art/make/iron_sword')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'spec.json'), readFileSync(join(__dirname, 'fixtures/maker/iron_sword/spec.json')))
    expect(listCharacters(game).characters.find((row) => row.name === 'iron_sword')?.kind).toBe('item')
    writeFileSync(join(dir, 'spec.json'), 'broken')
    expect(listCharacters(game).characters.find((row) => row.name === 'iron_sword')?.kind).toBe('character')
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

  it('reads legacy motion FPS and preserves old entries when another FPS changes', () => {
    const file = join(game, '.workbench/judgments.json')
    const assets = { 'knight/walk': { verdict: 'good', memo: 'old', fileHash: 'old', at: '2026-01-01' } }
    writeFileSync(file, JSON.stringify({ version: 1, assets, fps: { 'knight/walk': 8 }, gym: {} }))
    expect(getCharacter(game, 'knight')?.motions[1].fps).toBe(8)
    setFps(game, 'knight', 'idle', 9)
    expect(readJudgments(game)).toMatchObject({ assets, fps: { 'knight/idle': 9, 'knight/walk': 8 } })
  })
})

describe('per-asset frame layouts', () => {
  function addAsset(name: string, motions: Record<string, { frameWidth: number; frameHeight: number; frameCount: number }>): string {
    const dir = join(game, 'assets/characters', name)
    mkdirSync(dir, { recursive: true })
    for (const [motion, layout] of Object.entries(motions)) {
      const png = new PNG({ width: layout.frameWidth * layout.frameCount, height: layout.frameHeight })
      png.data.set([48, 64, 80, 255], 0)
      writeFileSync(join(dir, `${motion}.png`), PNG.sync.write(png))
    }
    writeFileSync(join(dir, 'asset.json'), JSON.stringify({ version: 1, motions }))
    return dir
  }

  it('keeps different canvases and idle counts in one game, including thumbnails', () => {
    addAsset('slime_lava', { idle: { frameWidth: 96, frameHeight: 84, frameCount: 1 } })
    addAsset('wolf', {
      idle: { frameWidth: 64, frameHeight: 72, frameCount: 2 },
      attack: { frameWidth: 128, frameHeight: 84, frameCount: 6 }
    })
    expect(getCharacter(game, 'knight')?.motions[0].sheet).toMatchObject({ frameWidth: 4, frameHeight: 4, frameCount: 4 })
    const slime = getCharacter(game, 'slime_lava')
    expect(slime?.summary).toBe('96×84 · 동작 1개 · 기준 팔레트 p.gpl')
    expect(slime?.motions[0].framesLabel).toBe('1 / 1')
    expect(slime?.motions[0].checks.every((c) => c.status === 'pass')).toBe(true)
    expect(getCharacter(game, 'wolf')?.motions.map((m) => [m.sheet.frameWidth, m.sheet.frameHeight, m.sheet.frameCount])).toEqual([
      [64, 72, 2], [128, 84, 6]
    ])
    expect(getCharacter(game, 'wolf')?.summary).toContain('동작별 크기 64×72 / 128×84')
    expect(listCharacters(game).characters.find((c) => c.name === 'slime_lava')?.thumb).toMatchObject({ frameWidth: 96, frameHeight: 84, frameCount: 1 })
  })

  it('does not inherit legacy game settings or guess a frame size when metadata is absent', () => {
    const dir = addAsset('slime_lava', { idle: { frameWidth: 96, frameHeight: 84, frameCount: 1 } })
    rmSync(join(dir, 'asset.json'))
    const settingsFile = join(game, '.workbench/settings.json')
    writeFileSync(settingsFile, JSON.stringify({ ...readSettings(game), frameWidth: 80, frameHeight: 64, frameCounts: { idle: 4 } }))
    const motion = getCharacter(game, 'slime_lava')?.motions[0]
    expect(motion?.sheet).toMatchObject({ frameWidth: 96, frameHeight: 84, frameCount: 1 })
    expect(motion?.expectedFrames).toBeNull()
    expect(motion?.checks.slice(0, 2).map((c) => c.status)).toEqual(['no_baseline', 'no_baseline'])
  })

  it('does not take the layout of another motion or an inherited object key', () => {
    const dir = addAsset('slime_lava', {
      idle: { frameWidth: 96, frameHeight: 84, frameCount: 2 },
      constructor: { frameWidth: 60, frameHeight: 40, frameCount: 1 }
    })
    writeFileSync(join(dir, 'asset.json'), JSON.stringify({ version: 1, motions: { idle: { frameWidth: 96, frameHeight: 84, frameCount: 2 } } }))
    const motion = getCharacter(game, 'slime_lava')?.motions.find((m) => m.name === 'constructor')
    expect(motion?.sheet).toMatchObject({ frameWidth: 60, frameHeight: 40, frameCount: 1 })
    expect(motion?.expectedFrames).toBeNull()
  })

  it.each(['{', '{"version":2,"motions":{}}', ...[0, -1, 1.5, '96', null].map((frameWidth) => JSON.stringify({
    version: 1, motions: { idle: { frameWidth, frameHeight: 84, frameCount: 1 } }
  }))])('reports malformed metadata without cropping the image: %s', (text) => {
    const dir = addAsset('slime_lava', { idle: { frameWidth: 96, frameHeight: 84, frameCount: 1 } })
    writeFileSync(join(dir, 'asset.json'), text)
    const motion = getCharacter(game, 'slime_lava')?.motions[0]
    expect(motion?.sheet).toMatchObject({ frameWidth: 96, frameHeight: 84, frameCount: 1 })
    expect(motion?.checks[0]).toMatchObject({ status: 'fail', detail: expect.stringContaining('프레임 정보를 읽을 수 없어') })
  })

  it('reads edited metadata instead of caching the old frame layout', () => {
    const dir = addAsset('wolf', { idle: { frameWidth: 96, frameHeight: 84, frameCount: 2 } })
    expect(getCharacter(game, 'wolf')?.motions[0].sheet.frameCount).toBe(2)
    writeFileSync(join(dir, 'asset.json'), JSON.stringify({ version: 1, motions: { idle: { frameWidth: 192, frameHeight: 84, frameCount: 1 } } }))
    expect(getCharacter(game, 'wolf')?.motions[0].sheet).toMatchObject({ frameWidth: 192, frameHeight: 84, frameCount: 1 })
  })
})

describe('normal maps beside motion PNGs', () => {
  const knight = (file: string): string => join(game, 'assets/characters/knight', file)
  /** Flat normal map (128, 128, 255) with the same silhouette as writePng. */
  function writeNormal(file: string, frames: number): void {
    const png = new PNG({ width: frames * 4, height: 4 })
    for (let i = 0; i < png.data.length; i += 4) png.data.set([128, 128, 255, 255], i)
    writeFileSync(file, PNG.sync.write(png))
  }

  it('without _n.png: no normal maps, no 노멀맵 row, no note', () => {
    expect(listCharacters(game).normalMaps).toBe(false)
    const walk = getCharacter(game, 'knight')?.motions[1]
    expect(walk?.light).toBeNull()
    expect(walk?.noNormalNote).toBeNull()
    expect(walk?.checks.map((c) => c.id)).toEqual(['size', 'frameCount', 'palette', 'transparency'])
  })

  it('pairs walk_n.png with walk.png: not a motion, a 노멀맵 row, a data URL from getCharacter only', () => {
    writeNormal(knight('walk_n.png'), 8)
    writePng(knight('walk_albedo.png'), 8, [48, 64, 80])
    expect(listCharacters(game).normalMaps).toBe(true)
    const motions = getCharacter(game, 'knight')?.motions ?? []
    expect(motions.map((m) => m.name)).toEqual(['idle', 'walk', 'attack'])
    const walk = motions[1]
    expect(walk.light?.normalFile).toBe('assets/characters/knight/walk_n.png')
    expect(walk.light?.normal.startsWith('data:image/png;base64,')).toBe(true)
    // A flat map on a filled 4×4 frame: every rim pixel is flat → 다시 확인, not a failure.
    expect(walk.checks.at(-1)).toMatchObject({ id: 'normal', status: 'warn' })
    expect(walk.autoBadge).toEqual({ text: '다시 확인', tier: 'review' })
    expect(walk.normalIssuePixels).toEqual([])
    expect(walk.noNormalNote).toBeNull()
    expect(motions[0].noNormalNote).toBe('idle_n.png가 없습니다.')
    expect(motions[0].light).toBeNull()
  })

  it('keeps a motion whose name ends in _n when no base PNG exists', () => {
    writePng(knight('turn_n.png'), 2, [48, 64, 80])
    expect(getCharacter(game, 'knight')?.motions.map((m) => m.name)).toContain('turn_n')
    expect(listCharacters(game).normalMaps).toBe(false)
  })

  it('compares names without case and fails a normal map of another size', () => {
    writeNormal(knight('Walk_N.png'), 4)
    const motions = getCharacter(game, 'knight')?.motions ?? []
    expect(motions.map((m) => m.name)).toEqual(['idle', 'walk', 'attack'])
    expect(motions[1].checks.at(-1)).toMatchObject({ status: 'fail', detail: '크기 다름 · 그림 32×4, 노멀맵 16×4' })
    expect(motions[1].autoBadge).toEqual({ text: '실패 1', tier: 'attention' })
  })

  it('keeps a motion whose _n.png cannot be decoded and fails its 노멀맵 row', () => {
    writeFileSync(knight('walk_n.png'), 'not a png')
    const walk = getCharacter(game, 'knight')?.motions.find((m) => m.name === 'walk')
    expect(walk?.checks.at(-1)).toMatchObject({ id: 'normal', status: 'fail', detail: '파일을 읽을 수 없음' })
    expect(walk?.light).toBeNull()
    expect(walk?.noNormalNote).toBeNull()
    expect(walk?.normalIssuePixels).toEqual([])
  })
})
