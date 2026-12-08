// The kinds of agent targets the app has, in the order 할 일 lists them: rooms and experiment attempts.
import { createTargetRegistry, type TargetRegistry } from './agents/targetRegistry'
import { experimentTarget } from './gym/experimentTarget'
import { makeTarget } from './maker/agentTarget'

export function defaultTargets(): TargetRegistry {
  const targets = createTargetRegistry()
  targets.register(makeTarget)
  targets.register(experimentTarget)
  return targets
}
