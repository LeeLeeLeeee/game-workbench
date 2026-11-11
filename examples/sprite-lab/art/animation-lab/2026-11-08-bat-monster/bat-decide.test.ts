// Task-local runner (authorized for THIS asset): records the ordinary bat_cave gate decisions through the app's real use cases.
//   PICK=01-design/design-v1.main.png  -> pickCandidate        STEP=04-touch|05-joints|06-parts -> confirmGate
import { createMakeStore } from '/Users/iyeonghyeon/agent-lab/game-workbench/app/src/main/maker/store'
import { confirmGate, pickCandidate } from '/Users/iyeonghyeon/agent-lab/game-workbench/app/src/main/maker/usecases'
import type { StepId } from '/Users/iyeonghyeon/agent-lab/game-workbench/app/src/shared/maker/steps'

const GAME = '/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab'
const CHAR = 'bat_cave'

describe('bat_cave gate decision', () => {
  it('records the decision', () => {
    const store = createMakeStore(GAME)
    const now = new Date().toISOString()
    const { PICK, STEP } = process.env
    expect(Boolean(PICK) !== Boolean(STEP), 'set exactly one of PICK or STEP').toBe(true)
    const result = PICK ? pickCandidate(store, CHAR, '01-design', PICK, now) : confirmGate(store, CHAR, STEP as StepId, now, process.env.REASON ?? '')
    expect(result).toEqual({ ok: true })
  })
})
