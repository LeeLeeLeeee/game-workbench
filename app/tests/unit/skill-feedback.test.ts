import { describe, expect, it } from 'vitest'
import { newSkill, parseSkill, skillDefinition, skillEffectIds, skillEffectReferences, skillIssues, withDelivery, type EffectFile, type SkillFile } from '../../src/shared/playAssets'
import { eventIdFor, eventWord, feedbackDiff, replacedDefaults, skillSoundIds, withEventName, type Feedback } from '../../src/shared/skillFeedback'
import { simulateCombat } from '../../src/shared/combat'
import { sweepRules, sweepScene } from '../../src/renderer/skills/skillSweep'
import { parseToolArgs } from '../../src/shared/mcpSchemas'
import { feedbackProfile, feedbackSounds, feedbackWindows, PIECE_INDEX } from '../../src/renderer/skills/feedbackPlay'
import { stagingToProfile } from '../../src/renderer/gym/bundles'

// 물결 3 S4: 동작 사건·여러 타·연출 조각. 거미 skill-2와 같은 값의 시험용 스킬(예제 파일은 읽거나 쓰지 않음).
const DURATIONS = [90, 90, 160, 60, 220, 110, 90, 90]
function spider(): SkillFile {
  const base = newSkill('s', '거미 앞다리', 'test', 'attack', 8, 4, 'melee')
  return { ...base, activeStart: 4, activeEnd: 4, hitFrame: 4, damage: 2, cooldownMs: 900, staging: { ...base.staging, hitstop: 90, flash: 90, shake: 3, shakeMs: 200 },
    combat: { ...base.combat!, recoveryMs: 180 }, hitboxes: [{ id: 'attack', from: 4, to: 4, group: 1, box: { x: 8, y: -28, width: 40, height: 28 } }],
    anchors: { ground: [{ frame: 4, x: 28, y: 0 }] } }
}
const ring = (id: string): Feedback => ({ id, trigger: { kind: 'motion', id: 'foot_down' }, delayMs: 0, kind: 'effect', effect: 'ring-1', attach: 'ground', offsetX: 0, offsetY: 0, scale: 1.5, flip: false })
const authored = (): SkillFile => ({ ...spider(), motionEvents: [{ id: 'foot_down', frame: 4, anchor: 'ground' }], hits: [{ group: 1, damage: 3 }],
  feedbacks: [ring('ring'), { id: 'stop', trigger: { kind: 'hit' }, delayMs: 0, kind: 'hitstop', target: 'both', ms: 120 },
    { id: 'kill-shake', trigger: { kind: 'kill' }, delayMs: 30, kind: 'shake', amount: 6, ms: 300 },
    { id: 'thud', trigger: { kind: 'motion', id: 'foot_down' }, delayMs: 0, kind: 'sound', sound: 'thud', volume: 80 }] })
// 옛 단일 이펙트 모양(층 하나로 읽힘).
const RING: EffectFile = { version: 1, id: 'ring-1', name: '충격파 고리', description: '', style: 'ring', params: { color: '#e8c45a', lifeMs: 260, startRadius: 2, endRadius: 22, thickness: 2, squash: 40 } }

describe('S4 형식', () => {
  it('reads, keeps and saves motion events, hits and pieces in a v2 skill', () => {
    const parsed = parseSkill(JSON.parse(JSON.stringify(skillDefinition(authored()))))
    expect(parsed.ok && parsed.value.motionEvents).toEqual([{ id: 'foot_down', frame: 4, anchor: 'ground' }])
    expect(parsed.ok && parsed.value.hits).toEqual([{ group: 1, damage: 3 }])
    expect(parsed.ok && parsed.value.feedbacks?.map((piece) => piece.id)).toEqual(['ring', 'stop', 'kill-shake', 'thud'])
    // A file without the fields stays without them.
    const plain = parseSkill(JSON.parse(JSON.stringify(skillDefinition(spider()))))
    expect(plain.ok && 'feedbacks' in plain.value).toBe(false)
  })

  it('refuses a piece on an unknown motion event, a duplicate id, a hit group no box uses and ages on a melee hit', () => {
    const bad = { ...skillDefinition(authored()), feedbacks: [ring('a'), { ...ring('a'), trigger: { kind: 'motion', id: 'swing' } }], hits: [{ group: 2, fromAgeMs: 0, toAgeMs: 100 }] }
    const parsed = parseSkill(JSON.parse(JSON.stringify(bad)))
    expect(parsed.ok).toBe(false)
    const text = parsed.ok ? '' : parsed.problems.join('\n')
    expect(text).toContain('feedbacks[1].id: 중복 ID')
    expect(text).toContain('feedbacks[1].trigger.id: motionEvents에 없는 동작 사건')
    expect(text).toContain('hits[0].group: 이 번호를 쓰는 공격 상자가 없습니다')
    expect(text).toContain('직접 때림·돌진은 구간을 쓰지 않습니다')
  })

  it('collects the effects and sounds pieces use, and reports a missing effect and a frame beyond the motion', () => {
    const skill = authored()
    expect(skillEffectIds(skill)).toContain('ring-1')
    expect(skillSoundIds(skill)).toEqual(['thud'])
    const issues = skillIssues({ ...skill, motionEvents: [{ id: 'foot_down', frame: 9 }] }, 8, new Map())
    expect(issues).toContain("연출 조각 ring: 'ring-1' 이펙트가 없습니다")
    expect(issues).toContain('동작 사건 발이 바닥에 닿음: 프레임 10이 동작에 없습니다')
  })

  it('counts legacy, timeline and projectile attachments, keeping repeated placements', () => {
    const skill = authored()
    const projectile = withDelivery(skill, 'projectile')
    const withAttachments: SkillFile = {
      ...projectile,
      effects: [{ effect: 'ring-1', when: 'hit', at: 'hit', frame: 4, attach: 'contact', flip: false, offsetX: 0, offsetY: 0, scale: 1 }],
      combat: { ...projectile.combat!, delivery: { ...projectile.combat!.delivery!, bodyEffect: 'projectile-body' } }
    }
    expect(skillEffectReferences(withAttachments)).toEqual(['ring-1', 'ring-1', 'projectile-body'])
    expect(skillEffectIds(withAttachments)).toEqual(['ring-1', 'projectile-body'])
    expect(skillEffectReferences(spider())).toEqual([])
  })

  it('keeps a visible event name, reads old events by their preset label, and refuses a bad name', () => {
    const named = { ...authored(), motionEvents: [{ id: 'kkori_hwidureum', frame: 4, name: '꼬리 휘두름' }], feedbacks: [] }
    const parsed = parseSkill(JSON.parse(JSON.stringify(skillDefinition(named))))
    expect(parsed.ok && parsed.value.motionEvents).toEqual([{ id: 'kkori_hwidureum', frame: 4, name: '꼬리 휘두름' }])
    expect(eventWord({ id: 'foot_down', frame: 4 })).toBe('발이 바닥에 닿음')
    expect(eventWord({ id: 'tail_hit', frame: 4 })).toBe('tail_hit')
    const bad = parseSkill(JSON.parse(JSON.stringify({ ...skillDefinition(named), motionEvents: [{ id: 'a', frame: 1, name: 'x'.repeat(25) }] })))
    expect(bad.ok ? '' : bad.problems.join('\n')).toContain('motionEvents[0].name: 1–24자')
    expect(parseToolArgs('save_skill', { gameId: 'g', skill: { ...skillDefinition(named), id: 's' } }).ok).toBe(true)
  })

  it('makes a code name from a Korean name (겹치면 _2) and leaves out a name equal to the preset label', () => {
    expect(eventIdFor('꼬리 휘두름', [])).toBe('kkori_hwidureum')
    expect(eventIdFor('꼬리 휘두름', ['kkori_hwidureum'])).toBe('kkori_hwidureum_2')
    expect(eventIdFor('2단 베기', [])).toBe('event_2dan_begi')
    expect(eventIdFor('!!', [])).toBe('event')
    expect(withEventName({ id: 'foot_down', frame: 4 }, '발이 바닥에 닿음')).toEqual({ id: 'foot_down', frame: 4 })
    expect(withEventName({ id: 'foot_down', frame: 4 }, '앞발 쿵')).toEqual({ id: 'foot_down', frame: 4, name: '앞발 쿵' })
  })

  it('takes the new fields through the save_skill tool schema', () => {
    const args = parseToolArgs('save_skill', { gameId: 'g', skill: { ...skillDefinition(authored()), id: 's' } })
    expect(args.ok).toBe(true)
  })
})

describe('결과별 연출', () => {
  it('replaces a default only by the same kind on a contact that happens in that result', () => {
    const pieces = authored().feedbacks!
    expect([...replacedDefaults(pieces, 'hit')]).toEqual(['hitstop'])
    expect([...replacedDefaults(pieces, 'kill')].sort()).toEqual(['hitstop', 'shake'])
    expect([...replacedDefaults(pieces, 'block')]).toEqual([])
    expect([...replacedDefaults(pieces, 'miss')]).toEqual([])
  })

  it('plays the foot_down ring on every result at frame 5, and the stage uses the piece values', () => {
    const skill = authored()
    const effects = new Map([['ring-1', RING]])
    for (const result of ['hit', 'miss'] as const) {
      const [win] = feedbackWindows(skill, effects, DURATIONS, 90, result)
      expect(win).toMatchObject({ index: PIECE_INDEX, startBase: 400, t0: 400 })
    }
    expect(feedbackSounds(skill, DURATIONS, 90, 'miss')).toMatchObject([{ index: PIECE_INDEX + 3, t0: 400, ref: { sound: 'thud', volume: 80 } }])
    const profile = stagingToProfile(skill.staging)
    expect(feedbackProfile(profile, skill, 'hit')).toMatchObject({ hitstop: 120, shake: 3 })
    expect(feedbackProfile(profile, skill, 'kill')).toMatchObject({ hitstop: 120, shake: 6, shakeMs: 300 })
    expect(feedbackProfile(profile, skill, 'block')).toMatchObject({ hitstop: 90, shake: 3 })
  })

  it('takes HP once on a kill even with kill and block pieces added', () => {
    const skill = { ...authored(), hits: undefined, feedbacks: [...authored().feedbacks!, { id: 'block-flash', trigger: { kind: 'block' }, delayMs: 0, kind: 'flash', target: 'target', color: '#ffffff', ms: 90 } as Feedback] }
    const replay = simulateCombat(skill, sweepScene(32, 2), DURATIONS, null, 1, sweepRules('side', null))
    expect(replay.contacts?.filter((event) => event.kind === 'hit')).toHaveLength(1)
    expect(replay.contacts?.filter((event) => event.kind === 'kill')).toHaveLength(1)
    expect(replay.samples.at(-1)?.hp).toBe(0)
  })

  it('says what changed in words', () => {
    const before = authored()
    const after = { ...before, hits: [{ group: 1, damage: 5 }], feedbacks: before.feedbacks!.map((piece) => piece.id === 'stop' ? { ...piece, ms: 150 } as Feedback : piece) }
    expect(feedbackDiff(before, after)).toEqual(['공격 1 피해 3 → 5', '타격 정지 · 맞음 · 120ms → 타격 정지 · 맞음 · 150ms'])
  })
})
