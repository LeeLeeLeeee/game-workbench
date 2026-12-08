import { saveHurtboxes } from '../../../src/main/assets/hurtboxes'
import { saveRegistrationSettings } from '../../../src/main/assets/registrationTransaction'
import { registerMake } from '../../../src/main/assets/transfer'
import type { FrameBox } from '../../../src/shared/combat'

const [game, action, arg, data] = process.argv.slice(2)
try {
  const result = action === 'hurt' ? saveHurtboxes(game, arg, data, JSON.parse(process.env.WB_TEST_BOXES ?? '[]') as FrameBox[])
    : action === 'register' ? registerMake(game, arg, { approval: data || undefined })
    : (saveRegistrationSettings(game, { characterDir: arg }), { ok: true })
  process.stdout.write(JSON.stringify(result))
} catch (error) {
  process.stdout.write(JSON.stringify({ ok: false, message: String(error) }))
}
