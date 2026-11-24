// The kinds of agent targets the app has, in the order 할 일 lists them: makes, animation requests, experiment attempts.
import { createTargetRegistry, type TargetRegistry } from './agents/targetRegistry'
import { animationTarget } from './assets/animationTarget'
import { experimentTarget } from './gym/experimentTarget'
import { makeTarget } from './maker/agentTarget'

export function defaultTargets(): TargetRegistry {
  const targets = createTargetRegistry()
  targets.register(makeTarget)
  targets.register(animationTarget)
  targets.register(experimentTarget)
  return targets
}
