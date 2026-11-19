import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { PNG } from 'pngjs'
import {
  assetAutoBadge,
  assetJudgmentBadge,
  characterBadge,
  noNormalNote,
  type MotionFacts
} from '../../shared/status'
import type {
  CharacterListView,
  CharacterRow,
  CharacterView,
  GameSettings,
  Judgments,
  MotionView,
  SheetLayout,
  SpriteSheet,
  StyleRefOption,
  Verdict
} from '../../shared/types'
import { readJudgments, readSettings, updateJudgments } from '../workbench'
import { parseSpec } from '../../shared/maker/files'
import { kindOf, type ReadyAssetKind } from '../../shared/maker/kinds'
import { analyzeNormal, analyzeSheet, decodePng, parseGpl, unreadableNormal, type Rgba } from './checks'
import { readAssetInfo, readAssetLayout, UNKNOWN_LAYOUT } from './layout'
import { readPresentation, readProductionPalette, type ProductionPalette } from './metadata'

// Asset discovery and view models (spec §3): <characterDir>/<char>/<motion>.png, plus an optional normal map
// <motion>_n.png beside it (docs/asset-light-preview.md).

const DEFAULT_FPS = 12

interface AssetContext {
  gamePath: string
  settings: GameSettings
  judgments: Judgments
  /** Absolute character folder; null when characterDir is unset. */
  charRoot: string | null
  /** Baseline colors; null when no palette is set or it cannot be used. */
  palette: string[] | null
  /** Why a set palette cannot be used (`파일을 찾을 수 없음`, …); null otherwise. */
  paletteIssue: string | null
  /** Some character has a `<motion>_n.png` beside its `<motion>.png`. */
  normalMaps: boolean
}

function loadContext(gamePath: string): AssetContext {
  const settings = readSettings(gamePath)
  const charRoot = settings.characterDir === null ? null : resolve(gamePath, settings.characterDir)
  return {
    gamePath,
    settings,
    judgments: readJudgments(gamePath),
    charRoot,
    ...readPalette(gamePath, settings.palette),
    normalMaps: hasNormalMaps(charRoot)
  }
}

function hasNormalMaps(charRoot: string | null): boolean {
  return characterNames(charRoot).some((character) => {
    const names = pngNames(charRoot, character)
    return names.some((name) => isCompanion(name, names, '_n'))
  })
}

/** A set palette that is missing, unreadable or without `R G B` lines is reported, not checked against. */
export function readPalette(gamePath: string, palette: string | null): Pick<AssetContext, 'palette' | 'paletteIssue'> {
  if (palette === null) return { palette: null, paletteIssue: null }
  const file = resolve(gamePath, palette)
  if (!existsSync(file)) return { palette: null, paletteIssue: '파일을 찾을 수 없음' }
  let text: string
  try {
    text = readFileSync(file, 'utf8')
  } catch {
    return { palette: null, paletteIssue: '파일을 읽을 수 없음' }
  }
  const colors = parseGpl(text)
  if (colors.length === 0) return { palette: null, paletteIssue: '색이 없음' }
  return { palette: colors, paletteIssue: null }
}

function paletteLabel(ctx: AssetContext): string | null {
  if (ctx.settings.palette === null) return null
  const name = `기준 팔레트 ${basename(ctx.settings.palette)}`
  return ctx.paletteIssue === null ? name : `${name} (${ctx.paletteIssue})`
}

export function sha1(bytes: Buffer): string {
  return createHash('sha1').update(bytes).digest('hex')
}

/** Judgment hash: sha1 of the PNG, or of the PNG bytes followed by the `_n.png` bytes when there is one. */
export function motionHash(png: Buffer, normal: Buffer | null): string {
  return sha1(normal === null ? png : Buffer.concat([png, normal]))
}

function judgmentKey(character: string, motion: string): string {
  return `${character}/${motion}`
}

/** A plain folder/file name; rejects anything that could leave the character folder. */
function isPlainName(name: string): boolean {
  return name !== '' && name !== '.' && name !== '..' && !/[\\/]/.test(name)
}

/** `assets/effects` and `assets/skills` hold effect/skill assets, never characters (even with characterDir `assets`). */
function isPlayFolder(charRoot: string, name: string): boolean {
  return (name === 'effects' || name === 'skills' || name === 'sounds') && basename(charRoot) === 'assets'
}

function characterNames(charRoot: string | null): string[] {
  if (charRoot === null || !existsSync(charRoot)) return []
  return readdirSync(charRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.') && !isPlayFolder(charRoot, entry.name))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b))
}

/** File names without `.png` of the PNGs in a character folder. */
function pngNames(charRoot: string | null, character: string): string[] {
  if (charRoot === null) return []
  const dir = join(charRoot, character)
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.png'))
    .map((entry) => entry.name.slice(0, -'.png'.length))
}

/** `<m><suffix>` with a `<m>` among `names`, compared without case like motionFile. */
function isCompanion(name: string, names: string[], suffix: string): boolean {
  const lower = name.toLowerCase()
  if (!lower.endsWith(suffix)) return false
  const base = lower.slice(0, -suffix.length)
  return names.some((other) => other.toLowerCase() === base)
}

/**
 * Motion names in this asset's manifest order first, then the rest by name.
 * `<m>_n` (normal map) and `<m>_albedo` (reserved) are not motions when `<m>.png` is there.
 */
function motionNames(ctx: AssetContext, character: string, order: string[]): string[] {
  const all = pngNames(ctx.charRoot, character)
  const names = all.filter((name) => !isCompanion(name, all, '_n') && !isCompanion(name, all, '_albedo'))
  const rank = (name: string): number => {
    const i = order.indexOf(name)
    return i === -1 ? order.length : i
  }
  return names.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
}

function motionFile(ctx: AssetContext, character: string, motion: string): string | null {
  if (ctx.charRoot === null) return null
  const dir = join(ctx.charRoot, character)
  if (!existsSync(dir)) return null
  const name = readdirSync(dir).find((file) => file.toLowerCase() === `${motion}.png`.toLowerCase())
  return name === undefined ? null : join(dir, name)
}

function toPosix(path: string): string {
  return path.split('\\').join('/')
}

/** PNG bytes + pixels; null when the file cannot be read, image null when it cannot be decoded (e.g. mid-save). */
function readPng(file: string): { bytes: Buffer; image: Rgba | null } | null {
  let bytes: Buffer
  try {
    bytes = readFileSync(file)
  } catch {
    return null
  }
  try {
    return { bytes, image: decodePng(bytes) }
  } catch {
    return { bytes, image: null }
  }
}

/** `<motion>_n.png` of a motion, or null. */
function normalFile(ctx: AssetContext, character: string, motion: string): string | null {
  return motionFile(ctx, character, `${motion}_n`)
}

function readKeyPoses(dir: string, layout: SheetLayout): MotionView['keyPoses'] {
  const poses = layout.keyPoses
  if (!poses) return undefined
  const file = resolve(dir, poses.file)
  try {
    if (!realpathSync(file).startsWith(realpathSync(dir) + sep)) return undefined
    const png = readPng(file)
    if (!png?.image || png.image.width < poses.columns || png.image.height < Math.ceil(poses.frames.length / poses.columns)) return undefined
    return { ...poses, image: `data:image/png;base64,${png.bytes.toString('base64')}` }
  } catch {
    return undefined
  }
}

/** `normalImage`: fill light.normal with the normal map's data URL (getCharacter only). */
function readMotion(ctx: AssetContext, character: string, motion: string, normalImage: boolean, layout: SheetLayout, layoutIssue: string | null, production: ProductionPalette | null): MotionView | null {
  const file = motionFile(ctx, character, motion)
  if (file === null) return null
  const png = readPng(file)
  if (png === null || png.image === null) return null
  const [bytes, image] = [png.bytes, png.image]
  const nFile = normalFile(ctx, character, motion)
  const normal = nFile === null ? null : readPng(nFile)
  const nImage = normal?.image ?? null
  const analysis = analyzeSheet(image, layout, production?.palette.colors ?? ctx.palette,
    production || ctx.paletteIssue === null ? null : paletteLabel(ctx), layoutIssue)
  const paletteCheck = analysis.checks.find((check) => check.id === 'palette')
  if (paletteCheck) paletteCheck.label = production ? '제작 팔레트' : '게임 팔레트'
  const gameColors = ctx.palette === null ? null : new Set(ctx.palette)
  const different = production && gameColors ? analysis.colors.filter((color) => !gameColors.has(color.hex)) : null
  // An _n.png that cannot be read or decoded fails the 노멀맵 row; the motion stays.
  const normalResult = nFile === null ? null : nImage === null ? unreadableNormal() : analyzeNormal(image, nImage, analysis.frameWidth)
  const checks = normalResult === null ? analysis.checks : [...analysis.checks, normalResult.check]
  const key = judgmentKey(character, motion)
  const judgment = ctx.judgments.assets[key]
  const verdict = judgment?.verdict ?? null
  const changed = verdict !== null && judgment?.fileHash !== motionHash(bytes, normal?.bytes ?? null)
  return {
    name: motion,
    file: toPosix(relative(ctx.gamePath, file)),
    sheet: {
      image: `data:image/png;base64,${bytes.toString('base64')}`,
      sheetWidth: image.width,
      sheetHeight: image.height,
      frameWidth: analysis.frameWidth,
      frameHeight: analysis.frameHeight,
      frameCount: analysis.frameCount
    },
    expectedFrames: analysis.expectedFrames,
    framesLabel: analysis.framesLabel,
    fps: ctx.judgments.fps[key] ?? ctx.settings.defaultFps ?? DEFAULT_FPS,
    durations: layout.durations,
    loop: layout.loop,
    frameIntents: layout.frameIntents?.length === analysis.frameCount ? layout.frameIntents : undefined,
    keyPoses: normalImage && layout.frameCount === analysis.frameCount ? readKeyPoses(dirname(file), layout) : undefined,
    checks,
    autoBadge: assetAutoBadge(checks.map((c) => c.status)),
    judgmentBadge: assetJudgmentBadge(verdict, changed),
    judgment: { verdict, memo: judgment?.memo ?? '', changed },
    colors: analysis.colors,
    offPalette: analysis.offPalette,
    offPixels: analysis.offPixels,
    offSummary: analysis.offSummary,
    gamePaletteDifference: different ? { colors: different.length, pixels: different.reduce((sum, color) => sum + color.count, 0) } : undefined,
    light:
      nFile === null || normal === null || nImage === null
        ? null
        : {
            normal: normalImage ? `data:image/png;base64,${normal.bytes.toString('base64')}` : '',
            normalFile: toPosix(relative(ctx.gamePath, nFile))
          },
    normalIssuePixels: normalResult?.issuePixels ?? [],
    noNormalNote: nFile === null && ctx.normalMaps ? noNormalNote(motion) : null
  }
}

function motionFacts(motion: MotionView): MotionFacts {
  return {
    checks: motion.checks.map((c) => c.status),
    verdict: motion.judgment.verdict,
    changed: motion.judgment.changed
  }
}

function readMotions(ctx: AssetContext, character: string, normalImage = false): MotionView[] {
  if (ctx.charRoot === null) return []
  const layout = readAssetLayout(join(ctx.charRoot, character))
  const production = readProductionPalette(ctx.gamePath, join(ctx.charRoot, character), character)
  return motionNames(ctx, character, Object.keys(layout.motions)).flatMap((motion) => {
    const sheet = Object.hasOwn(layout.motions, motion) ? layout.motions[motion] : UNKNOWN_LAYOUT
    return readMotion(ctx, character, motion, normalImage, sheet, layout.issue, production) ?? []
  })
}

export function listCharacters(gamePath: string): CharacterListView {
  const ctx = loadContext(gamePath)
  const characters: CharacterRow[] = characterNames(ctx.charRoot).map((name) => {
    const motions = readMotions(ctx, name)
    const info = readAssetInfo(join(ctx.charRoot!, name))
    return { name, displayName: info.displayName, kind: info.kind ?? assetKind(gamePath, name), badge: characterBadge(motions.map(motionFacts)), thumb: motions[0]?.sheet ?? null }
  })
  return {
    characterDir: ctx.settings.characterDir,
    dirExists: ctx.charRoot !== null && existsSync(ctx.charRoot),
    characters,
    normalMaps: ctx.normalMaps
  }
}

/** Imported assets without a maker spec keep the original character kind. */
function assetKind(gamePath: string, name: string): ReadyAssetKind {
  try {
    const value: unknown = JSON.parse(readFileSync(join(gamePath, 'art/make', name, 'spec.json'), 'utf8'))
    const parsed = parseSpec(value)
    return parsed.ok ? kindOf(parsed.value) : 'character'
  } catch {
    return 'character'
  }
}

export function getCharacter(gamePath: string, character: string): CharacterView | null {
  if (!isPlainName(character)) return null
  const ctx = loadContext(gamePath)
  if (ctx.charRoot === null) return null
  const dir = join(ctx.charRoot, character)
  if (!existsSync(dir)) return null
  const motions = readMotions(ctx, character, true)
  const info = readAssetInfo(dir)
  const kind = info.kind ?? assetKind(gamePath, character)
  const production = readProductionPalette(gamePath, dir, character)
  const { palette } = ctx.settings
  const paletteFile = production ? production.palette.file : palette
  const paletteName = paletteFile === null ? null : basename(paletteFile)
  const sizes = [...new Set(motions.map(({ sheet }) => kind === 'character'
    ? `${sheet.frameWidth}×${sheet.frameHeight}` : `${sheet.sheetWidth}×${sheet.sheetHeight}`))]
  const summary = [
    sizes.length === 1 ? sizes[0] : sizes.length > 1 ? `${kind === 'character' ? '동작' : '파일'}별 크기 ${sizes.join(' / ')}` : null,
    `${kind === 'character' ? '동작' : '이미지'} ${motions.length}개`,
    production ? `제작 팔레트 ${paletteName ?? `${production.palette.colors.length}색`}` : paletteLabel(ctx)
  ]
    .filter((part) => part !== null)
    .join(' · ')
  return {
    name: character,
    displayName: info.displayName,
    kind,
    presentation: readPresentation(dir, kind),
    dir: toPosix(relative(gamePath, dir)),
    summary,
    paletteName,
    paletteIssue: production ? null : ctx.paletteIssue,
    paletteSwatches: production?.palette.colors ?? ctx.palette ?? [],
    paletteSource: production ? 'production' : 'game',
    paletteOrigin: production?.origin,
    gamePalette: { name: palette === null ? null : basename(palette), issue: ctx.paletteIssue, swatches: ctx.palette ?? [] },
    motions,
    badge: characterBadge(motions.map(motionFacts)),
    body: rigBody(dir)
  }
}

/** 06-parts/rig.json's body (biped, quadruped, custom), null when the asset has no part rig or it cannot be read. */
function rigBody(dir: string): CharacterView['body'] {
  try {
    const rig: unknown = JSON.parse(readFileSync(join(dir, '06-parts', 'rig.json'), 'utf8'))
    if (typeof rig !== 'object' || rig === null || !('body' in rig)) return null
    return rig.body === 'biped' || rig.body === 'quadruped' || rig.body === 'custom' ? rig.body : null
  } catch {
    return null
  }
}

/** Facts of every readable motion of the game, for the sidebar count. */
export function assetMotionFacts(gamePath: string): MotionFacts[] {
  const ctx = loadContext(gamePath)
  return characterNames(ctx.charRoot).flatMap((name) => readMotions(ctx, name).map(motionFacts))
}

/** G/F: stores the verdict and memo with the current motionHash (clears 바뀜). verdict null + empty memo removes the entry. */
export function setAssetJudgment(gamePath: string, character: string, motion: string, verdict: Verdict | null, memo: string): void {
  if (!isPlainName(character) || !isPlainName(motion)) return
  const ctx = loadContext(gamePath)
  const file = motionFile(ctx, character, motion)
  if (file === null) return
  const nFile = normalFile(ctx, character, motion)
  const fileHash = motionHash(readFileSync(file), nFile === null ? null : readFileSync(nFile))
  updateJudgments(gamePath, (judgments) => {
    const key = judgmentKey(character, motion)
    if (verdict === null && memo === '') {
      delete judgments.assets[key]
      return
    }
    judgments.assets[key] = { verdict, memo, fileHash, at: new Date().toISOString() }
  })
}

/**
 * Memo typing: keeps the verdict, hash and time of the judgment, so a 바뀜 motion stays 바뀜 until G/F is pressed
 * again. Without a verdict this is setAssetJudgment(null, memo) (no verdict is never 바뀜).
 */
export function setAssetMemo(gamePath: string, character: string, motion: string, memo: string): void {
  if (!isPlainName(character) || !isPlainName(motion)) return
  const key = judgmentKey(character, motion)
  const previous = readJudgments(gamePath).assets[key]
  if (previous === undefined || previous.verdict === null) {
    setAssetJudgment(gamePath, character, motion, null, memo)
    return
  }
  updateJudgments(gamePath, (judgments) => {
    judgments.assets[key] = { ...previous, memo }
  })
}

export function setFps(gamePath: string, character: string, motion: string, fps: number): void {
  if (!isPlainName(character) || !isPlainName(motion)) return
  updateJudgments(gamePath, (judgments) => {
    judgments.fps[judgmentKey(character, motion)] = fps
  })
}

const REFERENCE_MOTIONS = ['기준그림', 'base']

/** Width × height from a PNG's header only (no pixels read); null when it is not a PNG. */
function pngSize(file: string): [number, number] | null {
  try {
    const head = readFileSync(file).subarray(0, 24)
    if (head.length < 24 || head.toString('latin1', 12, 16) !== 'IHDR') return null
    return [head.readUInt32BE(16), head.readUInt32BE(20)]
  } catch {
    return null
  }
}

/**
 * 에셋 목록's 게임에 들어간 것: name, kind and one short fact per registered asset, from asset.json and file names only
 * (no pixels, so 200 assets list quickly).
 */
export function registeredAssets(gamePath: string): { characterDir: string | null; dirExists: boolean; assets: { name: string; title: string; kind: ReadyAssetKind; detail: string }[] } {
  const settings = readSettings(gamePath)
  const charRoot = settings.characterDir === null ? null : resolve(gamePath, settings.characterDir)
  const assets = characterNames(charRoot).map((name) => {
    const dir = join(charRoot!, name)
    const info = readAssetInfo(dir)
    const kind = info.kind ?? assetKind(gamePath, name)
    const pictures = pngNames(charRoot, name).filter((png) => !png.toLowerCase().endsWith('_n') && !png.toLowerCase().endsWith('_albedo'))
    const motions = pictures.filter((png) => !REFERENCE_MOTIONS.includes(png))
    const size = pictures.length > 0 ? pngSize(join(dir, `${pictures[0]}.png`)) : null
    const detail = kind === 'character' ? (motions.length > 0 ? `동작 ${motions.length}개` : '기준 그림') : size ? `${size[0]}×${size[1]}` : '그림 없음'
    return { name, title: info.displayName ?? name, kind, detail }
  })
  return { characterDir: settings.characterDir, dirExists: charRoot !== null && existsSync(charRoot), assets }
}

/**
 * A registered asset's confirmed picture, for 그림체 참고 (style-ref.png): its 기준 그림 (a made character, with or
 * without parts), else the picture named after it (an item or prop), the tile strip (a material or tileset), its idle
 * motion, or its first picture. Absolute path; null when the asset or a picture is missing.
 */
export function registeredBasePicture(gamePath: string, name: string): string | null {
  if (!isPlainName(name)) return null
  const settings = readSettings(gamePath)
  if (settings.characterDir === null) return null
  const charRoot = resolve(gamePath, settings.characterDir)
  const pictures = pngNames(charRoot, name).filter((png) => !png.toLowerCase().endsWith('_n') && !png.toLowerCase().endsWith('_albedo')).sort()
  const picture = [...REFERENCE_MOTIONS, name, 'tiles', 'idle'].find((m) => pictures.includes(m)) ?? pictures[0]
  if (picture === undefined) return null
  const file = join(charRoot, name, `${picture}.png`)
  try {
    return realpathSync(file).startsWith(realpathSync(gamePath) + sep) && pngSize(file) !== null ? file : null
  } catch {
    return null
  }
}

/** 그림체 참고 choices: registered assets with a confirmed picture, by name. */
export function styleRefOptions(gamePath: string): StyleRefOption[] {
  return registeredAssets(gamePath).assets
    .filter((a) => registeredBasePicture(gamePath, a.name) !== null)
    .map(({ name, title, kind }) => ({ name, title, kind }))
}

/** A registered asset's card picture: the first frame of its reference (or first) motion, at most 64 px. */
export function registeredThumb(gamePath: string, name: string): SpriteSheet | null {
  if (!isPlainName(name)) return null
  const settings = readSettings(gamePath)
  if (settings.characterDir === null) return null
  const charRoot = resolve(gamePath, settings.characterDir)
  const dir = join(charRoot, name)
  const pictures = pngNames(charRoot, name).filter((png) => !png.toLowerCase().endsWith('_n') && !png.toLowerCase().endsWith('_albedo'))
  const motion = ['idle', ...REFERENCE_MOTIONS].find((m) => pictures.includes(m)) ?? pictures[0]
  if (motion === undefined) return null
  try {
    const source = PNG.sync.read(readFileSync(join(dir, `${motion}.png`)))
    const layout = readAssetLayout(dir).motions[motion]
    const frameWidth = layout?.frameWidth ?? source.width
    const frameHeight = layout?.frameHeight ?? source.height
    return smallPicture(source, Math.min(frameWidth, source.width), Math.min(frameHeight, source.height))
  } catch {
    return null
  }
}

/** The top-left `width`×`height` of `source`, shrunk (nearest pixel) to at most 64 px. */
export function smallPicture(source: PNG, width: number, height: number): SpriteSheet {
  const scale = Math.min(1, 64 / Math.max(width, height))
  const w = Math.max(1, Math.round(width * scale))
  const h = Math.max(1, Math.round(height * scale))
  const thumb = new PNG({ width: w, height: h })
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const from = (Math.floor(y / scale) * source.width + Math.floor(x / scale)) * 4
      source.data.copy(thumb.data, (y * w + x) * 4, from, from + 4)
    }
  }
  return { image: `data:image/png;base64,${PNG.sync.write(thumb).toString('base64')}`, sheetWidth: w, sheetHeight: h, frameWidth: w, frameHeight: h, frameCount: 1 }
}
