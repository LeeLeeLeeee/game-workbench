import { test } from '@playwright/test'
import { prereqState, skipReason, type PrereqName } from './test-prereqs'

/**
 * Declares what this screen-check file needs, at its top level (see test-prereqs). Playwright's main process reads every
 * file before filtering by name, so a missing prerequisite stops the run there only through prereq-reporter, which sees
 * the checks actually chosen. A worker that loads a file whose prerequisite is missing still fails it (when a
 * --reporter option leaves the check out); one the run allows to be missing skips the file's checks.
 */
export function requirePrereqs<N extends PrereqName>(...names: N[]): Record<N, string | undefined> {
  const { values, skipped, blocking } = prereqState(names)
  if (blocking && process.env.TEST_WORKER_INDEX !== undefined) throw new Error(blocking)
  test.skip(skipped.length > 0, skipReason(skipped))
  return values
}
