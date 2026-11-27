import { registerMake } from '../../../src/main/assets/transfer'

const [game, asset, stop] = process.argv.slice(2)
const result = registerMake(game, asset, { checkpoint: phase => {
  if (phase === stop) process.kill(process.pid, 'SIGKILL')
} })
process.stderr.write(JSON.stringify(result))
process.exitCode = result.ok ? 0 : 1
