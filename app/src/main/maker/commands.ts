import type { MakerView } from '../../shared/types'
import { makeCommand } from '../../shared/maker/job'
import { dirname, join } from 'node:path'

// Single shell arguments, including paths with spaces, quotes or shell metacharacters.
const quote = (value: string): string => `'${value.replaceAll("'", "'\"'\"'")}'`

export function makeRunCommands(repoRoot: string, charDir: string, char: string): MakerView['runCommands'] {
  const prompt = `tools/make/RUNBOOK.md를 읽고 에셋 폴더 ${JSON.stringify(charDir)}의 제작을 이어서 진행하세요. 확인 지점에서는 멈추고 앱에서 확인하라고 안내하세요.`
  const bridgeDir = join(dirname(charDir), '.aseprite-bridge')
  return {
    prompt,
    claude: makeCommand(char),
    codex: `codex exec -s workspace-write -C ${quote(repoRoot)} --add-dir ${quote(charDir)} --add-dir ${quote(bridgeDir)} ${quote(prompt)}`
  }
}
