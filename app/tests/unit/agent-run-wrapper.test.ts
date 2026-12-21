// tools/agent/run: the only shell command a headless Claude Code started by the app may run.
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { requirePrereqs } from '../fixtures/test-prereqs'

requirePrereqs('python')

const REPO = join(__dirname, '..', '..', '..')
const root = mkdtempSync(join(tmpdir(), 'wb-agent-run-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

function asset(name: string): string {
  const dir = join(root, name)
  mkdirSync(join(dir, 'requests'), { recursive: true })
  const hash = (bytes: string) => createHash('sha256').update(bytes).digest('hex')
  const spec = JSON.stringify({ version: 1, kind: 'map', map: {
    size: [16, 12], tileSize: 16, view: 'side', description: '동굴', tilesets: [], props: []
  } })
  const ids = ['01-design', '02-pixel', '05-map']
  const manifest = JSON.stringify({ version: 1, specSha256: hash(spec), steps: ids.map(id => ({ id })) })
  writeFileSync(join(dir, 'spec.json'), spec)
  writeFileSync(join(dir, 'requests/manifest.json'), manifest)
  writeFileSync(join(dir, 'status.json'), JSON.stringify({
    version: 1, updatedAt: 'untouched', manifestSha256: hash(manifest),
    steps: Object.fromEntries(ids.map(id => [id, { state: 'pending' }]))
  }))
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
    const result = run(['python3', 'tools/map/status.py', 'heartbeat', mine], [mine])
    expect(result.code, result.err).toBe(0)
    expect(updatedAt(mine)).not.toBe('untouched')
  })


  it('refuses another asset, a symlink out of the folder, and paths outside it, leaving them unchanged', () => {
    expect(run(['python3', 'tools/map/status.py', 'heartbeat', other], [mine])).toMatchObject({ code: 126, err: expect.stringContaining('이번 실행의 폴더') })
    symlinkSync(other, join(mine, 'link'))
    expect(run(['python3', 'tools/map/status.py', 'heartbeat', join(mine, 'link')], [mine]).code).toBe(126)
    expect(run(['python3', 'tools/map/status.py', 'heartbeat', 'art/make/other'], [mine]).code).toBe(126)
    expect(run(['python3', 'tools/map/status.py', 'finish', mine, '01-design', 'failed', '--checks', join(other, 'status.json')], [mine]).code).toBe(126)
    expect(run(['python3', 'tools/map/status.py', 'heartbeat', `${mine}/../other`], [mine]).code).toBe(126)
    expect(run(['tools/map/gen.sh', other, 'design-v1'], [mine]).code).toBe(126)
    expect(updatedAt(other)).toBe('untouched')
  })

  it('refuses anything but the listed tools, and runs only with the app\'s scope', () => {
    for (const args of [['python3', 'tools/make/../../escape.py', mine], ['python3', '-c', 'print(1)'], ['sh', '-c', 'true'], ['python3', 'tools/make/rig2d.py', mine]]) {
      expect(run(args, [mine])).toMatchObject({ code: 126, err: expect.stringContaining('허용된 도구가 아닙니다') })
    }
    expect(run(['python3', 'tools/map/status.py', 'heartbeat', mine], null)).toMatchObject({ code: 126, err: expect.stringContaining('WB_AGENT_SCOPE') })
  })
})
