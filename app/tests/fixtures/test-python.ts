import { spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join, resolve, sep } from 'node:path'

export function testPythonCandidates(configured: string | undefined, home = homedir()): string[] {
  if (configured) return [configured]

  const root = join(home, '.pyenv', 'versions')
  let versions: string[] = []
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

export function findTestPython(candidates: readonly string[]): string | undefined {
  for (const candidate of new Set(candidates)) {
    const command = candidate.includes(sep) ? resolve(candidate) : candidate
    const probe = spawnSync(command, ['-c', 'import PIL, numpy, sys; print(*sys.version_info[:2]); print(sys.executable)'], {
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

/**
 * Sets WB_TEST_PYTHON to a Python with the picture tools when there is one. A path set there that cannot be used is a
 * mistake and stops the run; none found is a missing prerequisite, which only the files that declare it need.
 */
export function useTestPython(): void {
  const configured = process.env.WB_TEST_PYTHON
  const python = findTestPython(testPythonCandidates(configured))
  if (!python && configured) {
    throw new Error(`WB_TEST_PYTHON에 지정한 Python을 쓸 수 없습니다 (${configured}). ` +
      'Pillow와 NumPy가 설치된 Python 3.10 이상을 지정해 주세요.')
  }
  if (python) process.env.WB_TEST_PYTHON = python
}
