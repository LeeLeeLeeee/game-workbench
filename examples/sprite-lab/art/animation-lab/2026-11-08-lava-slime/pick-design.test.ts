// Task-local, NOT run by the worker: lets the manager record the 01-design pick through the app's own use case
// (decisions.json), the same call the "후보 고르기" button makes. PICK is required; nothing is chosen here.
//   cd app && PICK=01-design/design-v2.main.png npx vitest run --config ../examples/sprite-lab/art/animation-lab/2026-11-08-lava-slime/vitest.create.config.js pick-design
import { createMakeStore } from '/Users/iyeonghyeon/agent-lab/game-workbench/app/src/main/maker/store'
import { pickCandidate } from '/Users/iyeonghyeon/agent-lab/game-workbench/app/src/main/maker/usecases'

const GAME = '/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab'

describe('record the 01-design pick for slime_lava', () => {
  it('writes the pick decision', () => {
    const choice = process.env.PICK
    expect(choice, 'set PICK=01-design/design-v1.main.png or 01-design/design-v2.main.png').toBeTruthy()
    expect(pickCandidate(createMakeStore(GAME), 'slime_lava', '01-design', choice as string, new Date().toISOString())).toEqual({ ok: true })
  })
})
