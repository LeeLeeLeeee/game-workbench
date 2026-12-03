import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { makeRunCommands } from '../../src/main/maker/commands'

// Parse only: set receives the generated command's words without invoking Codex.
const words = (command: string): string[] => execFileSync('/bin/sh', ['-c', `set -- ${command}; printf '%s\\0' "$@"`], { timeout: 10_000, killSignal: 'SIGKILL', encoding: 'utf8' }).split('\0').slice(0, -1)

describe('make run commands', () => {
  it('points at the real RUNBOOK from the command working directory', () => {
    const repo = join(__dirname, '..', '..', '..')
    const args = words(makeRunCommands(repo, '/games/demo/art/make/goblin', 'goblin', '/games/demo').codex)
    expect(args.at(-1)).toContain('tools/make/RUNBOOK.md')
    expect(existsSync(join(args[5], 'tools/make/RUNBOOK.md'))).toBe(true)
  })

  it('keeps Claude and runs Codex in the workbench with an absolute external character folder', () => {
    const commands = makeRunCommands('/work/game-workbench', '/games/my game/art/make/goblin', 'goblin', '/games/my game')
    expect(commands.claude).toBe('/make goblin')
    expect(commands.codex).not.toContain('\n')
    expect(words(commands.codex)).toEqual([
      'codex', 'exec', '-s', 'workspace-write', '-C', '/work/game-workbench', '--add-dir', '/games/my game/art/make/goblin',
      '--add-dir', '/games/my game/art/make/.aseprite-bridge',
      'tools/make/RUNBOOK.md를 읽고 에셋 폴더 "/games/my game/art/make/goblin"의 제작을 이어서 진행하세요. 확인 지점에서는 멈추고 앱에서 확인하라고 안내하세요.'
    ])
  })

  it('quotes spaces, apostrophes and shell substitutions as literal arguments', () => {
    const repo = '/work/it\'s a repo; $(exit 77)'
    const charDir = '/games/a "quote"/it\'s `exit 88`/art/make/goblin'
    const args = words(makeRunCommands(repo, charDir, 'goblin', '/games/demo').codex)
    expect(args[5]).toBe(repo)
    expect(args[7]).toBe(charDir)
    expect(args[9]).toBe(join(charDir, '..', '.aseprite-bridge'))
    expect(args.at(-1)).toContain(JSON.stringify(charDir))
    expect(args).toHaveLength(11)
  })
})
