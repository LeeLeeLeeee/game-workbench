import { writeSync } from 'node:fs'
import type { FullConfig, Reporter, Suite } from '@playwright/test/reporter'
import { missingPrereqsMessage, prereqsOf } from './test-prereqs'

/**
 * Before any worker starts: what the chosen checks' files declare (after name filters, shards and the like), all at
 * once. A reporter cannot fail a run by throwing, so it says why on stderr and ends the run itself.
 */
export default class PrereqReporter implements Reporter {
  onBegin(_config: FullConfig, suite: Suite): void {
    const files = [...new Set(suite.allTests().map((test) => test.location.file))]
    const message = missingPrereqsMessage(prereqsOf(files))
    if (!message) return
    writeSync(2, `\n${message}\n`)
    process.exit(1)
  }

  printsToStdio(): boolean {
    return false
  }
}
