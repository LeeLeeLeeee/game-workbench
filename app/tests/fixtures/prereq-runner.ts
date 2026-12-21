import { readFileSync } from 'node:fs'
import { it, TestRunner } from 'vitest'
import { declaredPrereqs, prereqState, skipReason } from './test-prereqs'

/**
 * A file whose declared prerequisite is missing reaches here only when the run allows that (prereq-setup stops it
 * otherwise). Nothing in it runs, not even its top level or a beforeAll that would use the prerequisite: it stands as one
 * skipped check that says why.
 */
export default class PrereqRunner extends TestRunner {
  importFile(filepath: string, source: Parameters<TestRunner['importFile']>[1]): unknown {
    if (source !== 'collect') return super.importFile(filepath, source)
    const { skipped } = prereqState(declaredPrereqs(readFileSync(filepath, 'utf8')))
    if (skipped.length === 0) return super.importFile(filepath, source)
    it.skip(skipReason(skipped), () => {})
    return undefined
  }
}
