import { randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { PNG } from 'pngjs'
import type { ActionResult, AssetManifest } from '../../shared/types'
import { CHAR_NAME } from '../../shared/maker/spec'
import { makeDisplayName } from '../maker/management'
import { createMakeStore, makeDir } from '../maker/store'
import { getMake } from '../maker/usecases'
import { readSettings, writeJsonAtomic, writeSettings } from '../workbench'
import { readAssetLayout } from './layout'

/** Resolve only existing, ordinary files inside this game's folder. */
export function assetFile(gamePath: string, file: string): string | null {
  const path = resolve(gamePath, file)
  if (!existsSync(path)) return null
  if (!lstatSync(path).isFile() || !realpathSync(path).startsWith(realpathSync(gamePath) + sep)) {
    throw new Error('게임 폴더 안의 일반 파일만 열 수 있습니다.')
  }
  return path
}

export function registeredDirectory(gamePath: string, name: string): string {
  if (name === '' || name === '.' || name === '..' || /[\\/\u0000]/.test(name)) throw new Error('에셋 이름이 규칙에 맞지 않습니다.')
  const root = resolve(gamePath, readSettings(gamePath).characterDir ?? 'assets/characters')
  if (!root.startsWith(resolve(gamePath) + sep)) throw new Error('등록 폴더는 게임 폴더 안에 있어야 합니다.')
  let parent = root
  while (!existsSync(parent)) parent = dirname(parent)
  const realParent = realpathSync(parent)
  const realGame = realpathSync(gamePath)
  if (realParent !== realGame && !realParent.startsWith(realGame + sep)) throw new Error('등록 폴더는 게임 폴더 안에 있어야 합니다.')
  return join(root, name)
}

function copyTree(gamePath: string, from: string, to: string): void {
  const stat = lstatSync(from)
  if (stat.isSymbolicLink() || !realpathSync(from).startsWith(realpathSync(gamePath) + sep)) throw new Error('제작 파일에 바로가기가 있어 등록할 수 없습니다.')
  if (stat.isDirectory()) {
    mkdirSync(to, { recursive: true })
    for (const name of readdirSync(from)) {
      // Review pictures and earlier attempts (a redo's `_attempt-<n>/`) stay in the maker folder.
      if (name === 'review' || name.startsWith('_attempt-')) continue
      copyTree(gamePath, join(from, name), join(to, name))
    }
    return
  }
  if (!stat.isFile()) throw new Error('일반 제작 파일만 등록할 수 있습니다.')
  mkdirSync(dirname(to), { recursive: true })
  copyFileSync(from, to)
}

/** art/make/<char>/registered.json: this make was put in the game as that asset folder (game-relative). */
const REGISTERED = 'registered.json'

/**
 * Whether the asset folder named `char` was put there by this make: the record registerMake writes or, for a
 * registration from before that record, this make's final PNGs unchanged in it. null: no such folder yet.
 * Otherwise the name is taken by another asset, and 게임에 넣기 refuses to overwrite it.
 */
export function registeredFromMake(gamePath: string, char: string, outputs: readonly string[]): boolean | null {
  let destination: string
  try {
    destination = registeredDirectory(gamePath, char)
  } catch {
    return null
  }
  if (!existsSync(destination)) return null
  const maker = join(makeDir(gamePath), char)
  try {
    const record = JSON.parse(readFileSync(join(maker, REGISTERED), 'utf8')) as { asset?: unknown; dir?: unknown }
    if (record.asset === char && record.dir === relative(gamePath, destination)) return true
  } catch { /* no record: compare the pictures */ }
  const pictures = outputs.filter((file) => file.endsWith('.png') && !file.includes('/review/') && !file.includes('\\'))
  return pictures.length > 0 && pictures.every((file) => {
    const mine = join(maker, file)
    const theirs = join(destination, file)
    return existsSync(mine) && existsSync(theirs) && readFileSync(mine).equals(readFileSync(theirs))
  })
}

/** Copy a finished result, leaving the maker's request, layers and history intact. Never overwrite an asset. */
export function registerMake(gamePath: string, char: string): ActionResult {
  let staging: string | null = null
  let created: string | null = null
  try {
    if (!CHAR_NAME.test(char)) throw new Error('에셋 이름이 규칙에 맞지 않습니다.')
    const view = getMake(createMakeStore(gamePath), char, new Date().toISOString())
    if (!view || view.fileProblem || view.stale || view.job.broken || !view.job.started || view.job.steps.some((s) => s.state !== 'done' || s.waiting !== null)) {
      throw new Error('모든 제작 단계와 확인을 마친 뒤 등록할 수 있습니다.')
    }
    const destination = registeredDirectory(gamePath, char)
    if (existsSync(destination)) throw new Error('같은 ID의 등록 에셋이 이미 있습니다. 기존 파일을 덮어쓰지 않았습니다.')
    const root = dirname(destination)
    mkdirSync(root, { recursive: true })
    staging = join(root, `.register-${randomUUID()}`)
    mkdirSync(staging)
    const maker = join(gamePath, view.dir)
    const final = view.job.steps.at(-1)!
    // The character's rig refers to sibling parts/ and layers/; keep that folder structure.
    const finalDir = join(maker, final.id)
    if (existsSync(finalDir)) copyTree(gamePath, finalDir, join(staging, final.id))
    const files = final.outputs.map((o) => o.file).filter((file) => !file.includes('/review/') && !file.includes('\\'))
    for (const file of files) {
      const from = assetFile(gamePath, join(maker, file))
      if (!from || !from.startsWith(resolve(maker) + sep)) throw new Error(`완성 파일을 찾을 수 없습니다: ${file}`)
      copyTree(gamePath, from, join(staging, relative(maker, from)))
    }
    if (view.job.kind === 'character') {
      // With parts, the recomposed parts are the 기준 그림; a character without parts ends at its confirmed 04 picture.
      const parts = final.id !== '04-touch'
      const picture = assetFile(gamePath, join(maker, final.id, parts ? 'recompose.png' : 'base.png'))
      if (!picture) throw new Error(parts ? '다시 합친 기준 그림을 찾을 수 없습니다.' : '확정한 픽셀 그림을 찾을 수 없습니다.')
      copyFileSync(picture, join(staging, '기준그림.png'))
    }
    const originalLayout = readAssetLayout(maker)
    if (originalLayout.issue) throw new Error(originalLayout.issue)
    const manifest: AssetManifest = { version: 1, kind: view.job.kind, displayName: makeDisplayName(gamePath, char),
      palette: view.spec.criteria.palette, motions: {} }
    for (const name of readdirSync(staging).filter((file) => file.endsWith('.png') && !file.endsWith('_n.png'))) {
      const key = name.slice(0, -4)
      const image = PNG.sync.read(readFileSync(join(staging, name)))
      manifest.motions[key] = originalLayout.motions[key] ?? { frameWidth: image.width, frameHeight: image.height, frameCount: 1 }
    }
    if (Object.keys(manifest.motions).length === 0) throw new Error('등록할 완성 PNG가 없습니다.')
    writeJsonAtomic(join(staging, 'asset.json'), manifest)
    renameSync(staging, destination)
    staging = null
    created = destination
    writeJsonAtomic(join(maker, REGISTERED), { version: 1, asset: char, dir: relative(gamePath, destination), at: new Date().toISOString() })
    const settings = readSettings(gamePath)
    if (settings.characterDir === null) writeSettings(gamePath, { ...settings, characterDir: 'assets/characters' })
    return { ok: true }
  } catch (error) {
    if (created) rmSync(created, { recursive: true, force: true })
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  } finally {
    if (staging) rmSync(staging, { recursive: true, force: true })
  }
}
