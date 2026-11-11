// File MakeStore round trip in a temp game folder (architecture §4-1).
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createMakeStore } from '../../src/main/maker/store'
import { sendToAgent, type MakeStore } from '../../src/main/maker/usecases'
import { emptyDecisions, type CharacterSpecFile } from '../../src/shared/maker/files'
import { appendDecision } from '../../src/shared/maker/job'
import { DIRECTIONS, directionSide } from '../../src/shared/maker/requests'
import { sideOf } from '../../src/shared/maker/spec'
import { referencePixels } from '../../src/shared/maker/stickFigure'
import { generateSkeleton } from '../../src/shared/maker/templates'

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
  rmSync(game, { recursive: true, force: true })
})

describe('file MakeStore', () => {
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

  it('sends the fixture requests and a magnified reference picture, without status.json', () => {
    store.writeSpec(CHAR, fixture<CharacterSpecFile>('spec.json'))
    // The spec's 팔레트 파일 must be readable in the game folder, or sending is refused.
    expect(sendToAgent(store, CHAR, '2026-11-03T05:10:00.000Z').ok).toBe(false)
    mkdirSync(join(game, 'palettes'))
    copyFileSync(join(__dirname, '..', '..', '..', 'examples', 'part-lab', 'palettes', 'gob_sword.gpl'), join(game, 'palettes', 'gob_sword.gpl'))
    expect(sendToAgent(store, CHAR, '2026-11-03T05:10:00.000Z')).toEqual({ ok: true })
    expect(readdirSync(dir()).sort()).toEqual(['decisions.json', 'requests', 'skeleton-ref.png', 'skeleton.json', 'spec.json'])
    expect(readFileSync(join(dir(), 'skeleton.json'), 'utf8')).toBe(readFileSync(join(FIXTURE, 'skeleton.json'), 'utf8'))
    const design = readFileSync(join(FIXTURE, 'requests/01-design.md'), 'utf8').replace('05에서 가려진 곳', '06에서 가려진 곳')
    expect(readFileSync(join(dir(), 'requests/01-design.md'), 'utf8')).toBe(design)
    expect(store.readManifest(CHAR)?.steps.map((s) => s.id)).toEqual(['01-design', '02-pixel', '03-clean', '04-touch', '05-joints', '06-parts'])
    const png = PNG.sync.read(readFileSync(join(dir(), 'skeleton-ref.png')))
    const [w, h] = fixture<{ canvas: [number, number] }>('skeleton.json').canvas
    expect([png.width, png.height]).toEqual([w * 16, h * 16])
    // 8방향: a picture per direction at the same 16×, each its turned skeleton's canvas.
    expect(readdirSync(join(dir(), 'requests', 'directions')).sort()).toEqual(['e', 'n', 'ne', 'nw', 's', 'se', 'sw', 'w'].map((d) => `${d}.png`))
    const front = PNG.sync.read(readFileSync(join(dir(), 'requests', 'directions', 's.png')))
    const [fw, fh] = directionSide(fixture<CharacterSpecFile>('spec.json'), DIRECTIONS[2]).canvas
    expect([front.width, front.height]).toEqual([fw * 16, fh * 16])
    expect(readFileSync(join(dir(), 'requests', 'directions.md'), 'utf8')).toContain('## S · 아래 (앞모습)')
    // The root (pelvis) joint is red, its whole 16×16 block.
    const [[x, y]] = fixture<{ bones: { pivot: [number, number] }[] }>('skeleton.json').bones.map((b) => b.pivot)
    const at = (px: number, py: number) => [...png.data.subarray((py * png.width + px) * 4, (py * png.width + px) * 4 + 4)]
    // Far flesh is the darker grey, near flesh the lighter one, bones dark.
    const pixels = referencePixels(sideOf(fixture<CharacterSpecFile>('spec.json'))).pixels
    const first = (tone: string) => pixels.find((p) => p.tone === tone)!
    const tones = ['flesh_far', 'flesh_near', 'bone_far'].map((t) => at(first(t).x * 16, first(t).y * 16))
    expect([at(x * 16, y * 16), at(x * 16 + 15, y * 16 + 15), ...tones, at(0, 0)]).toEqual([
      [208, 32, 32, 255],
      [208, 32, 32, 255],
      [140, 140, 140, 255],
      [200, 200, 200, 255],
      [32, 32, 32, 255],
      [255, 255, 255, 255]
    ])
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
