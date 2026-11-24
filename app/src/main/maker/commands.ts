import type { MakerView } from '../../shared/types'
import { makeCommand } from '../../shared/maker/job'
import { dirname, join } from 'node:path'
import { MAKE_COMMANDS, type AgentLaunch } from '../agents/launch'
import { providerOf } from '../agents/providers'
import { modelChoice } from '../config'

/** The agent works in the workbench and writes only the asset folder and its sibling Aseprite bridge. */
export function makeLaunch(repoRoot: string, charDir: string): AgentLaunch {
  const prompt = `tools/make/RUNBOOK.md를 읽고 에셋 폴더 ${JSON.stringify(charDir)}의 제작을 이어서 진행하세요. 확인 지점에서는 멈추고 앱에서 확인하라고 안내하세요.`
  return { cwd: repoRoot, prompt, dirs: [charDir, join(dirname(charDir), '.aseprite-bridge')], edit: [charDir], bash: MAKE_COMMANDS }
}

export function makeRunCommands(repoRoot: string, charDir: string, char: string): MakerView['runCommands'] {
  const launch = makeLaunch(repoRoot, charDir)
  return { prompt: launch.prompt, claude: makeCommand(char), codex: providerOf('codex').buildManualCommand(launch, modelChoice('codex')) }
}
