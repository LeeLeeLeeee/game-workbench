// Task-local runner (authorized for THIS asset): creates the three bat_cave animation requests through the app's real
// createAnimation use case (same call as the 동작 요청 button), from the registered confirmed base 기준그림 frame 0.
import { createHash } from 'node:crypto'
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createAnimation } from '/Users/iyeonghyeon/agent-lab/game-workbench/app/src/main/assets/animation'
import { makeDir } from '/Users/iyeonghyeon/agent-lab/game-workbench/app/src/main/maker/store'

const GAME = '/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab'
const ASSET = 'bat_cave'
const OUT = '/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-bat-monster/animation-requests.json'
const base = { sourceMotion: '기준그림', sourceFrame: 0, frameCount: 8, direction: 'right (오른쪽을 봄)', route: 'sheet' as const }

const requests = [
  { motion: 'idle', durationMs: 160, loop: true,
    brief: '제자리에서 떠 있는 박쥐의 느리고 조용한 날갯짓. 올림 → 활짝 펼침 → 내림 → 접힘 → 다시 올림이 읽히고 가슴은 가볍게 위아래로 흔들린다(작은 진폭, 이동 없음). 양쪽 날개·두 귀·눈 한 쌍·작은 발 둘은 모든 컷에서 유지. 반복.' },
  { motion: 'walk', durationMs: 90, loop: true,
    brief: '비행 이동(표시 이름 비행, 앱 키는 walk): 다리로 걷지 않고 날갯짓으로 나아가는 제자리 비행. 강한 다운스트로크, 몸이 약간 앞으로 기욺, 날개를 접어 올리는 회복 업스트로크, 몸이 공기를 잡아 떠올랐다 안정. 게임 내 이동은 코드가 처리. 양쪽 날개·귀·눈·발 유지. 반복.' },
  { motion: 'attack', durationMs: 90, loop: false,
    brief: '날개를 뒤로 당기고 머리를 숙여 예비 → 앞·대각선 아래로 급강하하며 입을 벌려 송곳니가 보이는 깨물기 → 타격 → 날개를 펴 제동 → 회복 → 같은 대기 호버 자세. 빔·투사체·이펙트 없음. 몸 부피를 유지하고 머리가 커지지 않음. 한 번 재생.' }
]

describe('create bat_cave animation requests', () => {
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
