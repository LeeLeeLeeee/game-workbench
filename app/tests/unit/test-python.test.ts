import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { prependTestPython } from '../fixtures/python-setup'
import { findTestPython, testPythonCandidates } from '../fixtures/test-python'

let home: string
beforeEach(() => { home = mkdtempSync(join(tmpdir(), 'test-python-')) })
afterEach(() => rmSync(home, { recursive: true, force: true }))

it('tries the override, PATH, newest pyenv versions, and the two install paths in order', () => {
  const versions = join(home, '.pyenv', 'versions')
  for (const version of ['3.9.12', '3.13.5', '3.13.12']) {
    mkdirSync(join(versions, version), { recursive: true })
  }
  expect(testPythonCandidates('/custom/python', home)).toEqual([
    '/custom/python',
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
  for (const python of [first, later]) {
    writeFileSync(python, [
      '#!/bin/sh',
      '[ "$1" = "-c" ] || exit 1',
      'case "$2" in "import PIL, numpy"*) printf "%s\\n" "$0" ;; *) exit 1 ;; esac',
      ''
    ].join('\n'), { mode: 0o755 })
  }
  expect(findTestPython([missing, noModules, first, later])).toBe(first)
  expect(findTestPython([later, first])).toBe(later)
  expect(findTestPython([missing, noModules])).toBeUndefined()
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
