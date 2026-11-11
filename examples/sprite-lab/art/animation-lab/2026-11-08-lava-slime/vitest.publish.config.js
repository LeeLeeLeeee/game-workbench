// Isolated config: includes ONLY publish-animations.test.ts, so none of the create/register/decide/pick runners can rerun.
export default {
  root: '/Users/iyeonghyeon/agent-lab/game-workbench/app',
  test: {
    globals: true,
    dir: '/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-lava-slime',
    include: ['publish-animations.test.ts']
  }
}
