// Task-local runner (authorized for THIS asset): registers the finished make asset through the app's real registerMake.
import { registerMake } from '/Users/iyeonghyeon/agent-lab/game-workbench/app/src/main/assets/transfer'

describe('register bat_cave', () => {
  it('copies the finished result into the game characterDir', () => {
    const result = registerMake('/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab', 'bat_cave')
    console.log('registerMake', JSON.stringify(result))
    expect(result).toEqual({ ok: true })
  })
})
