import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { lstatSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gameDir } from './playAddon'

// Writing project.godot with a backup while the Godot editor is closed. Kept apart from playConnection so the game
// export can use it without pulling in the gym experiments and agent providers (no import cycle).

function realpathOrOriginal(path: string): string {
  try { return realpathSync(path) } catch { return path }
}

export function godotEditorOpen(commands: string, game: string): boolean {
  const project = realpathOrOriginal(game)
  return commands.split('\n').some((line) => {
    if (!/^\s*\d+\s+.*?godot/i.test(line) || !/(?:^|\s)(?:-e|--editor)(?:\s|$)/.test(line)) return false
    const path = line.match(/(?:^|\s)--path\s+(?:"([^"]+)"|'([^']+)'|(.+?))(?=\s+-|\s*$)/)
    const argument = path?.[1] ?? path?.[2] ?? path?.[3]
    return !!argument && realpathOrOriginal(argument) === project
  })
}

export function isGodotEditorOpen(game: string): boolean {
  const commands = execFileSync('ps', ['-axo', 'pid=,args='], { encoding: 'utf8' })
  return godotEditorOpen(commands, game)
}

export function checkEditor(game: string): void {
  if (isGodotEditorOpen(game)) throw new Error('Godot 편집기를 닫은 뒤 다시 누르세요.')
}

const sha = (file: Buffer) => createHash('sha256').update(file).digest('hex')

export function writeGymProject(game: string, original: Buffer, text: string): void {
  const project = join(game, 'project.godot')
  const mode = lstatSync(project).mode
  const temp = join(game, `.project-godot-${randomUUID()}.tmp`)
  try {
    writeFileSync(temp, text, { flag: 'wx', mode })
    const backups = gameDir(game, '.workbench/project-godot-backups', true)!
    checkEditor(game)
    if (!lstatSync(project).isFile() || sha(readFileSync(project)) !== sha(original)) {
      throw new Error('project.godot가 바뀌었습니다. 다시 누르세요.')
    }
    writeFileSync(join(backups, `${new Date().toISOString().replace(/[:.]/g, '-')}.godot`), original, { flag: 'wx' })
    if (!lstatSync(project).isFile() || sha(readFileSync(project)) !== sha(original)) {
      throw new Error('project.godot가 바뀌었습니다. 다시 누르세요.')
    }
    renameSync(temp, project)
  } finally {
    rmSync(temp, { force: true })
  }
}
