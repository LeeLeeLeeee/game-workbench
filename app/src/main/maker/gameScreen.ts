import { existsSync, readFileSync } from 'node:fs'
import { relative } from 'node:path'
import { GAME_SCREEN_FILE, isScreenImage, readGameScreen, startPicturePath, type GameScreen } from '../../shared/gameScreen'
import { registeredAssets, registeredBasePicture } from '../assets/scan'
import type { GameEntry } from '../../shared/contracts/shell'
import { readBackgrounds } from '../aixel/library'
import { readAixelBundle } from '../assets/aixelBundle'
import { sha256, sha256File, writeFileAtomic, writeJsonAtomic } from '../infra/jsonStore'
import { resolveInside } from '../infra/pathGuard'

function layoutFile(game: string): string {
  return resolveInside(game, GAME_SCREEN_FILE, { label: '게임 화면 배치 파일' })
}

export function gameScreenLayout(game: string): GameScreen {
  const file = layoutFile(game)
  if (!existsSync(file)) return { version: 1 }
  try {
    const layout = readGameScreen(JSON.parse(readFileSync(file, 'utf8')))
    if (layout) return layout
  } catch {
    // The same message covers malformed JSON and a file the app cannot read.
  }
  throw new Error('게임 화면 배치 파일을 읽을 수 없습니다. workbench-screen.json을 확인하세요.')
}

export function saveGameScreenLayout(game: string, layout: GameScreen): void {
  if (!readGameScreen(layout)) throw new Error('게임 화면 배치를 확인하세요.')
  gameScreenLayout(game)
  writeJsonAtomic(layoutFile(game), layout)
}

// Keep an immutable copy in the game so exporting, undo and later library changes are independent.
export function copyStartPicture(game: GameEntry, layout: GameScreen, hash: string): void {
  const path = startPicturePath(hash)
  const found = readBackgrounds(game).find(row => row.files['background.png'] === hash)
  if (!found || (layout.start?.background !== path && layout.start?.logo !== path)) throw new Error('고른 배경을 다시 확인하세요.')
  const bundle = readAixelBundle(found.folder)
  if (bundle.kind !== 'background' || sha256(bundle.picture) !== hash) throw new Error('배경 그림이 바뀌었습니다. 다시 고르세요.')
  const file = resolveInside(game.path, path)
  if (!existsSync(file)) return writeFileAtomic(file, bundle.picture)
  if (sha256File(file) !== hash) throw new Error('같은 이름의 다른 그림이 있습니다.')
}

export function gameScreenIcons(game: string): { path: string; title: string }[] {
  return registeredAssets(game).assets.flatMap(({ name, title, aixelManaged, kind }) => {
    if (!aixelManaged || (kind !== 'item' && kind !== 'prop')) return []
    const picture = registeredBasePicture(game, name)
    const path = picture && relative(game, picture).replaceAll('\\', '/')
    return isScreenImage(path) ? [{ path, title }] : []
  })
}

export function gameScreenIcon(game: string, path: string): string | null {
  if (!isScreenImage(path)) return null
  try {
    const png = readFileSync(resolveInside(game, path, { mustBeFile: true }))
    return png.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ? `data:image/png;base64,${png.toString('base64')}` : null
  } catch {
    return null
  }
}
