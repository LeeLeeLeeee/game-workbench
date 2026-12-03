import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { promisify } from 'node:util'
import { AGENT_EFFORTS, AGENT_LABELS } from '../../../shared/agents'
import { AGY_PERMISSION_MODE, createLineReader } from '../activity'
import { addDirs, AGENT_RUN, agentScopeEnv, command, SCOPED_HEADLESS_PROMPT, shellQuote, type AgentLaunch, type ModelChoice } from '../launch'
import { listAgyModels } from '../models'
import type { AgentProvider } from './types'

const run = promisify(execFile)
function instruction(launch: AgentLaunch): string {
  const lines = [launch.prompt]
  if (launch.bash.includes(`${AGENT_RUN} python3 tools/make/split.py *`)) {
    lines.push('06-parts 그림 검토는 split.py의 --look claude로 요청합니다.')
  }
  if (launch.bash.includes(`${AGENT_RUN} python3 tools/animate/clip.py *`)) {
    lines.push('clip.py look은 --by claude로 요청합니다.')
  }
  return lines.join('\n')
}

function ruleProblem(launch: AgentLaunch): string | null {
  if (!launch.gameDir) return 'agy가 읽을 게임 폴더를 확인하지 못했습니다.'
  const bad = [...launch.edit, launch.gameDir].find((dir) => !isAbsolute(dir) || /[*?\[\]\\()\p{Cc}]/u.test(dir))
  return bad === undefined ? null : `agy 권한 규칙에서 정확히 지정할 수 없는 폴더 경로입니다. ${bad}`
}

export function agySettings(launch: AgentLaunch) {
  const problem = ruleProblem(launch)
  if (problem) throw new Error(problem)
  const mcp = launch.mcp
  const allow = [
    ...launch.edit.map((dir) => `write_file(${dir})`),
    `read_file(${launch.gameDir})`,
    ...launch.bash.map((pattern) => `command(${pattern.replace(/ \*$/, '')})`),
    ...(mcp?.tools.map((tool) => `mcp(${mcp.name}/${tool})`) ?? [])
  ]
  return {
    agentMode: '',
    toolPermission: AGY_PERMISSION_MODE,
    allowNonWorkspaceAccess: false,
    permissions: { allow: [...new Set(allow)] }
  }
}

/** /permissions emits one source, decision and rule per TSV row (agy 1.5.23). */
export function agyPermissionsMatch(stdout: string, expected: readonly string[]): boolean {
  const actual = stdout.split(/\r?\n/).filter((line) => line.length > 0).sort()
  const rows = expected.map((rule) => `global\tallow\t${rule}`).sort()
  return actual.length === rows.length && actual.every((line, index) => line === rows[index])
}

const flags = ({ model, effort }: ModelChoice): string[] => [
  ...(model ? ['--model', model] : []), ...(effort ? ['--effort', effort] : [])
]

function mcpConfig({ name, command, args, env }: NonNullable<AgentLaunch['mcp']>): string {
  return JSON.stringify({ mcpServers: { [name]: { command, args, env } } })
}

function manualCommand(launch: AgentLaunch, choice: ModelChoice): string {
  const problem = ruleProblem(launch)
  if (problem) return ''
  const prompt = `셸 도구 명령 앞에 ${AGENT_RUN}을 붙여 실행하세요.\n\n${instruction(launch)}`
  const opts = ['-i', prompt, ...flags(choice), '--settings', JSON.stringify(agySettings(launch)), ...addDirs(launch.edit)]
  const scope = shellQuote(agentScopeEnv(launch).WB_AGENT_SCOPE)
  const start = `cd ${shellQuote(launch.cwd)} && WB_AGENT_SCOPE=${scope} ${command('agy', opts)}`
  if (!launch.mcp) return start
  return [
    '(',
    '  wb_agy_mcp=$(mktemp -d) &&',
    '  trap \'rm -rf -- "$wb_agy_mcp"\' EXIT &&',
    '  mkdir "$wb_agy_mcp/.agents" &&',
    `  printf '%s\\n' ${shellQuote(mcpConfig(launch.mcp))} > "$wb_agy_mcp/.agents/mcp_config.json" &&`,
    `  ${start} --add-dir "$wb_agy_mcp"`,
    ')'
  ].join('\n')
}

export const agyProvider = {
  id: 'agy',
  label: AGENT_LABELS.agy,
  program: 'agy',
  efforts: AGENT_EFFORTS.agy,
  requiresResult: true,
  runProblem: ruleProblem,
  async prepareRun(launch, choice, { executable, env }) {
    const settings = agySettings(launch)
    const folder = await mkdtemp(join(tmpdir(), 'workbench-agy-'))
    const cleanup = (): void => {
      try { rmSync(folder, { recursive: true, force: true }) }
      catch (error) { console.warn('agy 실행 설정을 지우지 못했습니다.', error) }
    }
    try {
      const settingFile = join(folder, 'settings.json')
      await writeFile(settingFile, JSON.stringify(settings), { mode: 0o600 })
      const dirs = [...launch.edit]
      if (launch.mcp) {
        const workspace = join(folder, 'workspace')
        const agents = join(workspace, '.agents')
        await mkdir(agents, { recursive: true })
        await writeFile(join(agents, 'mcp_config.json'), mcpConfig(launch.mcp), { mode: 0o600 })
        dirs.push(workspace)
      }
      const common = ['--settings', settingFile, ...addDirs(dirs)]
      const { stdout } = await run(executable, ['-p', '/permissions', ...common], {
        cwd: launch.cwd, env, timeout: 8000, maxBuffer: 256 * 1024, killSignal: 'SIGKILL'
      }).catch(() => { throw new Error('agy 권한을 사전에 확인하지 못했습니다. 설정에서 실행 파일을 확인해 주세요.') })
      if (!agyPermissionsMatch(stdout, settings.permissions.allow)) {
        throw new Error('agy의 현재 권한이 앱이 지정한 권한과 달라 실행하지 않았습니다. agy의 프로젝트·공유 권한을 확인해 주세요.')
      }
      const prompt = `${SCOPED_HEADLESS_PROMPT}\n\n${instruction(launch)}`
      return { args: ['-p', prompt, ...common, ...flags(choice), '--disable-slash-commands', '--output-format', 'stream-json'], cleanup }
    } catch (error) {
      cleanup()
      throw error
    }
  },
  buildManualCommand: manualCommand,
  createActivityParser: () => createLineReader('agy'),
  listModels: listAgyModels
} satisfies AgentProvider
