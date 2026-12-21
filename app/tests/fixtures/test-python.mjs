import { spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join, resolve, sep } from 'node:path'

export function testPythonCandidates(configured, home = homedir()) {
  if (configured) return [configured]

  const root = join(home, '.pyenv', 'versions')
  let versions = []
  try {
    versions = readdirSync(root)
  } catch {
    // pyenv is optional.
  }
  return [
    'python3',
    ...versions.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
      .map((version) => join(root, version, 'bin', 'python3')),
    '/opt/homebrew/bin/python3',
    '/usr/local/bin/python3'
  ]
}

export function findTestPython(candidates) {
  for (const candidate of new Set(candidates)) {
    const command = candidate.includes(sep) ? resolve(candidate) : candidate
    const probe = spawnSync(command, ['-c', 'import PIL, numpy, pytest, sys; print(*sys.version_info[:2]); print(sys.executable)'], {
      encoding: 'utf8', timeout: 5000, killSignal: 'SIGKILL'
    })
    if (probe.status !== 0) continue
    const [version, executable] = probe.stdout.trim().split(/\r?\n/).slice(-2)
    const [major, minor] = (version ?? '').split(' ').map(Number)
    if (!(major > 3 || (major === 3 && minor >= 10))) continue
    if (executable && isAbsolute(executable)) {
      // Keep explicit paths, which may be wrappers. For PATH commands, pin the interpreter behind any pyenv shim.
      return isAbsolute(command) ? command : executable
    }
  }
  return undefined
}

export const PYTHON_REQUIREMENT = 'Pillow, NumPy, pytest가 든 Python 3.10 이상'
export const PYTHON_FIX = 'PATH·pyenv·Homebrew에서 찾지 못했습니다. WB_TEST_PYTHON에 Python 경로를 지정하세요.'

/** Pin the interpreter, or record an unavailable override for diagnostics without stopping unrelated tests. */
export function useTestPython() {
  const configured = process.env.WB_TEST_PYTHON || process.env.WB_TEST_PYTHON_UNAVAILABLE
  const python = findTestPython(testPythonCandidates(configured))
  if (python) {
    process.env.WB_TEST_PYTHON = python
    delete process.env.WB_TEST_PYTHON_UNAVAILABLE
  } else if (configured) {
    delete process.env.WB_TEST_PYTHON
    process.env.WB_TEST_PYTHON_UNAVAILABLE = configured
  }
  return python
}
