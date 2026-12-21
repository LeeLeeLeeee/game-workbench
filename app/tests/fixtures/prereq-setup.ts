import type { TestProject } from 'vitest/node'
import { checkPrereqsOf } from './test-prereqs'

/** Before any check runs: what the chosen test files need, all at once (see test-prereqs). */
export function setup(project: TestProject): void {
  if (project.config.testNamePattern) return
  try {
    checkPrereqsOf(project.vitest.state.getPaths())
  } catch (error) {
    // Vitest fails to source-map a global setup's stack and prints that failure instead; the message is the point.
    const message = (error as Error).message
    throw Object.assign(new Error(message), { stack: message })
  }
}
