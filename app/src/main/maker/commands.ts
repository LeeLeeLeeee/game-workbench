import type { MakerView } from '../../shared/types'
import { makeCommand } from '../../shared/maker/job'
import { dirname, join } from 'node:path'
import { MAKE_COMMANDS, MAP_COMMANDS, type AgentLaunch } from '../agents/launch'
import { manualCommands } from '../agents/providers'

/** The agent works in the workbench and writes only the asset folder and its sibling Aseprite bridge. */
export function makeLaunch(repoRoot: string, charDir: string, gameDir: string, map = false): AgentLaunch {
  const prompt = `tools/${map ? 'map' : 'make'}/RUNBOOK.md를 읽고 에셋 폴더 ${JSON.stringify(charDir)}의 제작을 이어서 진행하세요. 확인 지점에서는 멈추고 앱에서 확인하라고 안내하세요.`
  return { cwd: repoRoot, gameDir, prompt, dirs: [charDir, join(dirname(charDir), '.aseprite-bridge')], edit: [charDir], bash: map ? MAP_COMMANDS : MAKE_COMMANDS }
}

export function makeRunCommands(repoRoot: string, charDir: string, char: string, gameDir: string, map = false): MakerView['runCommands'] {
  const launch = makeLaunch(repoRoot, charDir, gameDir, map)
  const commands = manualCommands(launch)
  return { ...commands, prompt: launch.prompt, claude: map ? commands.claude : makeCommand(char) }
}
