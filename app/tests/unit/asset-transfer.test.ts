import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAnimation } from '../../src/main/assets/animation'
import { asepriteAssetFile, openAssetInAseprite } from '../../src/main/assets/aseprite'
import { getCharacter, listCharacters } from '../../src/main/assets/scan'
import { registerMake, registeredCurrent } from '../../src/main/assets/transfer'
import { createTodo } from '../../src/main/todo'
import { defaultTargets } from '../../src/main/targets'
import { newSpec } from '../../src/shared/maker/spec'
import { ITEM_STEPS, PICTURE_STEPS } from '../../src/shared/maker/steps'
import { newManifest, newStatus } from './fixtures/maker/v3'
import { readSettings } from '../../src/main/workbench'
import { emptyAseprite } from '../fixtures/aseprite'

// 할 일 with the app's kinds of targets, as main/index.ts wires it (WP-2.1).
const { todoList } = createTodo(defaultTargets())

let game = ''
const char = 'test_hero'
const make = () => join(game, 'art/make', char)
const destination = () => join(game, 'assets/characters', char)

beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'wb-transfer-'))
  const spec = newSpec(char, { kind: 'template', template: 'human' }, new Date().toISOString(), [])
  if (!spec.ok) throw new Error('Invalid fixture')
  mkdirSync(join(make(), 'requests'), { recursive: true })
  mkdirSync(join(make(), '06-parts/layers'), { recursive: true })
  const bytes = JSON.stringify(spec.value)
  writeFileSync(join(make(), 'spec.json'), bytes)
  const manifest = JSON.stringify({ ...newManifest(), char, specSha256: createHash('sha256').update(bytes).digest('hex') })
  writeFileSync(join(make(), 'requests/manifest.json'), manifest)
  const status = newStatus()
  status.char = char
  status.manifestSha256 = createHash('sha256').update(manifest).digest('hex')
  for (const step of Object.values(status.steps)) step.state = 'done'
  status.steps['06-parts'].outputs = [{ file: '06-parts/recompose.png', label: '다시 합친 그림' }, { file: `06-parts/${char}.aseprite`, label: '작업 파일' }]
  writeFileSync(join(make(), 'status.json'), JSON.stringify(status))
  writeFileSync(join(make(), 'decisions.json'), JSON.stringify({ version: 1, char, decisions: [] }))
  writeFileSync(join(make(), '_display.json'), JSON.stringify({ name: '숲의 기사' }))
  const png = new PNG({ width: 80, height: 96 })
  png.data.fill(255)
  writeFileSync(join(make(), '06-parts/recompose.png'), PNG.sync.write(png))
  writeFileSync(join(make(), '06-parts/layers/head.png'), PNG.sync.write(png))
  writeFileSync(join(make(), '06-parts/rig.json'), '{"layers":"layers/head.png"}')
  writeFileSync(join(make(), `06-parts/${char}.aseprite`), 'layered source')
})
afterEach(() => rmSync(game, { recursive: true, force: true }))

describe('finished maker asset registration', () => {
  it('copies the layered source and rig, preserves production, and shows its own 80×96 frame', () => {
    const before = readFileSync(join(make(), 'status.json'))
    expect(registerMake(game, char)).toEqual({ ok: true })
    expect(readFileSync(join(make(), 'status.json'))).toEqual(before)
    expect(readFileSync(join(destination(), '06-parts/rig.json'), 'utf8')).toContain('layers/head.png')
    expect(existsSync(join(destination(), '06-parts/layers/head.png'))).toBe(true)
    expect(readSettings(game).characterDir).toBe('assets/characters')
    expect(listCharacters(game).characters[0]).toMatchObject({ name: char, displayName: '숲의 기사', kind: 'character' })
    const view = getCharacter(game, char)
    expect(view?.motions).toHaveLength(1)
    expect(view?.motions[0].sheet).toMatchObject({ frameWidth: 80, frameHeight: 96, frameCount: 1 })
    expect(view?.motions[0].name).toBe('기준그림')
    expect(asepriteAssetFile(game, char, 'registered')).toBe(join(destination(), `06-parts/${char}.aseprite`))
  })

  it('refuses unfinished or unhandled work without leaving partial assets', () => {
    const file = join(make(), 'status.json')
    const status = JSON.parse(readFileSync(file, 'utf8')) as ReturnType<typeof newStatus>
    status.steps['06-parts'].state = 'needs_review'
    writeFileSync(file, JSON.stringify(status))
    expect(registerMake(game, char)).toMatchObject({ ok: false })
    expect(existsSync(destination())).toBe(false)
    expect(readSettings(game).characterDir).toBeNull()
  })

  it('stores the production palette independently of the original maker folder', () => {
    const file = join(make(), 'spec.json')
    const spec = JSON.parse(readFileSync(file, 'utf8')) as { criteria: { palette: { file: string | null; colors: string[] } } }
    spec.criteria.palette = { file: null, colors: ['#ffffff', '#000000'] }
    const bytes = JSON.stringify(spec)
    writeFileSync(file, bytes)
    const manifest = JSON.stringify({ ...newManifest(), char, specSha256: createHash('sha256').update(bytes).digest('hex') })
    writeFileSync(join(make(), 'requests/manifest.json'), manifest)
    const status = JSON.parse(readFileSync(join(make(), 'status.json'), 'utf8')) as ReturnType<typeof newStatus>
    status.manifestSha256 = createHash('sha256').update(manifest).digest('hex')
    writeFileSync(join(make(), 'status.json'), JSON.stringify(status))
    expect(registerMake(game, char)).toEqual({ ok: true })
    rmSync(make(), { recursive: true })
    expect(getCharacter(game, char)).toMatchObject({ paletteSource: 'production', paletteSwatches: ['#ffffff', '#000000'] })
  })

  it('never overwrites an existing registration', () => {
    expect(registerMake(game, char).ok).toBe(true)
    writeFileSync(join(destination(), '기준그림.png'), 'user edited file')
    expect(registerMake(game, char)).toMatchObject({ ok: false, message: expect.stringContaining('이미') })
    expect(readFileSync(join(destination(), '기준그림.png'), 'utf8')).toBe('user edited file')
  })

  describe('the task to put rebuilt parts into the game', () => {
    const tasks = () => todoList('game', game, '/repo', () => null, new Date().toISOString()).items
    const rebuildTask = { title: '숲의 기사', group: 'review', task: '다시 만든 결과를 게임에 반영하세요(게임에 넣기)' }

    it('does not appear when only the registered copy was edited', () => {
      expect(registerMake(game, char).ok).toBe(true)
      writeFileSync(join(destination(), `06-parts/${char}.aseprite`), 'touched in Aseprite')
      expect(tasks()).toEqual([])
    })

    it('appears after a rebuild and clears when registration records the new parts', () => {
      expect(registerMake(game, char).ok).toBe(true)
      const rebuilt = '{"arms":"swapped"}'
      writeFileSync(join(make(), '06-parts/rig.json'), rebuilt)
      expect(tasks()).toMatchObject([rebuildTask])
      // A retry may find that the files were already copied but the record was not yet saved.
      writeFileSync(join(destination(), '06-parts/rig.json'), rebuilt)
      expect(registerMake(game, char)).toEqual({ ok: true })
      expect(tasks()).toEqual([])
    })

    it('compares the registered folder for a legacy record without hashes', () => {
      expect(registerMake(game, char).ok).toBe(true)
      writeFileSync(join(make(), 'registered.json'), JSON.stringify({ version: 1, asset: char, dir: `assets/characters/${char}`, at: 'x' }))
      expect(tasks()).toEqual([])
      writeFileSync(join(destination(), `06-parts/${char}.aseprite`), 'touched in Aseprite')
      expect(tasks()).toMatchObject([rebuildTask])
    })
  })

  it('puts parts made again into the asset it registered, keeping its motions, and never over a hand edit', () => {
    expect(registerMake(game, char).ok).toBe(true)
    writeFileSync(join(destination(), 'attack.png'), 'made motion')
    const manifest = readFileSync(join(destination(), 'asset.json'))
    expect(registeredCurrent(game, char, '06-parts')).toBe(true)
    writeFileSync(join(make(), '06-parts/rig.json'), '{"layers":"layers/head.png","arms":"swapped"}')
    expect(registeredCurrent(game, char, '06-parts')).toBe(false)
    expect(registerMake(game, char)).toEqual({ ok: true })
    expect(readFileSync(join(destination(), '06-parts/rig.json'), 'utf8')).toContain('swapped')
    expect([readFileSync(join(destination(), 'attack.png'), 'utf8'), readFileSync(join(destination(), 'asset.json'))]).toEqual(['made motion', manifest])
    expect(registeredCurrent(game, char, '06-parts')).toBe(true)
    expect(readdirSync(destination()).filter((f) => f.startsWith('.'))).toEqual([])
    // the game's copy hand-edited after that: the next made parts do not go over it
    writeFileSync(join(destination(), `06-parts/${char}.aseprite`), 'touched in Aseprite')
    writeFileSync(join(make(), '06-parts/rig.json'), '{"again":true}')
    expect(registerMake(game, char)).toMatchObject({ ok: false, message: expect.stringContaining('손질') })
    expect(readFileSync(join(destination(), `06-parts/${char}.aseprite`), 'utf8')).toBe('touched in Aseprite')
  })

  it('puts new parts into an older registration only while it equals one of the made results', () => {
    expect(registerMake(game, char).ok).toBe(true)
    writeFileSync(join(make(), 'registered.json'), JSON.stringify({ version: 1, asset: char, dir: 'assets/characters/' + char, at: 'x' }))
    mkdirSync(join(make(), '06-parts/_attempt-1/layers'), { recursive: true })
    for (const f of ['recompose.png', 'rig.json', `${char}.aseprite`, 'layers/head.png']) writeFileSync(join(make(), '06-parts/_attempt-1', f), readFileSync(join(make(), '06-parts', f)))
    writeFileSync(join(make(), '06-parts/rig.json'), '{"arms":"swapped"}')
    expect(registerMake(game, char)).toEqual({ ok: true })
    expect(readFileSync(join(destination(), '06-parts/rig.json'), 'utf8')).toContain('swapped')
    const png = new PNG({ width: 80, height: 96 })
    writeFileSync(join(make(), '06-parts/recompose.png'), PNG.sync.write(png))   // a different 기준 그림
    expect(registerMake(game, char)).toMatchObject({ ok: false, message: expect.stringContaining('기준 그림') })
  })

  it('preserves explicit animation dimensions and frame counts when supplied', () => {
    const status = newStatus()
    const file = join(make(), 'status.json')
    const completed = JSON.parse(readFileSync(file, 'utf8')) as typeof status
    completed.steps['06-parts'].outputs.push({ file: 'walk.png', label: '걷기' })
    writeFileSync(file, JSON.stringify(completed))
    writeFileSync(join(make(), 'walk.png'), PNG.sync.write(new PNG({ width: 240, height: 96 })))
    writeFileSync(join(make(), 'asset.json'), JSON.stringify({ version: 1, motions: { walk: { frameWidth: 80, frameHeight: 96, frameCount: 3 } } }))
    expect(registerMake(game, char).ok).toBe(true)
    expect(getCharacter(game, char)?.motions.find((motion) => motion.name === 'walk')?.sheet).toMatchObject({ frameWidth: 80, frameHeight: 96, frameCount: 3 })
  })

  it('registers an item with its metadata and keeps its kind after production is removed', () => {
    const result = newSpec(char, { kind: 'item', item: { size: 32, held: false } }, new Date().toISOString(), [])
    if (!result.ok) throw new Error('Invalid item fixture')
    const bytes = JSON.stringify(result.value)
    writeFileSync(join(make(), 'spec.json'), bytes)
    const manifest = JSON.stringify({ ...newManifest(), specSha256: createHash('sha256').update(bytes).digest('hex'), steps: ITEM_STEPS.map((s) => ({ id: s.id, gate: s.gate !== null, file: s.file, outDir: s.outDir })) })
    writeFileSync(join(make(), 'requests/manifest.json'), manifest)
    const status = newStatus()
    status.char = char
    status.manifestSha256 = createHash('sha256').update(manifest).digest('hex')
    status.steps = Object.fromEntries(ITEM_STEPS.map((s) => [s.id, { ...structuredClone(status.steps['04-touch']), state: 'done' }]))
    status.steps['05-item'].outputs = [{ file: `${char}.png`, label: '아이콘' }, { file: 'item.json', label: '아이템 정보' }, { file: `${char}.aseprite`, label: '편집본' }]
    writeFileSync(join(make(), 'status.json'), JSON.stringify(status))
    writeFileSync(join(make(), `${char}.png`), PNG.sync.write(new PNG({ width: 32, height: 32 })))
    writeFileSync(join(make(), 'item.json'), JSON.stringify({ size: 32, grip: null }))
    writeFileSync(join(make(), `${char}.aseprite`), emptyAseprite())
    expect(registerMake(game, char)).toEqual({ ok: true })
    expect(existsSync(join(destination(), 'item.json'))).toBe(true)
    rmSync(make(), { recursive: true })
    expect(listCharacters(game).characters[0]).toMatchObject({ name: char, displayName: '숲의 기사', kind: 'item' })
    expect(getCharacter(game, char)?.motions[0].sheet).toMatchObject({ frameWidth: 32, frameHeight: 32, frameCount: 1 })
  })

  it('registers a character without parts from its confirmed pixel picture, and it takes animation requests', () => {
    const result = newSpec(char, { kind: 'template', template: 'human' }, new Date().toISOString(), [])
    if (!result.ok) throw new Error('Invalid fixture')
    const bytes = JSON.stringify({ ...result.value, parts: false })
    writeFileSync(join(make(), 'spec.json'), bytes)
    const manifest = JSON.stringify({ ...newManifest(), char, specSha256: createHash('sha256').update(bytes).digest('hex'), steps: PICTURE_STEPS.map((s) => ({ id: s.id, gate: s.gate !== null, file: s.file, outDir: s.outDir })) })
    writeFileSync(join(make(), 'requests/manifest.json'), manifest)
    const status = newStatus()
    status.char = char
    status.manifestSha256 = createHash('sha256').update(manifest).digest('hex')
    status.steps = Object.fromEntries(PICTURE_STEPS.map((s) => [s.id, { ...structuredClone(status.steps['04-touch']), state: 'done' }]))
    status.steps['04-touch'].outputs = [{ file: '04-touch/base.png', label: '기준 그림' }, { file: '04-touch/base.aseprite', label: '작업 파일' }]
    writeFileSync(join(make(), 'status.json'), JSON.stringify(status))
    rmSync(join(make(), '06-parts'), { recursive: true })
    mkdirSync(join(make(), '04-touch/review'), { recursive: true })
    mkdirSync(join(make(), '04-touch/_attempt-1'), { recursive: true })
    const png = new PNG({ width: 48, height: 64 })
    png.data.set([40, 50, 60, 255], 0)
    writeFileSync(join(make(), '04-touch/base.png'), PNG.sync.write(png))
    writeFileSync(join(make(), '04-touch/base.aseprite'), 'touched source')
    writeFileSync(join(make(), '04-touch/review/base-4x-dark.png'), PNG.sync.write(png))
    writeFileSync(join(make(), '04-touch/_attempt-1/base.aseprite'), 'older attempt')
    expect(registerMake(game, char)).toEqual({ ok: true })
    expect(readFileSync(join(destination(), '기준그림.png'))).toEqual(readFileSync(join(make(), '04-touch/base.png')))
    expect(existsSync(join(destination(), '04-touch/review'))).toBe(false)
    expect(existsSync(join(destination(), '04-touch/_attempt-1'))).toBe(false)
    const view = getCharacter(game, char)
    expect(view).toMatchObject({ kind: 'character', displayName: '숲의 기사' })
    expect(view?.motions.map((m) => [m.name, m.sheet.frameWidth, m.sheet.frameHeight])).toEqual([['기준그림', 48, 64]])
    expect(asepriteAssetFile(game, char, 'registered')).toBe(join(destination(), '04-touch/base.aseprite'))
    const request = createAnimation(game, char, { motion: 'walk', sourceMotion: '기준그림', sourceFrame: 0, frameCount: 4, durationMs: 100,
      loop: true, route: 'sheet', direction: '오른쪽', brief: '제자리 걷기' })
    expect(request).toMatchObject({ ok: true })
  })

  it('rolls back staging when a production layer is a symlink', () => {
    const external = join(game, 'external.png')
    writeFileSync(external, 'untouched')
    symlinkSync(external, join(make(), '06-parts/layers/linked.png'))
    expect(registerMake(game, char).ok).toBe(false)
    expect(existsSync(destination())).toBe(false)
    expect(readdirSync(join(game, 'assets/characters'))).toEqual([])
    expect(readFileSync(external, 'utf8')).toBe('untouched')
  })

  it('refuses an external registration folder before creating anything in it', () => {
    const external = mkdtempSync(join(tmpdir(), 'wb-transfer-external-'))
    try {
      symlinkSync(external, join(game, 'assets'))
      expect(registerMake(game, char).ok).toBe(false)
      expect(readdirSync(external)).toEqual([])
    } finally {
      rmSync(external, { recursive: true, force: true })
    }
  })
})

describe('opening in Aseprite', () => {
  it('has no Aseprite target before the draft produces its first picture', () => {
    rmSync(join(make(), 'status.json'))
    rmSync(join(make(), '06-parts'), { recursive: true })
    expect(() => asepriteAssetFile(game, char, 'maker')).toThrow('아직 열 수 있는')
  })

  it('opens the latest layered maker file through the launcher', async () => {
    const launch = vi.fn(async () => {})
    expect(await openAssetInAseprite(game, char, 'maker', undefined, launch)).toEqual({ ok: true })
    expect(launch).toHaveBeenCalledWith(join(make(), `06-parts/${char}.aseprite`))
  })

  it('opens the latest result instead of an earlier Aseprite drawing', () => {
    rmSync(join(make(), `06-parts/${char}.aseprite`))
    mkdirSync(join(make(), '04-touch'))
    writeFileSync(join(make(), '04-touch/base.aseprite'), 'older source')
    expect(asepriteAssetFile(game, char, 'maker')).toBe(join(make(), '06-parts/recompose.png'))
  })

  it('falls back to the selected registered PNG and reports launch failures', async () => {
    mkdirSync(destination(), { recursive: true })
    writeFileSync(join(destination(), 'walk.png'), 'png')
    expect(asepriteAssetFile(game, char, 'registered', 'walk')).toBe(join(destination(), 'walk.png'))
    expect(await openAssetInAseprite(game, char, 'registered', 'walk', async () => { throw new Error('Aseprite 실행 실패') })).toEqual({ ok: false, message: 'Aseprite 실행 실패' })
  })

  it('rejects missing assets and traversal without launching anything', async () => {
    const launch = vi.fn(async () => {})
    for (const source of ['maker', 'registered'] as const) {
      expect((await openAssetInAseprite(game, '../outside', source, undefined, launch)).ok).toBe(false)
    }
    expect(registerMake(game, '../outside').ok).toBe(false)
    expect(launch).not.toHaveBeenCalled()
  })
})
