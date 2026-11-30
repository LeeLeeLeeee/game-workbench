import { existsSync, realpathSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { within } from '../infra/pathGuard'
import { readSettings } from '../workbench'

export function registeredDirectory(gamePath: string, name: string): string {
  if (name === '' || name === '.' || name === '..' || /[\\/\u0000]/.test(name)) throw new Error('에셋 이름이 규칙에 맞지 않습니다.')
  const root = resolve(gamePath, readSettings(gamePath).characterDir ?? 'assets/characters')
  if (!within(root, resolve(gamePath), false)) throw new Error('등록 폴더는 게임 폴더 안에 있어야 합니다.')
  let parent = root
  while (!existsSync(parent)) parent = dirname(parent)
  const realParent = realpathSync(parent)
  const realGame = realpathSync(gamePath)
  if (!within(realParent, realGame)) throw new Error('등록 폴더는 게임 폴더 안에 있어야 합니다.')
  return join(root, name)
}
