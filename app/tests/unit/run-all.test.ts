import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { requirePrereqs } from '../fixtures/test-prereqs'

requirePrereqs('python')

const runner = new URL('../run-all.mjs', import.meta.url)

describe('test:all stage deadline', () => {
  it('names the stalled stage, exits with failure and runs the next stage', () => {
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
      import { runSuite } from ${JSON.stringify(runner.href)}
      const stalled = await runSuite('단위', '', process.execPath,
        ['-e', 'setTimeout(() => console.log("stalled stage exited normally"), 1800)'], {}, '', () => [1, 0, 0], 250)
      const next = await runSuite('Godot', '', process.execPath,
        ['-e', 'console.log("next stage ran")'], {}, '', () => [1, 0, 0], 2000)
      console.table([stalled, next])
    `], { encoding: 'utf8', timeout: 4000, killSignal: 'SIGKILL' })

    expect(result.error).toBeUndefined()
    expect(result.stderr).toContain('단위 시험 시간 제한 초과 (250ms)')
    expect(result.stdout).toMatch(/단위 [0-9.]+초/)
    expect(result.stdout).toMatch(/Godot [0-9.]+초/)
    expect(result.stdout).toContain('next stage ran')
    expect(result.stdout).not.toContain('stalled stage exited normally')
    expect(result.status).toBe(1)
  })

  it('identifies the active pytest function even when a fixture stalls before the test starts', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'wb-pytest-timeout-'))
    try {
      writeFileSync(join(cwd, 'test_stalled.py'), [
        'import time, pytest', '@pytest.fixture', 'def slow_setup():', '    time.sleep(5)',
        'def test_stalled(slow_setup):', '    pass'
      ].join('\n'))
      const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
        import { runSuite } from ${JSON.stringify(runner.href)}
        await runSuite('Python', '', 'python3',
          ['-u', '-m', 'pytest', '-v', '--color=no', 'test_stalled.py'], {}, '', () => [1, 0, 0], 2500)
      `], { cwd, encoding: 'utf8', timeout: 4500, killSignal: 'SIGKILL' })
      expect(result.error).toBeUndefined()
      expect(result.stderr).toContain('Python 시험 시간 제한 초과 (2500ms): test_stalled.py::test_stalled')
      expect(result.status).toBe(1)
    } finally {
      rmSync(cwd, { recursive: true, force: true })
    }
  })

  it.skipIf(process.platform === 'win32')('lets E2E clean up on SIGTERM and kills a process that keeps running', () => {
    const stubborn = `
      process.on('SIGTERM', () => console.log('received SIGTERM'))
      setTimeout(() => console.log('E2E exited normally'), 4000)
    `
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
      import { runSuite } from ${JSON.stringify(runner.href)}
      await runSuite('E2E', '', process.execPath, ['-e', ${JSON.stringify(stubborn)}],
        {}, '', () => [1, 0, 0], 400)
    `], { encoding: 'utf8', timeout: 4500, killSignal: 'SIGKILL' })
    expect(result.error).toBeUndefined()
    expect(result.stdout).toContain('received SIGTERM')
    expect(result.stdout).not.toContain('E2E exited normally')
    expect(result.status).toBe(1)
  })
})

it.skipIf(process.platform === 'win32')('starts test:all when invoked through a symbolic link', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'wb-test-all-link-'))
  try {
    const link = join(cwd, 'test-all.mjs')
    symlinkSync(fileURLToPath(runner), link)
    const npm = join(cwd, 'npm.cjs')
    writeFileSync(npm, 'process.exitCode = 1\n')
    writeFileSync(join(cwd, 'python3'), '#!/bin/sh\nexit 1\n', { mode: 0o755 })
    const env = { ...process.env, npm_execpath: npm, PATH: cwd, WB_TEST_PYTHON: join(cwd, 'python3') }
    const result = spawnSync(process.execPath, [link], { encoding: 'utf8', env, timeout: 4000, killSignal: 'SIGKILL' })
    expect(result.error).toBeUndefined()
    expect(result.stdout).toContain('=== 단위 ===')
    const scope = result.stdout.split('=== 단위 ===')[0]
    expect(scope).toContain('실행 범위')
    expect(scope).toContain('tests/unit/gym-*.test.ts')
    expect(scope).toContain('tests/godot/gym-*.test.ts')
    expect(scope).toContain('gym:')
    expect(scope).toContain('tools/gym')
    expect(result.status).toBe(1)
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

it('test:all launches Python through the override, or reports an allowed missing Python', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'wb-test-all-python-'))
  try {
    const npm = join(cwd, 'npm.cjs')
    const log = join(cwd, 'python.log')
    const python = join(cwd, 'chosen-python')
    writeFileSync(npm, 'process.exitCode = 1\n')
    writeFileSync(python, [
      '#!/bin/sh',
      'case "$2" in',
      '  "import PIL, numpy"*) printf "3 10\\n%s\\n" "$0";;',
      '  -m) printf "%s\\n" "$*" > "$WB_REVIEW_LOG";;',
      '  *) exit 1;;',
      'esac',
      ''
    ].join('\n'), { mode: 0o755 })
    const env = { ...process.env, npm_execpath: npm, PATH: cwd, WB_TEST_PYTHON: python, WB_REVIEW_LOG: log }
    const chosen = spawnSync(process.execPath, [fileURLToPath(runner)], { encoding: 'utf8', env, timeout: 8000 })
    expect(chosen.stdout).toContain('=== Python ===')
    expect(readFileSync(log, 'utf8')).toContain('-u -m pytest')
    const skipped = spawnSync(process.execPath, [fileURLToPath(runner)], { encoding: 'utf8',
      env: { ...env, WB_TEST_PYTHON: join(cwd, 'missing'), WB_TEST_SKIP_MISSING: 'python' }, timeout: 8000 })
    expect(skipped.stdout).toContain('시험 준비물 없음(python), WB_TEST_SKIP_MISSING으로 건너뜀')
    expect(skipped.stderr).not.toContain('spawn python3')
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})
