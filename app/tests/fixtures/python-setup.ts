import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, delimiter, dirname, join } from 'node:path'
import type { TestProject } from 'vitest/node'

export function setup({ config }: TestProject): () => void {
  return prependTestPython(config.env.WB_TEST_PYTHON!)
}

export function prependTestPython(python: string): () => void {
  const originalPath = process.env.PATH
  const dirs = [dirname(python), originalPath]
  let shimDir: string | undefined
  if (basename(python) !== 'python3') {
    // Forward to the exact override even if it has a different name, preserving virtual environments.
    shimDir = mkdtempSync(join(tmpdir(), 'wb-test-python-'))
    const quoted = "'" + python.replaceAll("'", "'\\''") + "'"
    writeFileSync(join(shimDir, 'python3'), '#!/bin/sh\nexec ' + quoted + ' "$@"\n', { mode: 0o755 })
    dirs.unshift(shimDir)
  }
  process.env.PATH = dirs.filter(Boolean).join(delimiter)
  return () => {
    if (originalPath === undefined) delete process.env.PATH
    else process.env.PATH = originalPath
    if (shimDir) rmSync(shimDir, { recursive: true, force: true })
  }
}
