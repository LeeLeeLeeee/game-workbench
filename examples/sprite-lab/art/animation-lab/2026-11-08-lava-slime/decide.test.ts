// Task-local runner (authorized for THIS asset only): records the ordinary make gate decisions through the app's real use
// cases, the same calls the "확정" button makes. STEP is required.
//   cd app && STEP=04-touch npx vitest run --config ../examples/sprite-lab/art/animation-lab/2026-11-08-lava-slime/vitest.create.config.js decide
import { createMakeStore } from '/Users/iyeonghyeon/agent-lab/game-workbench/app/src/main/maker/store'
import { confirmGate } from '/Users/iyeonghyeon/agent-lab/game-workbench/app/src/main/maker/usecases'
import type { StepId } from '/Users/iyeonghyeon/agent-lab/game-workbench/app/src/shared/maker/steps'

const GAME = '/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab'

describe('confirm a slime_lava gate', () => {
  it('writes the confirm decision', () => {
    const step = process.env.STEP
    expect(step, 'set STEP=04-touch | 05-joints | 06-parts').toBeTruthy()
    expect(confirmGate(createMakeStore(GAME), 'slime_lava', step as StepId, new Date().toISOString())).toEqual({ ok: true })
  })
})
