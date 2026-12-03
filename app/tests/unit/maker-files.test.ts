// File contract: parse* accept every goblin_sword fixture and refuse newer versions and missing fields (§6-2).
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ART_STYLE_IDS } from '../../src/shared/maker/artStyles'
import {
  parseCandidatePreview,
  parseDecisions,
  parseManifest,
  parsePreset,
  parsePresetShape,
  parseSkeleton,
  parseSpec,
  parseStatus,
  previewFile,
  toSkeletonFile
} from '../../src/shared/maker/files'
import { projectSide } from '../../src/shared/maker/projection'
import type { Result } from '../../src/shared/maker/result'
import { TEMPLATE_IDS, generateSkeleton } from '../../src/shared/maker/templates'

const FIXTURE = join(__dirname, 'fixtures', 'maker', 'goblin_sword')
const RIG = join(__dirname, '..', '..', '..', 'examples', 'part-lab', 'skel', 'sk_sword', 'rig.json')
const readJson = (file: string): Record<string, unknown> => JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
const fixture = (name: string): Record<string, unknown> => readJson(join(FIXTURE, name))
const statuses = readdirSync(FIXTURE).filter((f) => /^status\..+\.json$/.test(f))

const PARSERS: [string, (v: unknown) => Result<unknown>][] = [
  ['spec.json', parseSpec],
  ['skeleton.json', parseSkeleton],
  ['requests/manifest.json', parseManifest],
  ['decisions.json', parseDecisions],
  ...statuses.map((f): [string, (v: unknown) => Result<unknown>] => [f, parseStatus])
]

describe('parse*', () => {
  it('reads an optional character sketch digest and rejects malformed or non-character digests', () => {
    const spec = fixture('spec.json')
    const sketch = { ...spec, sketchSha256: 'a'.repeat(64) }
    expect(parseSpec(sketch)).toEqual({ ok: true, value: sketch })
    expect(parseSpec({ ...sketch, sketchSha256: '../sketch.png' }).ok).toBe(false)
    expect(parseSpec({ ...sketch, kind: 'item', item: { size: 16, held: false } }).ok).toBe(false)
  })

  it('keeps old manifests readable and validates the optional sketch attachment digest', () => {
    const manifest = fixture('requests/manifest.json')
    expect(parseManifest(manifest)).toEqual({ ok: true, value: manifest })
    const attached = { ...manifest, sketchRefSha256: '1'.repeat(64) }
    expect(parseManifest(attached)).toEqual({ ok: true, value: attached })
    expect(parseManifest({ ...attached, sketchRefSha256: 'A'.repeat(64) }).ok).toBe(false)
  })

  it('has a status fixture per state the tests need', () => {
    expect(statuses.sort()).toEqual([
      'status.01-pick.json',
      'status.04-failed.json',
      'status.done.json',
      'status.gate1.json',
      'status.gate2.json',
      'status.generated.json',
      'status.redo-handled.json'
    ])
  })

  it.each(PARSERS)('accepts %s', (name, parse) => {
    const data = fixture(name)
    expect(parse(data)).toEqual({ ok: true, value: data })
  })

  it.each(PARSERS)('refuses %s with version 2 as a newer format', (name, parse) => {
    expect(parse({ ...fixture(name), version: 2 })).toEqual({
      ok: false,
      problems: [{ field: 'version', message: '이 앱보다 새 형식입니다. 앱을 새로 받습니다.' }]
    })
  })

  it.each(PARSERS)('refuses %s without its char field', (name, parse) => {
    const { char: _char, ...rest } = fixture(name)
    const r = parse(rest)
    expect(r.ok ? [] : r.problems.map((p) => p.field)).toEqual(['char'])
  })

  it('refuses empty or unknown steps, an unknown template and a broken skeleton', () => {
    const status = fixture('status.gate1.json')
    const r = parseStatus({ ...status, steps: {} })
    expect(r.ok ? [] : r.problems.map((p) => p.field)).toEqual(['steps'])
    expect(parseStatus({ ...status, steps: { unknown: Object.values(status.steps as object)[0] } }).ok).toBe(false)
    const spec = fixture('spec.json')
    const skeleton = spec.skeleton as { from: object; bones: { name: string; head: number[] }[] }
    const bad = parseSpec({ ...spec, skeleton: { ...skeleton, from: { ...skeleton.from, template: 'dragon' } } })
    expect(bad.ok ? [] : bad.problems.map((p) => p.field)).toEqual(['skeleton'])
    const short = skeleton.bones.map((b) => (b.name === 'weapon' ? { ...b, tail: b.head } : b))
    expect(parseSpec({ ...spec, skeleton: { ...skeleton, bones: short } })).toEqual({
      ok: false,
      problems: [{ field: 'skeleton', message: 'weapon 뼈가 너무 짧습니다(1px 이상).' }]
    })
  })

  it('keeps the tiles and colours a check failed on (U-format: candidate, issues); a malformed one drops only itself (U2 review P2-2)', () => {
    const status = fixture('status.gate2.json')
    const steps = status.steps as Record<string, object>
    const withCheck = (check: object): unknown => ({ ...status, steps: { ...steps, '06-parts': { ...steps['06-parts'], checks: [{ id: 'masks', ok: false, detail: '모서리·변의 재질이 연결값과 다른 타일 5', ...check }] } } })
    const issues = [{ tile: 4, color: '#35302f', material: 'lower' }, { tile: -1, color: '#2A1E17', material: 'upper' }, { tile: 7 }]
    const read = parseStatus(withCheck({ candidate: '01-design/design-v1.png', issues }))
    expect(read.ok && read.value.steps['06-parts'].checks[0]).toMatchObject({ candidate: '01-design/design-v1.png', issues })
    const kept = (check: object): unknown => {
      const r = parseStatus(withCheck(check))
      if (!r.ok) throw new Error(JSON.stringify(r.problems))
      return r.value.steps['06-parts'].checks[0]
    }
    // The check, its reason and every valid tile stay; a wrong colour or material leaves its tile; a wrong tile goes.
    expect(kept({ issues: [{ tile: 4, color: 'brown' }, { tile: 1, material: 'middle' }, { tile: 1.5 }, 'x', { tile: 2, color: '#35302f', material: 'lower' }] }))
      .toEqual({ id: 'masks', ok: false, detail: '모서리·변의 재질이 연결값과 다른 타일 5', issues: [{ tile: 4 }, { tile: 1 }, { tile: 2, color: '#35302f', material: 'lower' }] })
    expect(kept({ issues: {}, candidate: 3 })).toEqual({ id: 'masks', ok: false, detail: '모서리·변의 재질이 연결값과 다른 타일 5' })
    expect(kept({ issues: [{ tile: 'a' }] })).toEqual({ id: 'masks', ok: false, detail: '모서리·변의 재질이 연결값과 다른 타일 5' })
    // The required fields stay strict.
    expect(parseStatus(withCheck({ ok: 'no' })).ok).toBe(false)
  })

  it('refuses what is not an object', () => {
    expect(parseDecisions([]).ok).toBe(false)
    expect(parsePreset(null).ok).toBe(false)
  })

  it('round trips optional connection levels, retaining legacy checks and rejecting unknown levels', () => {
    const status = fixture('status.gate2.json')
    const steps = status.steps as Record<string, object>
    for (const severity of [undefined, 'pass', 'warning', 'fail', 'unknown', 1]) {
      const data = { ...status, steps: { ...steps, '06-parts': { ...steps['06-parts'], checks: [{ id: 'joints', ok: false, detail: '연결', ...(severity === undefined ? {} : { severity }) }] } } }
      expect(parseStatus(data).ok).toBe(severity === undefined || ['pass', 'warning', 'fail'].includes(String(severity)))
    }
  })

  it('accepts an optional style concept and rejects unknown ids or other types', () => {
    const spec = fixture('spec.json')
    const criteria = spec.criteria as Record<string, unknown>
    for (const artStyle of [null, ...ART_STYLE_IDS]) {
      const styled = { ...spec, criteria: { ...criteria, artStyle } }
      expect(parseSpec(styled)).toEqual({ ok: true, value: styled })
    }
    for (const artStyle of ['watercolor', '', 1, {}, []]) {
      const r = parseSpec({ ...spec, criteria: { ...criteria, artStyle } })
      expect(r.ok ? [] : r.problems.map((p) => p.field)).toEqual(['criteria'])
    }
  })

  it('round trips partial and full trait choices, and leaves old criteria unchanged', () => {
    const spec = fixture('spec.json')
    const criteria = spec.criteria as Record<string, unknown>
    expect(parseSpec(spec)).toEqual({ ok: true, value: spec })
    for (const artStyleOverrides of [{}, { mood: 'eerie' }, { shape: 'angular', shading: 'simple', surface: 'worn', detail: 'rich', mood: 'somber' }]) {
      const styled = { ...spec, criteria: { ...criteria, artStyle: 'classic-rpg', artStyleOverrides } }
      expect(parseSpec(styled)).toEqual({ ok: true, value: styled })
    }
  })

  it('rejects unknown axes, cross-axis values and malformed trait overrides', () => {
    const spec = fixture('spec.json')
    const criteria = spec.criteria as Record<string, unknown>
    for (const artStyleOverrides of [null, [], 'eerie', { unknown: 'round' }, { shape: 'eerie' }, { mood: 'round' }, { shading: 1 }, { surface: null }]) {
      const result = parseSpec({ ...spec, criteria: { ...criteria, artStyle: 'classic-rpg', artStyleOverrides } })
      expect(result.ok ? [] : result.problems.map((p) => p.field)).toEqual(['criteria'])
    }
  })

  it('gives a skeleton from before radius and partOf the default flesh and its own parts', () => {
    const spec = fixture('spec.json')
    const skeleton = spec.skeleton as { bones: Record<string, unknown>[] }
    const old = skeleton.bones.map(({ radius: _r, partOf: _p, ...b }) => b)
    const r = parseSpec({ ...spec, skeleton: { ...skeleton, bones: old } })
    if (!r.ok || !('skeleton' in r.value)) throw new Error('character spec')
    const character = r.value
    const bone = (name: string) => character.skeleton.bones.find((b) => b.name === name)!
    expect(character.skeleton.bones.every((b) => b.partOf === null)).toBe(true)
    expect([bone('torso').radius, bone('arm_near_up').radius, bone('weapon').radius]).toEqual([5.55, 1.67, 0])
    const preset = parsePresetShape({ version: 1, name: 'old', label: '옛 뼈대', skeleton: { ...skeleton, bones: old } })
    expect(preset.ok && preset.value.skeleton.bones[0].partOf).toBeNull()
  })

  it('refuses a radius or a partOf of the wrong type', () => {
    const spec = fixture('spec.json')
    const skeleton = spec.skeleton as { bones: Record<string, unknown>[] }
    for (const patch of [{ radius: '3' }, { partOf: 3 }]) {
      const bones = skeleton.bones.map((b, i) => (i === 0 ? { ...b, ...patch } : b))
      const r = parseSpec({ ...spec, skeleton: { ...skeleton, bones } })
      expect(r.ok ? [] : r.problems.map((p) => p.field)).toEqual(['skeleton'])
    }
  })

  it('accepts the input fingerprints a finished step records, and nothing but sha strings there', () => {
    const status = fixture('status.done.json')
    const steps = status.steps as Record<string, Record<string, unknown>>
    const withInputs = (inputs: unknown) => ({ ...status, steps: { ...steps, '03-clean': { ...steps['03-clean'], inputs } } })
    const good = withInputs({ '02-pixel/pixel.png': 'ab12' })
    expect(parseStatus(good)).toEqual({ ok: true, value: good })
    const bad = parseStatus(withInputs({ '02-pixel/pixel.png': 12 }))
    expect(bad.ok ? [] : bad.problems.map((p) => p.field)).toEqual(['steps'])
  })

  it('reads a failed step\'s cause and diagnosis, and refuses a cause it does not know', () => {
    const status = fixture('status.generated.json')
    const steps = status.steps as Record<string, Record<string, unknown>>
    const withCause = (patch: object) => ({ ...status, steps: { ...steps, '02-pixel': { ...steps['02-pixel'], ...patch } } })
    for (const patch of [{ cause: 'design' }, { cause: 'size', diagnosis: '02-pixel/diagnosis.md' }, { cause: 'tool' }, { cause: null, diagnosis: null }]) {
      expect(parseStatus(withCause(patch))).toEqual({ ok: true, value: withCause(patch) })
    }
    for (const patch of [{ cause: 'other' }, { cause: 1 }, { diagnosis: 3 }]) expect(parseStatus(withCause(patch)).ok).toBe(false)
  })

  it('refuses every file of the old 05-split request with one Korean sentence', () => {
    const refusal = { ok: false, problems: [{ field: 'steps', message: '예전 방식으로 만든 요청이라 이어서 할 수 없습니다.' }] }
    const manifest = fixture('requests/manifest.json')
    const steps = manifest.steps as Record<string, unknown>[]
    expect(parseManifest({ ...manifest, steps: [...steps.slice(0, 4), { ...steps[4], id: '05-split', file: 'requests/05-split.md', outDir: '05-split' }] })).toEqual(refusal)
    const status = fixture('status.gate1.json')
    const records = status.steps as Record<string, unknown>
    const { '05-joints': joints, '06-parts': _parts, ...rest } = records
    expect(parseStatus({ ...status, steps: { ...rest, '05-split': joints } })).toEqual(refusal)
    const decisions = fixture('decisions.json')
    const list = decisions.decisions as Record<string, unknown>[]
    expect(parseDecisions({ ...decisions, decisions: [...list.slice(0, 4), { ...list[4], step: '05-split' }] })).toEqual(refusal)
  })

  it('reads parts and styleRef on a spec, missing on old ones, and refuses other values', () => {
    const spec = fixture('spec.json')
    expect(spec.parts).toBeUndefined()
    for (const extra of [{ parts: false }, { parts: true }, { styleRef: 'old_knight' }, { styleRef: '기사 1' }, { styleRef: null }]) {
      expect(parseSpec({ ...spec, ...extra })).toEqual({ ok: true, value: { ...spec, ...extra } })
    }
    for (const extra of [{ parts: 'no' }, { styleRef: '' }, { styleRef: '../outside' }, { styleRef: 'a/b' }, { styleRef: '..' }, { styleRef: 3 }]) {
      expect(parseSpec({ ...spec, ...extra }).ok).toBe(false)
    }
  })

  it('reads a candidate preview, and nothing from a missing, newer or wrong one', () => {
    expect(previewFile('01-design/design-v1.main.png')).toBe('01-design/design-v1.main.preview.json')
    expect(previewFile('01-design/design-v2.png')).toBe('01-design/design-v2.preview.json')
    const preview = { version: 1, ok: false, height: 30, targetHeight: 44, block: [6.9, 7.2], fits: true, problems: ['키 30px (기준 44px)'] }
    expect(parseCandidatePreview(preview)).toEqual(preview)
    expect(parseCandidatePreview({ ...preview, height: null, targetHeight: null, block: null })).toEqual({ ...preview, height: null, targetHeight: null, block: null })
    const checks = [{ id: 'alpha', ok: false, detail: '면은 불투명, 마름모 밖은 투명이 아님', candidate: '01-design/design-v2.png', issues: [{ tile: 0 }, { tile: 3 }] }]
    expect(parseCandidatePreview({ ...preview, checks })).toEqual({ ...preview, checks })
    const wallOutline = { repairable: true }
    expect(parseCandidatePreview({ ...preview, wallOutline })).toEqual({ ...preview, wallOutline })
    // A malformed colour drops only itself: the preview and its reasons stay readable (U2 review P2-2).
    expect(parseCandidatePreview({ ...preview, checks: [{ ...checks[0], issues: [{ tile: 0, color: 'brown' }], candidate: null }] }))
      .toEqual({ ...preview, checks: [{ id: 'alpha', ok: false, detail: '면은 불투명, 마름모 밖은 투명이 아님', issues: [{ tile: 0 }] }] })
    for (const bad of [null, {}, { ...preview, version: 2 }, { ...preview, block: [6] }, { ...preview, problems: [1] }, { ...preview, fits: 'yes' }, { ...preview, height: 3.5 }, { ...preview, checks: [{ id: 'alpha' }] }]) {
      expect(parseCandidatePreview(bad)).toBeNull()
    }
  })

  it('reads the quarter map preview boundary and validates its source and geometry', () => {
    const preview = { version: 1, ok: true, height: null, targetHeight: null, block: null, fits: true, problems: [] }
    const mapBoundary = {
      box: [4, 3.5, 1767, 883.5], method: 'front', size: [24, 16],
      source: { file: '01-design/design-v1.png', sha256: 'a'.repeat(64) }
    }
    for (const method of ['rim', 'front', 'manual']) {
      const value = { ...preview, mapBoundary: { ...mapBoundary, method } }
      expect(parseCandidatePreview(value)).toEqual(value)
    }
    for (const bad of [{ box: [4, 3.5, 10] }, { box: [4, 3.5, 0, 50] }, { method: 'unknown' }, { size: [0, 8] }, { source: { file: 'design-v1.png', sha256: 'bad' } }]) {
      expect(parseCandidatePreview({ ...preview, mapBoundary: { ...mapBoundary, ...bad } })).toBeNull()
    }
  })

  it('accepts a preset and refuses one with a broken skeleton', () => {
    const preset = { version: 1, name: 'tall_goblin', label: '키 큰 고블린', skeleton: fixture('spec.json').skeleton }
    expect(parsePreset(preset)).toEqual({ ok: true, value: preset })
    const empty = { ...generateSkeleton('empty'), bones: [] }
    expect(parsePreset({ ...preset, skeleton: empty }).ok).toBe(false)
  })
})

describe('skeleton.json and rig2d.py rig.json', () => {
  const rig = readJson(RIG)
  const skeleton = fixture('skeleton.json')
  const keys = (v: unknown): string[] => Object.keys(v as object).sort()
  const first = (v: unknown): unknown => (v as unknown[])[0]
  /** rig.json's keys, then the ones skeleton.json adds. */
  const BONE = [...keys(first(rig.bones)), 'group', 'part', 'radius', 'side'].sort()
  const SLOT = [...keys(first(rig.slots)), 'bones'].sort()

  it('keeps the item keys of bones, ik and slots, and adds flesh, parts and the rest view', () => {
    expect(keys(first(skeleton.bones))).toEqual(BONE)
    expect(keys(Object.values(skeleton.ik as object)[0])).toEqual(keys(Object.values(rig.ik as object)[0]))
    expect(keys(first(skeleton.slots))).toEqual(SLOT)
    expect(keys(skeleton.rest)).toEqual(['ends', 'pivots'])
    expect(skeleton.ground_y).toBeTypeOf('number')
  })

  it('writes radius as whole pixels and part as the bone the pixels join', () => {
    const bones = skeleton.bones as { name: string; radius: number; part: string }[]
    expect(bones.slice(0, 5).map((b) => [b.name, b.radius, b.part])).toEqual([
      ['root', 6, 'torso'],
      ['torso', 6, 'torso'],
      ['neck', 2, 'head'],
      ['head', 8, 'head'],
      ['shoulder_far', 0, 'torso']
    ])
    expect((skeleton.slots as unknown[]).length).toBe(13)
  })

  it.each(TEMPLATE_IDS)('keeps those keys for every item made from %s, and adds each bone\'s side and group', (id) => {
    const side = projectSide(generateSkeleton(id))
    const file = toSkeletonFile('snap', side)
    for (const b of file.bones) expect(keys(b)).toEqual(BONE)
    expect(file.bones.map((b) => [b.side, b.group])).toEqual(side.bones.map((b) => [b.side, b.group]))
    for (const c of Object.values(file.ik)) expect(keys(c)).toEqual(keys(Object.values(rig.ik as object)[0]))
    for (const s of file.slots) expect(keys(s)).toEqual(SLOT)
    expect(parseSkeleton(JSON.parse(JSON.stringify(file))).ok).toBe(true)
  })

  it('reads a skeleton.json from before side and group, and refuses an unknown side or group', () => {
    const old = { ...skeleton, bones: (skeleton.bones as { side?: string; group?: string }[]).map(({ side: _s, group: _g, ...b }) => b) }
    expect(parseSkeleton(old).ok).toBe(true)
    const file = toSkeletonFile('snap', projectSide(generateSkeleton('spider')))
    const bad = (patch: object) => ({ ...file, bones: [{ ...file.bones[0], ...patch }, ...file.bones.slice(1)] })
    expect(parseSkeleton(bad({ side: 'left' })).ok).toBe(false)
    expect(parseSkeleton(bad({ group: 'wing' })).ok).toBe(false)
  })
})
