import { execFile } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { TeamRoster } from '../../shared/agents'
import type { ActionResult } from '../../shared/types'
import { toolEnv } from './executable'

const run = promisify(execFile)
const validId = (id: unknown): id is string => typeof id === 'string' && !!id && !id.startsWith('-') && !/\s|\p{Cc}/u.test(id)
function reason(error: unknown): string {
  if (error && typeof error === 'object' && 'stderr' in error && typeof error.stderr === 'string' && error.stderr.trim()) return error.stderr.trim()
  return error instanceof Error ? error.message : String(error)
}

export async function teamRoster(repo: string): Promise<TeamRoster | null> {
  try {
    const { stdout } = await run('agent-team', ['teams', '--folder', repo, '--json'], { cwd: repo, env: await toolEnv(), timeout: 10000 })
    const { teams } = JSON.parse(stdout)
    if (!Array.isArray(teams)) throw new Error('팀 목록 형식을 읽지 못했습니다.')
    return { members: teams.flatMap((t) => t?.live === true && validId(t.id) && Array.isArray(t.members)
      ? t.members.filter(validId).map((name: string) => ({ team: String(t.id), name })) : []) }
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return null
    return { members: [], problem: reason(error) }
  }
}

export async function sendToTeam(repo: string, team: string, member: string, prompt: string): Promise<ActionResult> {
  const roster = await teamRoster(repo)
  if (roster?.problem) {
    console.warn('팀 목록을 읽지 못했습니다.', roster.problem)
    return { ok: false, message: '팀 목록을 읽지 못했습니다.' }
  }
  if (!roster?.members.some((m) => m.team === team && m.name === member)) {
    return { ok: false, message: '이 팀원을 실행 중인 팀에서 찾지 못했습니다.' }
  }
  if (typeof prompt !== 'string' || !prompt.trim()) return { ok: false, message: '보낼 작업 지시가 없습니다.' }
  let dir: string | undefined
  try {
    let message = prompt
    if (Buffer.byteLength(prompt) > 1000 || /[\r\n]/.test(prompt) || prompt.startsWith('-')) {
      dir = await mkdtemp(join(tmpdir(), 'workbench-handoff-'))
      const file = join(dir, 'request.md')
      await writeFile(file, prompt, { mode: 0o600 })
      message = `이 파일의 작업 지시를 읽고 진행하세요. ${file}`
    }
    await run('agent-team', ['send', member, message, '--name', team], { cwd: repo, env: await toolEnv(), timeout: 60000 })
    return { ok: true }
  } catch (error) {
    if (dir) await rm(dir, { recursive: true, force: true }).catch(() => undefined)
    console.warn('팀원에게 작업 지시를 보내지 못했습니다.', reason(error))
    return { ok: false, message: '팀원에게 작업 지시를 보내지 못했습니다.' }
  }
}
