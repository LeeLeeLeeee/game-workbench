// Task-local runner (authorized for THIS asset only): creates the three animation requests through the app's real
// createAnimation use case (the same call as the 동작 요청 button). Source = the registered, confirmed base 기준그림 frame 0.
import { createHash } from 'node:crypto'
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createAnimation } from '/Users/iyeonghyeon/agent-lab/game-workbench/app/src/main/assets/animation'
import { makeDir } from '/Users/iyeonghyeon/agent-lab/game-workbench/app/src/main/maker/store'

const GAME = '/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab'
const ASSET = 'slime_lava'
const OUT = '/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-lava-slime/animation-requests.json'
const base = { sourceMotion: '기준그림', sourceFrame: 0, frameCount: 8, direction: 'right (오른쪽을 봄)', route: 'sheet' as const }

const requests = [
  { motion: 'idle', durationMs: 160, loop: true,
    brief: '느리고 묵직한 호흡과 열 맥동의 조용한 대기. 몸은 바닥에 붙은 채 키가 1~3칸 늘었다 줄고 폭이 반대로 변하며, 노란 균열과 핵의 빛이 호흡에 맞춰 약하게 밝아졌다 어두워진다. 돌껍질 셋은 몸에 붙어 함께 움직이고 눈은 계속 오른쪽을 본다. 홉·이동·팔다리·불꽃·입자 없음.' },
  { motion: 'walk', durationMs: 100, loop: true,
    brief: '제자리 홉 이동: 웅크림 → 밀어내기 → 상승하며 늘어남 → 정점 → 하강 → 착지 찌그러짐 → 반동 → 안정·다음 홉 준비. 공중 구간에는 바닥과 투명한 틈이 분명해야 하고 착지는 묵직하게. 팔다리·발 없음, 게임 내 이동은 코드가 처리. 돌껍질 셋의 위치·눈·어두운 눈구멍 유지.' },
  { motion: 'attack', durationMs: 90, loop: false,
    brief: '몸을 말아 뒤로 기울임 → 깊은 웅크림 → 앞으로 가속 → 오른쪽으로 몸통 박기 → 납작하게 눌린 충격 → 반동 → 회복 → 준비 자세. 홉·대기와 구별되는 수평 돌진 중심의 한 번 재생 동작이며 회복까지 읽혀야 한다. 불꽃·팔·파편·이펙트 없음.' }
]

describe('create slime_lava animation requests', () => {
  it('creates idle, walk and attack requests', () => {
    const out: Record<string, unknown> = {}
    for (const r of requests) {
      const result = createAnimation(GAME, ASSET, { ...base, ...r })
      expect(result.ok, JSON.stringify(result)).toBe(true)
      if (!result.ok) return
      const dir = join(makeDir(GAME), '.animations', createHash('sha256').update(ASSET).digest('hex').slice(0, 16), result.id)
      expect(existsSync(join(dir, 'request.json'))).toBe(true)
      out[r.motion] = { id: result.id, dir }
    }
    writeFileSync(OUT, JSON.stringify(out, null, 2) + '\n')
    console.log(JSON.stringify(out))
  })
})
