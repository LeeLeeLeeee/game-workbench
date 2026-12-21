import { readFileSync } from 'node:fs'
import { it, TestRunner, type RunnerTask, type RunnerTestFile } from 'vitest'
import { declaredPrereqs, prereqState, skipReason } from './test-prereqs'

const hasSelectedTest = (task: RunnerTask): boolean =>
  task.mode === 'run' && (task.type === 'test' || task.tasks.some(hasSelectedTest))

function skip(task: RunnerTask): void {
  if (task.mode !== 'run') return
  task.mode = 'skip'
  task.result = { state: 'skip' }
  if (task.type === 'suite') task.tasks.forEach(skip)
}

export default class PrereqRunner extends TestRunner {
  async importFile(filepath: string, source: Parameters<TestRunner['importFile']>[1]): Promise<unknown> {
    if (source !== 'collect') return super.importFile(filepath, source)
    if (this.config.testNamePattern) {
      // Vitest applies the name filter after loading the file. Defer missing-prerequisite errors until then.
      process.env.WB_TEST_COLLECT_NAMES = String(process.pid)
      try {
        return await super.importFile(filepath, source)
      } finally {
        delete process.env.WB_TEST_COLLECT_NAMES
      }
    }

    const { skipped } = prereqState(declaredPrereqs(readFileSync(filepath, 'utf8')))
    if (!skipped.length) return super.importFile(filepath, source)
    it.skip(skipReason(skipped), () => {})
  }

  onBeforeRunFiles(files: RunnerTestFile[]): void {
    if (!this.config.testNamePattern) return
    for (const file of files) {
      if (!hasSelectedTest(file)) continue
      const { skipped, blocking } = prereqState(declaredPrereqs(readFileSync(file.filepath, 'utf8')))
      if (blocking) file.result = { state: 'fail', errors: [{ name: 'Error', message: blocking }] }
      else if (skipped.length) {
        const reason = skipReason(skipped)
        console.warn(`${file.name}: ${reason}`)
        skip(file)
      }
    }
  }
}
