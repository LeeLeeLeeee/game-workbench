import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { prependTestPython } from '../fixtures/python-setup'
import { findTestPython, testPythonCandidates, useTestPython } from '../fixtures/test-python.mjs'

let home: string
beforeEach(() => { home = mkdtempSync(join(tmpdir(), 'test-python-')) })
afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(home, { recursive: true, force: true })
})

function writePython(path: string, version = '3 10'): void {
  writeFileSync(path, [
    '#!/bin/sh',
    '[ "$1" = "-c" ] || exit 1',
    'case "$2" in "import PIL, numpy"*)',
    `  printf "%s\\n%s\\n" "${version}" "$0" ;;`,
    '*) exit 1 ;;',
    'esac',
    ''
  ].join('\n'), { mode: 0o755 })
}

it('tries PATH, newest pyenv versions, and the two install paths in order when unset', () => {
  const versions = join(home, '.pyenv', 'versions')
  for (const version of ['3.9.12', '3.13.5', '3.13.12']) {
    mkdirSync(join(versions, version), { recursive: true })
  }
  expect(testPythonCandidates(undefined, home)).toEqual([
    'python3',
    join(versions, '3.13.12', 'bin', 'python3'),
    join(versions, '3.13.5', 'bin', 'python3'),
    join(versions, '3.9.12', 'bin', 'python3'),
    '/opt/homebrew/bin/python3',
    '/usr/local/bin/python3'
  ])
})

it('skips missing commands and failed imports, then uses the first passing candidate', () => {
  const missing = join(home, 'missing')
  const noModules = join(home, 'no-modules')
  const first = join(home, 'first')
  const later = join(home, 'later')
  writeFileSync(noModules, '#!/bin/sh\nexit 1\n', { mode: 0o755 })
  writePython(first)
  writePython(later)
  expect(findTestPython([missing, noModules, first, later])).toBe(first)
  expect(findTestPython([later, first])).toBe(later)
  expect(findTestPython([missing, noModules])).toBeUndefined()
})

it('reports the configured path if it fails even when PATH has a usable Python', () => {
  const missing = join(home, 'missing python')
  const fallback = join(home, 'python3')
  writePython(fallback)
  vi.stubEnv('PATH', home)
  vi.stubEnv('WB_TEST_PYTHON', missing)
  vi.stubEnv('WB_TEST_PYTHON_UNAVAILABLE', undefined)

  expect(findTestPython(['python3'])).toBe(fallback)
  expect(useTestPython()).toBeUndefined()
  expect(process.env.WB_TEST_PYTHON).toBeUndefined()
  expect(process.env.WB_TEST_PYTHON_UNAVAILABLE).toBe(missing)
  expect(useTestPython()).toBeUndefined()
})

it('skips Python 3.9 with the required packages and accepts Python 3.10', () => {
  const older = join(home, 'python3.9')
  const minimum = join(home, 'python3.10')
  writePython(older, '3 9')
  writePython(minimum)

  expect(findTestPython([older, minimum])).toBe(minimum)
  expect(findTestPython([older])).toBeUndefined()
})

it('passes python3 calls to the override with its arguments intact', () => {
  const python = join(home, "test's python")
  writeFileSync(python, '#!/bin/sh\nprintf "%s\\n" "$@"\n', { mode: 0o755 })
  const originalPath = process.env.PATH
  const teardown = prependTestPython(python)
  try {
    expect(execFileSync('python3', ['example.py', 'two words'], { encoding: 'utf8' })).toBe('example.py\ntwo words\n')
  } finally {
    teardown()
  }
  expect(process.env.PATH).toBe(originalPath)
})

it('requires pytest alongside the image libraries', () => {
  const python = join(home, 'no-pytest')
  writeFileSync(python, '#!/bin/sh\ncase "$2" in *pytest*) exit 1;; esac\nprintf "3 10\\n%s\\n" "$0"\n', { mode: 0o755 })
  expect(findTestPython([python])).toBeUndefined()
})
