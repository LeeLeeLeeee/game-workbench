// File MakeStore round trip in a temp game folder (architecture §4-1).
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMakeStore } from '../../src/main/maker/store'
import { changeSkeleton, getMake, previewRequests, saveOptions, sendToAgent, type MakeStore } from '../../src/main/maker/usecases'
import { readSettings, writeSettings } from '../../src/main/workbench'
import { emptyDecisions, sketchPath, type CharacterSpecFile, type StatusFile } from '../../src/shared/maker/files'
import { appendDecision } from '../../src/shared/maker/job'
import { sideOf } from '../../src/shared/maker/spec'
import { referencePixels } from '../../src/shared/maker/stickFigure'
import { generateSkeleton } from '../../src/shared/maker/templates'
import { scaleHeight } from '../../src/shared/maker/skeleton3d'
import { newStatus } from './fixtures/maker/v3'

const hook = vi.hoisted(() => ({ beforeRename: undefined as ((file: string) => void) | undefined }))
vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>()
  return { ...fs, renameSync(from: string, to: string) {
    hook.beforeRename?.(to)
    fs.renameSync(from, to)
  } }
})

const FIXTURE = join(__dirname, 'fixtures', 'maker', 'goblin_sword')
const CHAR = 'goblin_sword'

let game = ''
let store: MakeStore
const dir = () => join(game, 'art', 'make', CHAR)
const fixture = <T>(name: string): T => JSON.parse(readFileSync(join(FIXTURE, name), 'utf8')) as T

beforeEach(() => {
  game = mkdtempSync(join(tmpdir(), 'wb-make-'))
  store = createMakeStore(game)
})

afterEach(() => {
  hook.beforeRename = undefined
  rmSync(game, { recursive: true, force: true })
})

describe('file MakeStore', () => {
  it.each(['missing style', 'manifest write', 'external edit'])('keeps request files when changing the skeleton fails during %s', (failure) => {
    const now = '2026-11-03T05:10:00.000Z'
    const spec = fixture<CharacterSpecFile>('spec.json')
    spec.criteria.palette.file = null
    spec.styleRef = 'reference'
    const art = new PNG({ width: 2, height: 2 })
    art.data.set([22, 50, 91, 255])
    const image = PNG.sync.write(art)
    store.listStyleRefs = () => [{ name: 'reference', title: 'Reference', kind: 'character' }]
    store.readStyleRef = () => 'data:image/png;base64,' + image.toString('base64')
    store.writeSpec(CHAR, spec)
    expect(sendToAgent(store, CHAR, now)).toEqual({ ok: true })
    writeFileSync(join(dir(), 'status.json'), JSON.stringify(newStatus('05-joints')))
    const files = ['spec.json', 'skeleton.json', 'skeleton-ref.png', 'style-ref.png', 'decisions.json',
      ...readdirSync(join(dir(), 'requests')).map(file => 'requests/' + file)]
    const snapshot = () => files.map(file => readFileSync(join(dir(), file)))
    const previous = snapshot()
    const manual = Buffer.from('manually edited reference')
    if (failure === 'missing style') store.readStyleRef = () => null
    else hook.beforeRename = (to) => {
      if (to !== join(dir(), 'requests/manifest.json')) return
      hook.beforeRename = undefined
      if (failure === 'external edit') writeFileSync(join(dir(), 'skeleton-ref.png'), manual)
      throw new Error('could not replace manifest')
    }
    const scaled = scaleHeight(spec.skeleton, 60 / 56)
    if (!scaled.ok) throw new Error('could not scale skeleton')
    const skeleton = scaled.value
    expect(changeSkeleton(store, CHAR, skeleton, '뼈대 시험', now)).toMatchObject({ ok: false })
    if (failure === 'external edit') previous[files.indexOf('skeleton-ref.png')] = manual
    expect(snapshot()).toEqual(previous)
  })
  it('persists the drawing by its content, reopens it, and marks saved requests stale after a change or removal', () => {
    const now = '2026-11-03T05:10:00.000Z'
    mkdirSync(join(game, 'palettes'))
    copyFileSync(join(__dirname, '..', '..', '..', 'examples', 'part-lab', 'palettes', 'gob_sword.gpl'), join(game, 'palettes', 'gob_sword.gpl'))
    store.writeSpec(CHAR, fixture<CharacterSpecFile>('spec.json'))
    expect(sendToAgent(store, CHAR, now).ok).toBe(true)

    const png = new PNG({ width: 2, height: 2 })
    png.data.set([22, 50, 91, 255])
    const bytes = PNG.sync.write(png)
    const digest = createHash('sha256').update(bytes).digest('hex')
    const image = 'data:image/png;base64,' + bytes.toString('base64')
    expect(saveOptions(store, CHAR, { sketch: image }).ok).toBe(true)
    const reopened = createMakeStore(game)
    expect(reopened.readSpec(CHAR)).toHaveProperty('sketchSha256', digest)
    expect(reopened.readImage(CHAR, sketchPath(digest))).toBe(image)
    expect(readdirSync(join(dir(), '.sketch'))).toEqual([digest + '.png'])
    expect(getMake(store, CHAR, now)?.stale).toBe(true)
    expect(saveOptions(store, CHAR, {}).ok).toBe(true)
    expect(reopened.readSpec(CHAR)).toHaveProperty('sketchSha256', digest)
    expect(previewRequests(reopened, CHAR)?.sketchImage).toBe(image)
    const originalManifest = readFileSync(join(dir(), 'requests/manifest.json'))
    const source = join(dir(), sketchPath(digest))
    png.data[0] = 44
    writeFileSync(source, PNG.sync.write(png))
    expect(reopened.readImage(CHAR, sketchPath(digest))).toBeNull()
    expect(sendToAgent(store, CHAR, now)).toMatchObject({ ok: false, problems: [{ field: 'sketch' }] })
    expect(readFileSync(join(dir(), 'requests/manifest.json'))).toEqual(originalManifest)
    expect(existsSync(join(dir(), 'sketch-ref.png'))).toBe(false)

    writeFileSync(source, bytes)
    expect(sendToAgent(store, CHAR, now).ok).toBe(true)
    expect(reopened.readManifest(CHAR)?.sketchRefSha256).toBe(digest)
    expect(readFileSync(join(dir(), 'sketch-ref.png'))).toEqual(bytes)
    expect(getMake(store, CHAR, now)?.stale).toBe(false)
    expect(saveOptions(store, CHAR, { sketch: null }).ok).toBe(true)
    expect(reopened.readSpec(CHAR)).not.toHaveProperty('sketchSha256')
    expect(getMake(store, CHAR, now)?.stale).toBe(true)
    expect(existsSync(join(dir(), 'sketch-ref.png'))).toBe(true)
    expect(sendToAgent(store, CHAR, now).ok).toBe(true)
    expect(reopened.readManifest(CHAR)).not.toHaveProperty('sketchRefSha256')
    expect(existsSync(join(dir(), 'sketch-ref.png'))).toBe(false)
  })

  it.each([
    ['clear', '01-design.md'], ['replace', '01-design.md'],
    ['clear', 'manifest.json'], ['replace', 'manifest.json']
  ])('keeps the previous attachment when saving to %s the sketch fails at %s', (edit, blocked) => {
    const now = '2026-11-03T05:10:00.000Z'
    const spec = fixture<CharacterSpecFile>('spec.json')
    spec.criteria.palette.file = null
    store.writeSpec(CHAR, spec)
    const png = new PNG({ width: 1, height: 1 })
    png.data.set([22, 50, 91, 255])
    const bytes = PNG.sync.write(png)
    const dataUrl = (image: Buffer) => 'data:image/png;base64,' + image.toString('base64')
    expect(saveOptions(store, CHAR, { sketch: dataUrl(bytes) }).ok).toBe(true)
    expect(sendToAgent(store, CHAR, now).ok).toBe(true)
    const previous = store.readManifest(CHAR)

    png.data[0] = 44
    const replacement = PNG.sync.write(png)
    expect(saveOptions(store, CHAR, { sketch: edit === 'clear' ? null : dataUrl(replacement) }).ok).toBe(true)
    const file = join(dir(), 'requests', blocked)
    renameSync(file, `${file}.previous`)
    mkdirSync(file)
    expect(sendToAgent(store, CHAR, now).ok).toBe(false)
    rmSync(file, { recursive: true })
    renameSync(`${file}.previous`, file)

    expect(store.readManifest(CHAR)).toEqual(previous)
    expect(store.readSketch(CHAR)).toEqual(bytes)
    expect(sendToAgent(store, CHAR, now).ok).toBe(true)
    expect(store.readSketch(CHAR)).toEqual(edit === 'clear' ? null : replacement)
    expect(readdirSync(dir()).filter((name) => name.startsWith('sketch-ref.png.'))).toEqual([])
  })

  it('refuses invalid, oversized or blank drawings and locks a started character', () => {
    const spec = fixture<CharacterSpecFile>('spec.json')
    store.writeSpec(CHAR, spec)
    const asPng = (bytes: Buffer) => 'data:image/png;base64,' + bytes.toString('base64')
    const wide = new PNG({ width: 513, height: 1 })
    wide.data.fill(255)
    for (const sketch of ['data:image/jpeg;base64,abcd', asPng(Buffer.from('bad png')), asPng(Buffer.alloc(1024 * 1024 + 1)),
      asPng(PNG.sync.write(wide)), asPng(PNG.sync.write(new PNG({ width: 1, height: 1 })))]) {
      expect(saveOptions(store, CHAR, { sketch }).ok).toBe(false)
    }
    expect(existsSync(join(dir(), '.sketch'))).toBe(false)
    const item = { ...spec, kind: 'item' as const, item: { size: 16 as const, held: false } }
    store.writeSpec(CHAR, item)
    expect(saveOptions(store, CHAR, { sketch: null }).ok).toBe(false)
    store.writeSpec(CHAR, spec)
    copyFileSync(join(FIXTURE, 'status.01-pick.json'), join(dir(), 'status.json'))
    expect(saveOptions(store, CHAR, { sketch: null }).ok).toBe(false)
  })

  it('shows only the verified, published sketch beside the 04 result', () => {
    const now = '2026-11-03T06:00:00.000Z'
    const spec = fixture<CharacterSpecFile>('spec.json')
    spec.criteria.palette.file = null
    store.writeSpec(CHAR, spec)
    const png = new PNG({ width: 1, height: 1 })
    png.data.set([22, 50, 91, 255])
    const bytes = PNG.sync.write(png)
    const image = 'data:image/png;base64,' + bytes.toString('base64')
    expect(saveOptions(store, CHAR, { sketch: image }).ok).toBe(true)
    expect(sendToAgent(store, CHAR, now).ok).toBe(true)
    expect(getMake(store, CHAR, now)?.touchReview).toBeNull()

    rmSync(join(dir(), '.sketch'), { recursive: true })
    const status = fixture<StatusFile>('status.gate1.json')
    status.manifestSha256 = createHash('sha256').update(readFileSync(join(dir(), 'requests/manifest.json'))).digest('hex')
    writeFileSync(join(dir(), 'status.json'), JSON.stringify(status))
    expect(getMake(store, CHAR, now)?.touchReview?.sketchImage).toBe(image)

    const snapshot = join(dir(), 'sketch-ref.png')
    writeFileSync(snapshot, 'changed')
    expect(getMake(store, CHAR, now)?.touchReview).not.toHaveProperty('sketchImage')
    expect(previewRequests(store, CHAR)?.problems).toEqual([
      expect.objectContaining({ field: 'sketch', message: expect.stringContaining('sketchRefSha256') })
    ])
    rmSync(snapshot)
    expect(getMake(store, CHAR, now)?.touchReview).not.toHaveProperty('sketchImage')
  })

  it('reads JSON only within the real character folder, including symlink checks', () => {
    mkdirSync(join(dir(), '05-joints'), { recursive: true })
    const fit = { pivots: { head: [12, 8] } }
    writeFileSync(join(dir(), '05-joints/fit.json'), JSON.stringify(fit))
    writeFileSync(join(game, 'outside.json'), '{"secret":true}')
    symlinkSync(join(game, 'outside.json'), join(dir(), 'linked.json'))
    symlinkSync(game, join(dir(), 'linked-dir'))
    writeFileSync(join(dir(), 'broken.json'), '{')
    expect(store.readJson(CHAR, '05-joints/fit.json')).toEqual(fit)
    for (const file of ['../../outside.json', join(game, 'outside.json'), 'linked.json', 'linked-dir/outside.json', 'broken.json', 'missing.json', 'spec.png']) {
      expect(store.readJson(CHAR, file)).toBeNull()
    }
    expect(readdirSync(join(dir(), '05-joints'))).toEqual(['fit.json'])
  })

  it('reads nothing before anything is written', () => {
    expect([store.listChars(), store.readSpec(CHAR), store.readStatus(CHAR), store.readManifest(CHAR), store.listPresets()]).toEqual([
      [],
      null,
      null,
      null,
      []
    ])
    expect(store.readDecisions(CHAR)).toEqual(emptyDecisions(CHAR))
  })

  it('writes spec.json byte for byte as the fixture and fingerprints it', () => {
    store.writeSpec(CHAR, fixture<CharacterSpecFile>('spec.json'))
    expect(readFileSync(join(dir(), 'spec.json'), 'utf8')).toBe(readFileSync(join(FIXTURE, 'spec.json'), 'utf8'))
    expect(store.readSpec(CHAR)).toEqual(fixture('spec.json'))
    expect(store.specSha256(CHAR)).toBe(fixture<{ specSha256: string }>('requests/manifest.json').specSha256)
  })

  it('sends the fixture requests and a reference picture at the main sprite scale, without status.json or 8-direction files', () => {
    store.writeSpec(CHAR, fixture<CharacterSpecFile>('spec.json'))
    // The spec's 팔레트 파일 must be readable in the game folder, or sending is refused.
    expect(sendToAgent(store, CHAR, '2026-11-03T05:10:00.000Z').ok).toBe(false)
    mkdirSync(join(game, 'palettes'))
    copyFileSync(join(__dirname, '..', '..', '..', 'examples', 'part-lab', 'palettes', 'gob_sword.gpl'), join(game, 'palettes', 'gob_sword.gpl'))
    expect(sendToAgent(store, CHAR, '2026-11-03T05:10:00.000Z')).toEqual({ ok: true })
    expect(readdirSync(dir()).sort()).toEqual(['decisions.json', 'requests', 'skeleton-ref.png', 'skeleton.json', 'spec.json'])
    expect(readFileSync(join(dir(), 'skeleton.json'), 'utf8')).toBe(readFileSync(join(FIXTURE, 'skeleton.json'), 'utf8'))
    for (const file of ['01-design.md', '02-pixel.md', '03-clean.md', '04-touch.md', '05-joints.md', '06-parts.md', 'manifest.json']) {
      if (file !== 'manifest.json') expect(readFileSync(join(dir(), 'requests', file), 'utf8')).toBe(readFileSync(join(FIXTURE, 'requests', file), 'utf8'))
    }
    expect(readdirSync(join(dir(), 'requests')).sort()).toEqual(['01-design.md', '02-pixel.md', '03-clean.md', '04-touch.md', '05-joints.md', '06-parts.md', 'manifest.json'])
    expect(store.readManifest(CHAR)?.steps.map((s) => s.id)).toEqual(['01-design', '02-pixel', '03-clean', '04-touch', '05-joints', '06-parts'])
    // 84×72 at 14×: the frame's scale on the 1536×1024 canvas (the 01 prompt's first line).
    const S = 14
    const png = PNG.sync.read(readFileSync(join(dir(), 'skeleton-ref.png')))
    const [w, h] = fixture<{ canvas: [number, number] }>('skeleton.json').canvas
    expect([png.width, png.height]).toEqual([w * S, h * S])
    // The root (pelvis) joint is red, its whole block.
    const [[x, y]] = fixture<{ bones: { pivot: [number, number] }[] }>('skeleton.json').bones.map((b) => b.pivot)
    const at = (px: number, py: number) => [...png.data.subarray((py * png.width + px) * 4, (py * png.width + px) * 4 + 4)]
    // Far flesh is the darker grey, near flesh the lighter one, bones dark.
    const pixels = referencePixels(sideOf(fixture<CharacterSpecFile>('spec.json'))).pixels
    const first = (tone: string) => pixels.find((p) => p.tone === tone)!
    const tones = ['flesh_far', 'flesh_near', 'bone_far'].map((t) => at(first(t).x * S, first(t).y * S))
    expect([at(x * S, y * S), at(x * S + S - 1, y * S + S - 1), ...tones, at(0, 0)]).toEqual([
      [208, 32, 32, 255],
      [208, 32, 32, 255],
      [140, 140, 140, 255],
      [200, 200, 200, 255],
      [32, 32, 32, 255],
      [255, 255, 255, 255]
    ])
  })

  it('copies the 그림체 참고 asset\'s confirmed picture to style-ref.png, and removes it once the reference is cleared', () => {
    mkdirSync(join(game, 'palettes'))
    copyFileSync(join(__dirname, '..', '..', '..', 'examples', 'part-lab', 'palettes', 'gob_sword.gpl'), join(game, 'palettes', 'gob_sword.gpl'))
    writeSettings(game, { ...readSettings(game), characterDir: 'assets/characters' })
    const knight = join(game, 'assets', 'characters', 'old_knight')
    mkdirSync(knight, { recursive: true })
    const picture = PNG.sync.write(new PNG({ width: 4, height: 6 }))
    writeFileSync(join(knight, '기준그림.png'), picture)
    writeFileSync(join(knight, 'walk.png'), PNG.sync.write(new PNG({ width: 8, height: 6 })))
    mkdirSync(join(game, 'assets', 'characters', 'no_picture'))
    expect(store.listStyleRefs()).toEqual([{ name: 'old_knight', title: 'old_knight', kind: 'character' }])
    store.writeSpec(CHAR, fixture<CharacterSpecFile>('spec.json'))
    expect(saveOptions(store, CHAR, { styleRef: 'no_picture' }).ok).toBe(false)
    expect(saveOptions(store, CHAR, { styleRef: 'old_knight', parts: false })).toEqual({ ok: true })
    expect(sendToAgent(store, CHAR, '2026-11-03T05:10:00.000Z')).toEqual({ ok: true })
    expect(readFileSync(join(dir(), 'style-ref.png'))).toEqual(picture)
    expect(readFileSync(join(dir(), 'requests', '01-design.md'), 'utf8')).toContain('STYLE REFERENCE: style-ref.png')
    expect(store.readManifest(CHAR)?.steps.map((s) => s.id)).toEqual(['01-design', '02-pixel', '03-clean', '04-touch'])
    // Saving again with the reference cleared leaves no stale picture for gen.sh to attach.
    expect(saveOptions(store, CHAR, { styleRef: null })).toEqual({ ok: true })
    expect(sendToAgent(store, CHAR, '2026-11-03T05:10:00.000Z')).toEqual({ ok: true })
    expect(existsSync(join(dir(), 'style-ref.png'))).toBe(false)
    // A registered asset that lost its picture blocks 요청 저장 with a problem the view shows.
    expect(saveOptions(store, CHAR, { styleRef: 'old_knight' })).toEqual({ ok: true })
    rmSync(join(knight, '기준그림.png'))
    rmSync(join(knight, 'walk.png'))
    expect(sendToAgent(store, CHAR, '2026-11-03T05:10:00.000Z').ok).toBe(false)
    expect(getMake(store, CHAR, '2026-11-03T05:10:00.000Z')?.sendProblems.map((p) => p.field)).toEqual(['styleRef'])
  })

  it('lists files and reads a diagnosis inside the character folder only, cut to the length asked', () => {
    mkdirSync(join(dir(), '02-pixel', 'review'), { recursive: true })
    writeFileSync(join(dir(), '02-pixel', 'pixel.png'), 'png')
    writeFileSync(join(dir(), '02-pixel', 'diagnosis.md'), '# 진단\n키가 작습니다.')
    writeFileSync(join(game, 'art', 'make', 'outside.md'), 'secret')
    symlinkSync(join(game, 'art', 'make', 'outside.md'), join(dir(), 'linked.md'))
    expect(store.listFiles(CHAR, '02-pixel')).toEqual(['02-pixel/diagnosis.md', '02-pixel/pixel.png'])
    expect(store.listFiles(CHAR, 'missing')).toEqual([])
    expect(store.listFiles(CHAR, '..')).toEqual([])
    expect(store.readText(CHAR, '02-pixel/diagnosis.md', 100)).toEqual({ text: '# 진단\n키가 작습니다.', truncated: false })
    expect(store.readText(CHAR, '02-pixel/diagnosis.md', 4)).toEqual({ text: '# 진단', truncated: true })
    for (const file of ['linked.md', '../outside.md', '02-pixel/pixel.png', '02-pixel/missing.md']) expect(store.readText(CHAR, file, 100)).toBeNull()
  })

  it('reads the agent status and refuses a newer format', () => {
    mkdirSync(dir(), { recursive: true })
    copyFileSync(join(FIXTURE, 'status.gate1.json'), join(dir(), 'status.json'))
    expect(store.readStatus(CHAR)).toEqual(fixture('status.gate1.json'))
    writeFileSync(join(dir(), 'status.json'), JSON.stringify({ ...fixture('status.gate1.json'), version: 2 }))
    expect(() => store.readStatus(CHAR)).toThrow('status.json: 이 앱보다 새 형식입니다.')
    writeFileSync(join(dir(), 'status.json'), '{')
    expect(() => store.readStatus(CHAR)).toThrow('status.json: JSON으로 읽을 수 없습니다.')
  })

  it('round-trips decisions and presets, and lists only character folders', () => {
    const decisions = appendDecision(emptyDecisions(CHAR), { step: '04-touch', kind: 'confirm', reason: null, choice: null, at: 'now' })
    store.writeDecisions(CHAR, decisions)
    expect(store.readDecisions(CHAR)).toEqual(decisions)
    store.writePreset({ version: 1, name: 'b_one', label: 'B', skeleton: generateSkeleton('human') })
    store.writePreset({ version: 1, name: 'a_one', label: 'A', skeleton: generateSkeleton('giant') })
    writeFileSync(join(game, 'art', 'make', '_presets', 'broken.json'), '{')
    expect(store.listPresets().map((p) => p.name)).toEqual(['a_one', 'b_one'])
    // A broken skeleton of the right shape is still listed: its card shows why (§3-10).
    store.writePreset({ version: 1, name: 'c_one', label: 'C', skeleton: { ...generateSkeleton('human'), bones: [] } })
    expect(store.listPresets().map((p) => p.name)).toEqual(['a_one', 'b_one', 'c_one'])
    mkdirSync(join(game, 'art', 'make', 'Not A Char'))
    expect(store.listChars()).toEqual([CHAR])
  })

  it('round-trips 내 자세 under _presets/poses/, skipping unreadable files', () => {
    expect(store.listPoses()).toEqual([])
    const pose = { version: 1 as const, name: 'pose_0000abcd', label: '달리기 2', body: 'biped' as const, pose: generateSkeleton('human').pose }
    store.writePose(pose)
    writeFileSync(join(game, 'art', 'make', '_presets', 'poses', 'broken.json'), '{')
    expect(store.listPoses()).toEqual([pose])
    // Poses are not skeleton presets.
    expect(store.listPresets()).toEqual([])
  })

  it('reads PNGs inside the character folder only', () => {
    mkdirSync(join(dir(), '01-design'), { recursive: true })
    writeFileSync(join(dir(), '01-design', 'design-v1.png'), 'png')
    writeFileSync(join(game, 'art', 'make', 'outside.png'), 'png')
    symlinkSync(join(dir(), '01-design', 'design-v1.png'), join(dir(), 'inside.png'))
    symlinkSync(join(game, 'art', 'make', 'outside.png'), join(dir(), 'linked.png'))
    symlinkSync(join(game, 'art', 'make'), join(dir(), 'linked-images'))
    expect(store.readImage(CHAR, '01-design/design-v1.png')).toBe(`data:image/png;base64,${Buffer.from('png').toString('base64')}`)
    expect(store.readImage(CHAR, 'inside.png')).toBe(store.readImage(CHAR, '01-design/design-v1.png'))
    expect(store.readImage(CHAR, 'linked.png')).toBeNull()
    expect(store.readImage(CHAR, 'linked-images/outside.png')).toBeNull()
    expect(store.readImage(CHAR, '../outside.png')).toBeNull()
    expect(store.readImage(CHAR, '01-design/missing.png')).toBeNull()
    expect(() => store.readSpec('../x')).toThrow('에셋 이름이 규칙에 맞지 않습니다.')
  })
})
