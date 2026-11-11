// File contract: parse* accept every goblin_sword fixture and refuse newer versions and missing fields (§6-2).
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ART_STYLE_IDS } from '../../src/shared/maker/artStyles'
import {
  parseDecisions,
  parseManifest,
  parsePreset,
  parsePresetShape,
  parseSkeleton,
  parseSpec,
  parseStatus,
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

  it('refuses what is not an object', () => {
    expect(parseDecisions([]).ok).toBe(false)
    expect(parsePreset(null).ok).toBe(false)
  })

  it('round trips optional connection levels, retaining legacy checks and rejecting unknown levels', () => {
    const status = fixture('status.gate2.json')
    const steps = status.steps as Record<string, object>
    for (const severity of [undefined, 'pass', 'warning', 'fail', 'unknown', 1]) {
      const data = { ...status, steps: { ...steps, '05-split': { ...steps['05-split'], checks: [{ id: 'joints', ok: false, detail: '연결', ...(severity === undefined ? {} : { severity }) }] } } }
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
  const BONE = [...keys(first(rig.bones)), 'part', 'radius'].sort()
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

  it.each(TEMPLATE_IDS)('keeps those keys for every item made from %s', (id) => {
    const file = toSkeletonFile('snap', projectSide(generateSkeleton(id)))
    for (const b of file.bones) expect(keys(b)).toEqual(BONE)
    for (const c of Object.values(file.ik)) expect(keys(c)).toEqual(keys(Object.values(rig.ik as object)[0]))
    for (const s of file.slots) expect(keys(s)).toEqual(SLOT)
    expect(parseSkeleton(JSON.parse(JSON.stringify(file))).ok).toBe(true)
  })
})
