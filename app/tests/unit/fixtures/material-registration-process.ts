import { saveRegistrationSettings } from '../../../src/main/assets/registrationTransaction'
import fs from 'node:fs'
import { recoverMaterialRegistrations, registerMake, restoreMaterialRegistration } from '../../../src/main/assets/transfer'

const [game, asset, stop] = process.argv.slice(2)
if (stop === 'restore-after-probe-capture') {
  const rename = fs.renameSync
  fs.renameSync = (from, to) => {
    rename(from, to)
    if (String(to).includes('/originals/capture-probe-')) process.kill(process.pid, 'SIGKILL')
  }
  restoreMaterialRegistration(game, asset)
  process.exit()
}
if (stop.startsWith('restart')) {
  if (stop === 'restart-after-capture') {
    const rename = fs.renameSync
    fs.renameSync = (from, to) => {
      rename(from, to)
      if (String(to).includes('/originals/capture-rollback-')) process.kill(process.pid, 'SIGKILL')
    }
  }
  recoverMaterialRegistrations([{ path: game }])
  process.exit()
}
if (stop === 'settings') {
  try {
    saveRegistrationSettings(game, { characterDir: 'other' })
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
