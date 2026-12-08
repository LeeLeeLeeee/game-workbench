import type { MakerView } from '../../shared/types'
import { MAP_COMMANDS, type AgentLaunch } from '../agents/launch'
import { manualCommands } from '../agents/providers'

export function makeLaunch(repoRoot: string, charDir: string, gameDir: string): AgentLaunch {
  const prompt = `tools/map/RUNBOOK.md를 읽고 방 폴더 ${JSON.stringify(charDir)}의 제작을 이어서 진행하세요. 확인 지점에서는 멈추고 앱에서 확인하라고 안내하세요.`
  return { cwd: repoRoot, gameDir, prompt, dirs: [charDir], edit: [charDir], bash: MAP_COMMANDS }
}

export function makeRunCommands(repoRoot: string, charDir: string, gameDir: string): MakerView['runCommands'] {
  const launch = makeLaunch(repoRoot, charDir, gameDir)
  return { ...manualCommands(launch), prompt: launch.prompt }
}
