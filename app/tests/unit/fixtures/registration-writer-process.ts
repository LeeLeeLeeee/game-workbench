import fs from 'node:fs'
import { basename } from 'node:path'
import { publishAnimation } from '../../../src/main/assets/animation'
import { saveHurtboxes } from '../../../src/main/assets/hurtboxes'
import { saveRegistrationSettings } from '../../../src/main/assets/registrationTransaction'
import { registerMake } from '../../../src/main/assets/transfer'
import type { FrameBox } from '../../../src/shared/combat'

const [game, action, arg, data] = process.argv.slice(2)
if (action === 'crash-after-sheet') {
  const link = fs.linkSync
  fs.linkSync = (from, to) => {
    link(from, to)
    if (basename(String(to)) === 'attack.png') process.exit(77)
  }
}
if (action === 'crash-after-manifest') {
  const rename = fs.renameSync
  fs.renameSync = (from, to) => {
    rename(from, to)
    if (basename(String(to)) === 'asset.json') process.exit(77)
  }
}
try {
  const result = action === 'publish' || action.startsWith('crash-') ? publishAnimation(game, arg, data, '/repo')
    : action === 'hurt' ? saveHurtboxes(game, arg, data, JSON.parse(process.env.WB_TEST_BOXES ?? '[]') as FrameBox[])
    : action === 'register' ? registerMake(game, arg, { approval: data || undefined })
    : (saveRegistrationSettings(game, { characterDir: arg }), { ok: true })
  process.stdout.write(JSON.stringify(result))
} catch (error) {
  process.stdout.write(JSON.stringify({ ok: false, message: String(error) }))
}
