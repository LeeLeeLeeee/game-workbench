import { randomUUID } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { resolveInside } from '../infra/pathGuard'

/** The scripts room_preview.gd can load from its own folder (W59). */
export const previewScripts = ['map.gd', 'side_body.gd', 'side_fight.gd', 'room_links.gd', 'room_objects.gd', 'player_life.gd', 'room_preview.gd']
export const installedRoomRuntime = 'generated/rooms/_runtime'

export function writeGeneratedFile(path: string, bytes: Buffer | string): void {
  const content = typeof bytes === 'string' ? Buffer.from(bytes) : bytes
  if (existsSync(path) && readFileSync(path).equals(content)) return
  mkdirSync(dirname(path), { recursive: true })
  const temporary = `${path}.${randomUUID()}.tmp`
  try {
    writeFileSync(temporary, content, { flag: 'wx' })
    renameSync(temporary, path)
  } finally { rmSync(temporary, { force: true }) }
}

export function writeInstalledRoomRuntime(game: string, scripts: string): void {
  resolveInside(game, installedRoomRuntime)
  const files = previewScripts.map((file) => ({
    target: resolveInside(game, join(installedRoomRuntime, file)),
    bytes: readFileSync(join(scripts, file))
  }))
  for (const { target, bytes } of files) writeGeneratedFile(target, bytes)
}

/** The published scenes keep their registered map data and point to the shared scripts by path. */
export function refreshInstalledRoomRuntime(game: string, scripts: string): void {
  try {
    if (!lstatSync(join(game, installedRoomRuntime), { throwIfNoEntry: false })) return
    writeInstalledRoomRuntime(game, scripts)
  } catch (error) {
    throw new Error('게임에 넣은 방의 실행 코드를 갱신하지 못했습니다. 게임 폴더를 확인한 뒤 다시 누르세요.', { cause: error })
  }
}
