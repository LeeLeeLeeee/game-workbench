import { describe, expect, it } from 'vitest'
import { attackAt, attacksAt, fighterStats, phaseHp, readCharacterSettings, readCharacterSettingsFile, withCharacterSettings, type CharacterSettings } from '../../src/shared/characterSettings'

const boss: CharacterSettings = {
  motions: { idle: '대기', move: '걷기' }, hp: 20, speed: 30, sight: 12.5, shadow: true,
  attacks: [{ skill: 'stomp', to: 3 }, { skill: 'throw', to: 12 }],
  phases: [{ belowPercent: 50, attacks: [{ skill: 'rage', to: 6 }] }, { belowPercent: 20, attacks: [] }]
}
const hero: CharacterSettings = { keys: { Z: 'skill-1', Shift: 'roll' }, auto: 'orbit', fly: true, nearMiss: { enabled: true, cells: 0.5, effect: 'spark', sound: 'ping' } }
const dust: CharacterSettings = { hp: 1, touch: true }

describe('reading', () => {
  it('reads every value as written', () => {
    const problems: string[] = []
    expect(readCharacterSettingsFile({ version: 1, characters: { giant: boss, hunter: hero, dust } }, problems)).toEqual({ giant: boss, hunter: hero, dust })
    expect(problems).toEqual([])
  })

  it('has no characters without a file, and says why when it cannot read one', () => {
    const none: string[] = []
    expect(readCharacterSettingsFile(undefined, none)).toEqual({})
    expect(none).toEqual([])
    for (const raw of [[], { version: 2, characters: {} }, { version: 1 }]) {
      const problems: string[] = []
      expect(readCharacterSettingsFile(raw, problems)).toEqual({})
      expect(problems).toHaveLength(1)
    }
  })

  it.each([
    ['landEffect', '../bad'], ['hp', 0], ['hp', 10000], ['hp', 1.5], ['speed', 601], ['sight', 0], ['sight', 1.2], ['sight', 99.5], ['auto', '../x'], ['shadow', false], ['fly', 1], ['touch', false], ['touch', 2],
    ['attacks', [{ skill: 'a', to: 3 }, { skill: 'b', to: 3 }]], ['attacks', Array.from({ length: 9 }, (_, i) => ({ skill: 'a', to: i + 1 }))],
    ['attacks', [{ to: 3 }]], ['phases', [{ belowPercent: 50, attacks: [] }, { belowPercent: 50, attacks: [] }]],
    ['phases', [{ belowPercent: 100, attacks: [] }]], ['phases', [{ belowPercent: 50 }]]
  ])('leaves out only the wrong value: %s %j', (key, value) => {
    const problems: string[] = []
    expect(readCharacterSettings({ motions: { move: '뛰기' }, [key]: value }, problems)).toEqual({ motions: { move: '뛰기' } })
    expect(problems.length).toBeGreaterThan(0)
  })

  it('leaves out one wrong key or motion name and keeps the rest', () => {
    const problems: string[] = []
    expect(readCharacterSettings({ keys: { Z: 'skill-1', X: 3, R: 'roll' }, motions: { move: '../뛰기', hit: '맞기' } }, problems))
      .toEqual({ keys: { Z: 'skill-1' }, motions: { hit: '맞기' } })
    expect(problems).toHaveLength(2)
  })
})

describe('saving', () => {
  it('writes no file while nothing is set', () => {
    expect(withCharacterSettings(undefined, 'spear', {})).toBeUndefined()
  })

  it('changes one character, keeps names it does not know, and leaves out what was put back', () => {
    const raw = { version: 1, note: 'game', characters: { spear: { hp: 4, speed: 50, later: [1] }, giant: boss } }
    const before = structuredClone(raw)
    expect(withCharacterSettings(raw, 'spear', { hp: 6 })).toEqual({ version: 1, note: 'game', characters: { spear: { hp: 6, later: [1] }, giant: boss } })
    expect(raw).toEqual(before)
    expect(withCharacterSettings({ version: 1, characters: { spear: { hp: 4 } } }, 'spear', {})).toEqual({ version: 1, characters: {} })
  })

  it('gives back the same bytes when nothing changed', () => {
    const raw = { note: 1, version: 1, characters: { giant: { later: 1, ...boss }, hunter: hero } }
    const { giant } = readCharacterSettingsFile(raw)
    expect(JSON.stringify(withCharacterSettings(raw, 'giant', giant))).toBe(JSON.stringify(raw))
  })

  it('W216: turns hurting by touch on and off', () => {
    const raw = { version: 1, characters: { dust: { hp: 1 } } }
    const on = withCharacterSettings(raw, 'dust', dust)
    expect(on).toEqual({ version: 1, characters: { dust } })
    expect(withCharacterSettings(on, 'dust', { hp: 1 })).toEqual(raw)
  })

  it('refuses to replace a file or a value it cannot read', () => {
    expect(() => withCharacterSettings({ version: 2, characters: {} }, 'spear', { hp: 6 })).toThrow('읽을 수 없습니다')
    expect(() => withCharacterSettings({ version: 1, characters: { giant: { hp: 'many' } } }, 'spear', { hp: 6 })).toThrow('giant.hp')
    expect(() => withCharacterSettings(undefined, 'spear', { hp: 0 })).toThrow('hp')
  })

  it('takes any registered name', () => {
    const file = withCharacterSettings(undefined, '__proto__', { hp: 6 })
    expect(readCharacterSettingsFile(JSON.parse(JSON.stringify(file)))).toHaveProperty(['__proto__'], { hp: 6 })
  })
})

describe('what a placed character plays with', () => {
  it('keeps the numbers used so far when nothing is set', () => {
    expect(fighterStats('player')).toMatchObject({ hp: 5, speed: 80 })
    expect(fighterStats('enemy')).toEqual({ hp: 3, speed: 40, patrolSpeed: 24, sight: 5, thrownSight: 12 })
    expect(fighterStats('boss')).toEqual({ hp: 10, speed: 40, patrolSpeed: 24, sight: 5, thrownSight: 12 })
  })

  it('takes each value from the room, then the character, then the default', () => {
    expect(fighterStats('enemy', { hp: 8, speed: 100 }, { hp: 2 })).toEqual({ hp: 2, speed: 100, patrolSpeed: 60, sight: 5, thrownSight: 12 })
    expect(fighterStats('enemy', { sight: 9 }, { sight: 2 })).toMatchObject({ sight: 2, thrownSight: 2 })
    expect(fighterStats('player', { hp: 8 }, { hp: 2 }).hp).toBe(8)
    expect(fighterStats('enemy', { speed: 40 }).patrolSpeed).toBe(24)
  })

  it('notices as far as its farthest attack when only the attacks are set', () => {
    expect(fighterStats('boss', { attacks: boss.attacks })).toMatchObject({ sight: 12, thrownSight: 12 })
    expect(fighterStats('enemy', { attacks: [] })).toMatchObject({ sight: 5, thrownSight: 5 })
  })

  it('changes phase exactly at the boundary, also when a room changes the health', () => {
    expect([phaseHp(10, 50), phaseHp(3, 33), phaseHp(1, 1), phaseHp(6, 50)]).toEqual([5, 1, 1, 3])
    const skillAt = (hp: number, max: number) => attacksAt(boss, hp, max)?.map(({ skill }) => skill)
    expect(skillAt(11, 20)).toEqual(['stomp', 'throw'])
    expect(skillAt(10, 20)).toEqual(['rage'])
    expect(skillAt(4, 20)).toEqual([])
    expect(skillAt(3, 6)).toEqual(['rage'])
    expect(attacksAt({}, 1, 10)).toBeUndefined()
  })

  it('uses the first attack that reaches, and none beyond the last', () => {
    expect(attackAt(boss.attacks!, 3)?.skill).toBe('stomp')
    expect(attackAt(boss.attacks!, 3.1)?.skill).toBe('throw')
    expect(attackAt(boss.attacks!, 12.1)).toBeUndefined()
  })
})
