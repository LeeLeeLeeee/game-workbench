// Task-local runner (authorized for THIS asset only, NOT executed yet): publishes the three finished slime_lava animation
// requests through the app's real publishAnimation (the same call as the 동작으로 등록 button), one after another, and records
// exactly what it returns. It never writes asset.json or published.json itself. Guarded: it does nothing unless
// PUBLISH_SLIME_LAVA=yes. The first failure stops the run; later motions are recorded as not attempted.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { publishAnimation } from '/Users/iyeonghyeon/agent-lab/game-workbench/app/src/main/assets/animation'
import type { AnimationResult } from '/Users/iyeonghyeon/agent-lab/game-workbench/app/src/shared/animation'

const GAME = '/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab'
const REPO = '/Users/iyeonghyeon/agent-lab/game-workbench'
const ASSET = 'slime_lava'
const DIR = '/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-lava-slime'
const NOT_ATTEMPTED = 'not attempted: an earlier publish failed'

interface Row { motion: string; id: string; result: AnimationResult | typeof NOT_ATTEMPTED; at: string | null }

describe('publish slime_lava animations', () => {
  it.runIf(process.env.PUBLISH_SLIME_LAVA === 'yes')('publishes idle, walk, attack in order', () => {
    const requests = JSON.parse(readFileSync(join(DIR, 'animation-requests.json'), 'utf8')) as Record<string, { id: string }>
    const startedAt = new Date().toISOString()
    const rows: Row[] = []
    let failed = false
    for (const motion of ['idle', 'walk', 'attack']) {
      const { id } = requests[motion]
      if (failed) {
        rows.push({ motion, id, result: NOT_ATTEMPTED, at: null })
        continue
      }
      const result = publishAnimation(GAME, ASSET, id, REPO)
      rows.push({ motion, id, result, at: new Date().toISOString() })
      failed = !result.ok
    }
    writeFileSync(join(DIR, 'publication-result.json'), JSON.stringify({ game: 'sprite-lab', asset: ASSET, startedAt, finishedAt: new Date().toISOString(), results: rows }, null, 2) + '\n')
    console.log(JSON.stringify(rows))
    expect(rows.every((r) => typeof r.result !== 'string' && r.result.ok), 'a publish failed; see publication-result.json').toBe(true)
  })
})
