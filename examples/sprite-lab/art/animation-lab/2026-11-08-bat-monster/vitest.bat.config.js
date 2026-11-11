// Task-local runner config for the bat_cave runners in this folder (same approach as the lava slime).
export default {
  root: '/Users/iyeonghyeon/agent-lab/game-workbench/app',
  test: {
    globals: true,
    dir: '/Users/iyeonghyeon/agent-lab/game-workbench/examples/sprite-lab/art/animation-lab/2026-11-08-bat-monster',
    include: ['bat-create-make.test.ts', 'bat-decide.test.ts', 'bat-register.test.ts', 'bat-create-animations.test.ts']
  }
}
