import * as names from '../shared/motionUse'

export { MOTION_USE_LABEL } from '../shared/motionUse'

let loaded: names.MotionNameRulesResult | undefined
const motionNameRules = () => loaded ??= window.wb.motionNameRules()

export function motionUse(name: Parameters<typeof names.motionUse>[0]): names.MotionUse | null {
  const result = motionNameRules()
  return 'rules' in result ? names.motionUse(name, result.rules) : null
}

export function findMotionFor<T extends { name: string; of?: string | null }>(motions: readonly T[], use: names.MotionUse): T | undefined {
  const result = motionNameRules()
  return 'rules' in result ? names.findMotionFor(motions, use, result.rules) : undefined
}

export function combatMotionLine(motions: Parameters<typeof names.combatMotionLine>[0]): string {
  const result = motionNameRules()
  return 'rules' in result ? names.combatMotionLine(motions, result.rules) : result.error
}
