import { describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import motionNames from '../../src/shared/motionNames.json'
import { combatMotionLine, idleMotion, motionUse } from '../../src/shared/motionUse'
import { readMotionNameRules } from '../../src/main/assets/playAssets'

describe('motion use (1-1)', () => {
  it('counts aixel motions named in Korean as the game motions', () => {
    expect(combatMotionLine([{ name: '기준그림' }, { name: '걷기' }], motionNames)).toBe('대기 없음, 걷기 있음, 공격 없음')
    expect(combatMotionLine([{ name: '서 있기' }, { name: '공격' }], motionNames)).toBe('대기 있음, 걷기 없음, 공격 있음')
  })

  it('keeps older bundles with English names and direction motions by `of`', () => {
    expect(combatMotionLine([{ name: 'idle' }, { name: 'Walk' }, { name: 'attack-left', of: 'attack' }], motionNames)).toBe('대기 있음, 걷기 있음, 공격 있음')
    expect(motionUse('뛰기', motionNames)).toBeNull()
  })

  it('prefers an idle name, then a direction of idle, the base picture and the first motion', () => {
    const first = { name: '공격' }, base = { name: '기준그림' }
    const facing = { name: '왼쪽', of: '대기' }, standing = { name: '서 있기' }
    expect(idleMotion([first, base, facing, standing])).toBe(standing)
    expect(idleMotion([first, base, facing])).toBe(facing)
    expect(idleMotion([first, base])).toBe(base)
    expect(idleMotion([first])).toBe(first)
    expect(idleMotion([])).toBeUndefined()
  })

  it('counts shooting as attack in the asset summary', () => {
    expect(combatMotionLine([{ name: 'shot-left', of: 'ShoOT' }], motionNames)).toBe('대기 없음, 걷기 없음, 공격 있음')
  })

  it('validates every list and normalizes their names', () => {
    const folder = mkdtempSync(join(tmpdir(), 'wb-motion-names-'))
    const file = join(folder, 'motionNames.json')
    try {
      for (const [field, value, label] of [
        ['idle', undefined, '대기'], ['walk', null, '걷기'], ['attack', [3], '공격'], ['shoot', [], '쏘기'], ['hurt', undefined, '맞기'], ['die', [' '], '쓰러지기']
      ] as const) {
        writeFileSync(file, JSON.stringify({ ...motionNames, [field]: value }))
        expect(readMotionNameRules(file)).toEqual({
          error: `동작 이름 규칙 · ${label} 이름 목록에는 비어 있지 않은 이름이 필요합니다.`
        })
      }
      writeFileSync(file, JSON.stringify({ ...motionNames, attack: [' Strike '], idle: ['대기'.normalize('NFD')] }))
      const result = readMotionNameRules(file)
      if ('error' in result) throw new Error(result.error)
      expect(motionUse('sTRIKE', result.rules)).toBe('attack')
      expect(motionUse('대기', result.rules)).toBe('idle')
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  })
})
