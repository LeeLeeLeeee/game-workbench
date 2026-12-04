// tools/agent/run: the only shell command a headless Claude Code started by the app may run.
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'

const REPO = join(__dirname, '..', '..', '..')
const root = mkdtempSync(join(tmpdir(), 'wb-agent-run-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

function asset(name: string): string {
  const dir = join(root, name)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'status.json'), JSON.stringify({ version: 1, updatedAt: 'untouched', steps: {} }))
  return dir
}
const updatedAt = (dir: string): string => JSON.parse(readFileSync(join(dir, 'status.json'), 'utf8')).updatedAt

function run(args: string[], scope: string[] | null, env = { ...process.env }) {
  delete env.WB_AGENT_SCOPE
  if (scope) env.WB_AGENT_SCOPE = JSON.stringify({ dirs: scope })
  const r = spawnSync(join(REPO, 'tools/agent/run'), args, { timeout: 10_000, killSignal: 'SIGKILL', cwd: REPO, env, encoding: 'utf8' })
  if (r.error) throw r.error
  return { code: r.status, err: r.stderr }
}

describe('tools/agent/run', () => {
  const mine = asset('my asset')
  const other = asset('other')

  it('runs a RUNBOOK tool on this run\'s folder', () => {
    expect(run(['python3', 'tools/make/status.py', 'heartbeat', mine], [mine]).code).toBe(0)
    expect(updatedAt(mine)).not.toBe('untouched')
  })

  it('runs the documented wall tool on this run’s folder', () => {
    const python = execFileSync('python3', ['-c', 'import sys; print(sys.executable)'], { encoding: 'utf8' }).trim()
    const bin = join(root, 'bin')
    mkdirSync(bin)
    writeFileSync(join(bin, 'python3'), `#!/bin/sh
if [ "\${1##*/}" = wall.py ]; then
  [ "$2" = "$WB_TEST_ASSET" ]
  exit
fi
exec "$WB_TEST_PYTHON" "$@"
`, { mode: 0o755 })
    const result = run(['python3', 'tools/make/wall.py', mine], [mine], {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      WB_TEST_PYTHON: python,
      WB_TEST_ASSET: mine,
    })
    expect(result.code, result.err).toBe(0)
  })

  it('refuses another asset, a symlink out of the folder, and paths outside it, leaving them unchanged', () => {
    expect(run(['python3', 'tools/make/status.py', 'heartbeat', other], [mine])).toMatchObject({ code: 126, err: expect.stringContaining('이번 실행의 폴더') })
    symlinkSync(other, join(mine, 'link'))
    expect(run(['python3', 'tools/make/status.py', 'heartbeat', join(mine, 'link')], [mine]).code).toBe(126)
    expect(run(['python3', 'tools/make/status.py', 'heartbeat', 'art/make/other'], [mine]).code).toBe(126)
    expect(run(['python3', 'tools/make/status.py', 'finish', mine, '01-design', 'failed', '--checks', join(other, 'status.json')], [mine]).code).toBe(126)
    expect(run(['python3', 'tools/make/status.py', 'heartbeat', `${mine}/../other`], [mine]).code).toBe(126)
    expect(run(['tools/make/gen.sh', other, 'design-v1'], [mine]).code).toBe(126)
    expect(updatedAt(other)).toBe('untouched')
  })

  it('refuses anything but the listed tools, and runs only with the app\'s scope', () => {
    for (const args of [['python3', 'tools/make/../../escape.py', mine], ['python3', '-c', 'print(1)'], ['sh', '-c', 'true'], ['python3', 'tools/make/rig2d.py', mine]]) {
      expect(run(args, [mine])).toMatchObject({ code: 126, err: expect.stringContaining('허용된 도구가 아닙니다') })
    }
    expect(run(['python3', 'tools/make/status.py', 'heartbeat', mine], null)).toMatchObject({ code: 126, err: expect.stringContaining('WB_AGENT_SCOPE') })
  })
})
