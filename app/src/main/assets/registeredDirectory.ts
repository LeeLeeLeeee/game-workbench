import { existsSync, realpathSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { within } from '../infra/pathGuard'
import { readSettings } from '../workbench'

export function configuredRegistrationRoot(game: string, characterDir = readSettings(game).characterDir): string {
  return resolve(game, characterDir ?? 'assets/characters')
}

function realRoot(root: string): string {
  let parent = root
  while (!existsSync(parent)) parent = dirname(parent)
  return join(realpathSync(parent), relative(parent, root))
}

export function registeredDirectory(gamePath: string, name: string): string {
  if (name === '' || name === '.' || name === '..' || /[\\/\u0000]/.test(name)) throw new Error('에셋 이름이 규칙에 맞지 않습니다.')
  const root = configuredRegistrationRoot(gamePath)
  if (!within(root, resolve(gamePath), false)) throw new Error('등록 폴더는 게임 폴더 안에 있어야 합니다.')
  if (!within(realRoot(root), realpathSync(gamePath))) throw new Error('등록 폴더는 게임 폴더 안에 있어야 합니다.')
  return join(root, name)
}

export function requireSeparateRegistrationRoot(game: string, root = configuredRegistrationRoot(game)): void {
  const key = (path: string) => path.normalize('NFC').toLowerCase()
  const overlaps = (a: string, b: string) => within(key(a), key(b)) || within(key(b), key(a))
  if (['.workbench', 'art/make'].some(work => {
    const path = resolve(game, work)
    return overlaps(root, path) || overlaps(realRoot(root), realRoot(path))
  })) throw new Error('등록 폴더와 작업 폴더가 겹칩니다. 설정에서 별도의 등록 폴더를 지정하세요.')
}

export function registeredDirectoryForWrite(game: string, name: string): string {
  const destination = registeredDirectory(game, name)
  requireSeparateRegistrationRoot(game, dirname(destination))
  return destination
}
