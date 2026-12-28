import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { saveHurtboxes } from '../../src/main/assets/hurtboxes'
import { layoutStage } from '../../src/renderer/gym/effects'
import { placeTarget } from '../../src/renderer/gym/stagePlacement'
import { proposedAttack } from '../../src/renderer/skills/AgentBoxProposal'
import { newSkill, type SkillFile } from '../../src/shared/playAssets'
import {
  editableBoxes, firstContact, groundAt, legacyRepeat, outsideBoxes, reachOf, setGround, splitBox, summaryLine, timingOf, toggleActive, wayOf
} from '../../src/renderer/skills/skillRange'

// 물결 2 스킬 화면 (S1·S2·S3): 거미 skill-2와 같은 값의 시험용 스킬. 예제 파일은 읽거나 쓰지 않는다.
const DURATIONS = [90, 90, 160, 60, 220, 110, 90, 90]
function spider(version: 1 | 2 = 2): SkillFile {
  const base = newSkill('s', '거미 앞다리', 'test', 'attack', 8, 4, version === 2 ? 'melee' : undefined)
  return { ...base, activeStart: 3, activeEnd: 4, hitFrame: 4, damage: 2, cooldownMs: 900, hitbox: { x: 8, y: -28, width: 40, height: 28 },
    staging: { ...base.staging, hitstop: 90 }, combat: { ...base.combat!, recoveryMs: 180, hitstopTarget: 'both' },
    ...(version === 2 ? { hitboxes: [{ id: 'attack', from: 3, to: 4, group: 1, box: { x: 8, y: -28, width: 40, height: 28 } }] } : {}) }
}

describe('스킬 화면 계산', () => {
  it('names the way of attacking and leaves v1 undecided', () => {
    expect(wayOf(spider())).toBe('melee')
    expect(wayOf(spider(1))).toBeNull()
    // A v1 file that names its way keeps it (the checks run it that way); only repeated v1 hits cannot move to v2.
    const area = { ...spider(1), combat: { ...spider(1).combat!, delivery: { kind: 'area' as const, speed: 0, lifetimeMs: 900, radius: 48, pierce: false, intervalMs: 240, maxHits: 3 } } }
    expect(wayOf(area)).toBe('area')
    expect(legacyRepeat(area)).toBe(true)
    expect(legacyRepeat({ ...area, combat: { ...area.combat, delivery: { ...area.combat.delivery, maxHits: 1 } } })).toBe(false)
    expect(summaryLine(spider(1), DURATIONS, () => undefined)).toMatch(/^공격 방식 미정 · 판정 4~5번 · 대표 컷 5 · 닿는 거리 48px · 피해 2/)
  })

  it('gives the real next-cast time, longer than the written cooldown', () => {
    const t = timingOf(spider(), DURATIONS)
    expect([t.prep, t.active, t.recovery, t.motion]).toEqual([340, 280, 290, 910])
    expect([t.readyMiss, t.readyHit]).toEqual([1090, 1180])
    expect(summaryLine(spider(), DURATIONS, () => undefined)).toContain('다음 공격까지 1.09~1.18초')
  })

  it('splits a two-frame box so one frame can move on its own, same attack group', () => {
    const boxes = splitBox(editableBoxes(spider()), 'attack', 3, DURATIONS)
    expect(boxes.map((b) => [b.id, b.from, b.to, b.group])).toEqual([['attack', 3, 3, 1], ['box-2', 4, 4, 1]])
    expect(reachOf({ ...spider(), hitboxes: boxes })).toBe(48)
  })

  it('gives the parts of a shortened box no more time than it had', () => {
    const whole = { ...editableBoxes(spider())[0], from: 2, to: 5, hitMs: 200 }
    const parts = (hitMs: number, frame: number) => splitBox([{ ...whole, hitMs }], 'attack', frame, DURATIONS).map((b) => [b.from, b.to, b.hitMs])
    expect(parts(270, 3)).toEqual([[2, 2, undefined], [3, 3, undefined], [4, 4, 50]])
    expect(parts(200, 2)).toEqual([[2, 2, undefined], [3, 3, 40]])
    const cut = (frame: number) => ({ frame, attack: { x: 0, y: -9, width: 9, height: 9 }, hurt: null, ground: { frame, x: 0, y: 0 } })
    const skill = { ...spider(), activeStart: 2, activeEnd: 5, hitboxes: [whole] }
    expect(proposedAttack(skill, [cut(2), cut(3), cut(4)], DURATIONS).map((b) => [b.from, b.to, b.hitMs])).toEqual([[2, 2, undefined], [3, 3, 40]])
  })

  it('turns judgement on and off only at the ends of the active span', () => {
    const skill = spider()
    expect(toggleActive(skill, 5, true)).toEqual({ activeStart: 3, activeEnd: 5, hitFrame: 4 })
    expect(toggleActive(skill, 3, false)).toEqual({ activeStart: 4, activeEnd: 4, hitFrame: 4 })
    expect(toggleActive(skill, 7, true)).toBeNull()
    expect(outsideBoxes({ ...skill, activeStart: 4 })).toHaveLength(1)
  })

  it('finds the first frame touching a target inside the reach', () => {
    const hurt = [{ x: -12, y: -30, width: 24, height: 30 }]
    expect(firstContact(spider(), 40, hurt)).toBe(3)
    const raised = splitBox(editableBoxes(spider()), 'attack', 3, DURATIONS).map((b) => b.from === 3 ? { ...b, box: { x: 22, y: -60, width: 20, height: 12 } } : b)
    expect(firstContact(spider(), 40, hurt, raised)).toBe(4)
    expect(firstContact(spider(), 61, hurt)).toBeNull()
  })

  it('carries a ground point forward from its frame', () => {
    const skill = { ...spider(), anchors: setGround(spider(), { frame: 4, x: 28, y: 0 }) }
    expect(groundAt(skill, 3)).toMatchObject({ x: 0, set: false })
    expect(groundAt(skill, 6)).toMatchObject({ x: 28, y: 0, set: true })
  })
})

describe('앱 미리보기 맞음 장면', () => {
  const lay = layoutStage({ width: 156, height: 80, box: { x0: 24, y0: 19, x1: 116, y1: 79 }, facesLeft: false },
    { width: 80, height: 64, box: { x0: 11, y0: 10, x1: 66, y1: 62 }, facesLeft: false })
  const skill: SkillFile = { ...spider(), activeStart: 4, activeEnd: 4, hitFrame: 4, hitboxes: [{ id: 'attack', from: 4, to: 4, group: 1, box: { x: 8, y: -28, width: 40, height: 28 } }] }

  it('stands the target where the hit-frame attack box overlaps its body box', () => {
    const { layout, apart } = placeTarget(lay, skill, 4, undefined)
    expect(apart).toBeNull()
    const attackRight = layout.attacker.path.hit.hit + 78 + 48
    const bodyLeft = layout.target.x + 40 - 12
    expect(bodyLeft).toBeLessThan(attackRight)
    expect(bodyLeft).toBeGreaterThanOrEqual(attackRight - 4)
    expect(layout.contact.x).toBeGreaterThanOrEqual(bodyLeft)
  })

  it('says so in words when the boxes can never meet', () => {
    const high = { ...skill, hitboxes: [{ id: 'attack', from: 4, to: 4, group: 1, box: { x: 8, y: -70, width: 40, height: 10 } }] }
    expect(placeTarget(lay, high, 4, undefined).apart).toContain('높이가 안 겹침')
  })
})

describe('saveHurtboxes', () => {
  let game: string
  let file: string
  beforeEach(() => {
    game = mkdtempSync(join(tmpdir(), 'wb-hurt-'))
    mkdirSync(join(game, '.workbench'))
    writeFileSync(join(game, '.workbench', 'settings.json'), JSON.stringify({ characterDir: 'assets/characters' }))
    mkdirSync(join(game, 'assets', 'characters', 'knight'), { recursive: true })
    file = join(game, 'assets', 'characters', 'knight', 'asset.json')
    writeFileSync(file, JSON.stringify({ version: 1, displayName: '기사', motions: { idle: { frameWidth: 80, frameHeight: 64, frameCount: 4, loop: true }, walk: { frameWidth: 80, frameHeight: 64, frameCount: 8 } } }))
  })
  afterEach(() => rmSync(game, { recursive: true, force: true }))

  it('replaces one motion’s hurt boxes and keeps every other field', () => {
    const boxes = [{ id: 'body', from: 0, to: 3, box: { x: -10, y: -34, width: 20, height: 34, groundY: 58 } }]
    expect(saveHurtboxes(game, 'knight', 'idle', boxes)).toEqual({ ok: true })
    const saved = JSON.parse(readFileSync(file, 'utf8'))
    expect(saved.displayName).toBe('기사')
    expect(saved.motions.idle).toEqual({ frameWidth: 80, frameHeight: 64, frameCount: 4, loop: true, hurtboxes: boxes })
    expect(saved.motions.walk.hurtboxes).toBeUndefined()
  })

  it('refuses boxes outside the motion, missing motions and paths out of the folder', () => {
    const before = readFileSync(file, 'utf8')
    expect(saveHurtboxes(game, 'knight', 'idle', [{ id: 'body', from: 0, to: 4, box: { x: 0, y: 0, width: 1, height: 1 } }]).ok).toBe(false)
    expect(saveHurtboxes(game, 'knight', 'jump', []).ok).toBe(false)
    expect(saveHurtboxes(game, '../knight', 'idle', []).ok).toBe(false)
    expect(readFileSync(file, 'utf8')).toBe(before)
  })
})
