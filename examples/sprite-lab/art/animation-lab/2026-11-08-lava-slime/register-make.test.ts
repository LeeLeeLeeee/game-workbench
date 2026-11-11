// Task-local runner (authorized for THIS asset only): registers the finished make asset through the app's real registerMake
// (the same call as the 등록 button). It refuses unless every step and gate is done, and never overwrites an existing asset.
import { registerMake } from '/Users/iyeonghyeon/agent-lab/game-workbench/app/src/main/assets/transfer'

const GAME = '/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab'

describe('register slime_lava', () => {
  it('copies the finished result into the game characterDir', () => {
    const result = registerMake(GAME, 'slime_lava')
    console.log('registerMake', JSON.stringify(result))
    expect(result).toEqual({ ok: true })
  })
})
