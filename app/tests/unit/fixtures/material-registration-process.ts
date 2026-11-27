import { saveRegistrationSettings } from '../../../src/main/assets/registrationTransaction'
import { readSettings } from '../../../src/main/workbench'
import { registerMake, restoreMaterialRegistration } from '../../../src/main/assets/transfer'

const [game, asset, stop] = process.argv.slice(2)
if (stop === 'settings') {
  try {
    saveRegistrationSettings(game, { ...readSettings(game), characterDir: 'other' })
    process.stdout.write(JSON.stringify({ ok: true }))
  } catch (error) {
    process.stdout.write(JSON.stringify({ ok: false, message: String(error) }))
  }
  process.exit()
}
const result = stop === 'restore' ? restoreMaterialRegistration(game, asset) : registerMake(game, asset, { checkpoint: phase => {
  if (phase === stop) process.kill(process.pid, 'SIGKILL')
} })
const output = (stop === 'restore' ? process.stdout : process.stderr)
output.write(JSON.stringify(result))
process.exitCode = result.ok ? 0 : 1
