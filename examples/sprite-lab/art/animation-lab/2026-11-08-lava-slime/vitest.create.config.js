// Task-local runner config: lets vitest execute create-make-slime-lava.test.ts against the app's real usecases.
export default {
  root: '/Users/iyeonghyeon/agent-lab/game-workbench/app',
  test: {
    globals: true,
    dir: '/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-lava-slime',
    include: ['create-make-slime-lava.test.ts', 'pick-design.test.ts', 'decide.test.ts', 'register-make.test.ts', 'create-animations.test.ts']
  }
}
