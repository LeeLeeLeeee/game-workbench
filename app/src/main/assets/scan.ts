import { createHash } from 'node:crypto'
import { closeSync, existsSync, lstatSync, openSync, readdirSync, readFileSync, readSync, realpathSync } from 'node:fs'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { PNG } from 'pngjs'
import { trailPartName } from '../../shared/aixelImport'
import { MAX_TRAIL_PICTURE_BYTES, TRAIL_PARTS, trailPath, trailPictureProblem } from './aixelTrail'
import { idleMotion } from '../../shared/motionUse'
import { characterMotionSummary } from '../../shared/animation'
import { isMotionHand } from '../../shared/weapon'
import type { CharacterSizeReference } from '../../shared/contracts/maker'
import type { StandingAsset } from '../../shared/gameCheck'
import { realInside, within } from '../infra/pathGuard'
import { pngThumbnail } from '../infra/pngThumb'
import {
  assetAutoBadge,
  characterBadge,
  isAssetFps,
  partRigLabel,
} from '../../shared/assetsStatus'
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
} from '../../shared/types'
import { isRecord, readJudgments, readSettings, updateJudgments } from '../workbench'
import { parseSpec } from '../../shared/maker/files'
import { readMotionSounds } from '../../shared/motionSounds'
import { readGrounded, readLifts, readStrides } from '../../shared/stride'
import { readAixelManagement, readAixelRegistration } from '../aixel/library'
import { kindOf, type AssetIds, type ReadyAssetKind } from '../../shared/maker/kinds'
import { isPropLight, propLightSummary } from '../../shared/maker/prop'
import { analyzeNormal, analyzeSheet, decodePng, parseGpl, shadeChecks, unreadableNormal, type Rgba } from './checks'
import { WALL_SHADE_FILE, wallShadeSize } from '../../shared/maker/wall'
import { hasMotionPicture, readAssetInfo, readAssetLayout, UNKNOWN_LAYOUT } from './layout'
import { configuredRegistrationRoot } from './registeredDirectory'
import { readRegistration } from './registrationState'
import { readPresentation, readProductionPalette, type ProductionPalette } from './metadata'
import { isWeaponSlot } from './weaponSlot'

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
}

function loadContext(gamePath: string, useDefaultRoot = false): AssetContext {
  const settings = readSettings(gamePath)
  const charRoot = settings.characterDir === null && !useDefaultRoot ? null : configuredRegistrationRoot(gamePath, settings.characterDir)
  return {
    gamePath,
    settings,
    judgments: readJudgments(gamePath),
    charRoot,
    ...readPalette(gamePath, settings.palette)
  }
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

function judgmentKey(character: string, motion: string): string {
  return `${character}/${motion}`
}

/** A plain folder/file name; rejects anything that could leave the character folder. */
export function isPlainName(name: string): boolean {
  return name !== '' && name !== '.' && name !== '..' && !/[\\/]/.test(name)
}

/** `assets/effects`, `assets/skills` and the like hold other assets, never characters (even with characterDir `assets`). */
function isPlayFolder(charRoot: string, name: string): boolean {
  return (name === 'effects' || name === 'skills' || name === 'sounds' || name === 'ui' || name === 'fonts') && basename(charRoot) === 'assets'
}

function characterNames(gamePath: string, charRoot: string | null): string[] {
  if (charRoot === null || !existsSync(charRoot)) return []
  const root = realpathSync.native(charRoot)
  const game = realpathSync.native(gamePath)
  const generated = join(game, 'generated')
  if (within(root, join(generated, 'asset-effects'))) return []
  const reserved = root === game ? 'generated' : root === generated ? 'asset-effects' : null
  return readdirSync(charRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== reserved && !entry.name.startsWith('.') && !isPlayFolder(charRoot, entry.name))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b))
}

export function registeredAssetIds(gamePath: string): AssetIds['registered'] {
  const { characterDir } = readSettings(gamePath)
  if (characterDir === null) return []
  const root = resolve(gamePath, characterDir)
  return characterNames(gamePath, root).map((name) => ({
    name, kind: readAssetInfo(join(root, name)).kind ?? assetKind(gamePath, name)
  }))
}

/** File names without `.png` of the PNGs in a character folder. */
function pngNames(charRoot: string | null, character: string, manifest?: ReturnType<typeof readAssetLayout>): string[] {
  if (charRoot === null) return []
  const dir = join(charRoot, character)
  if (!existsSync(dir)) return []
  const names = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.png'))
    .map((entry) => entry.name.slice(0, -'.png'.length))
  const part = /^trail-(head|body|tail)$/i
  if (!names.some(name => part.test(name))) return names
  const layout = manifest ?? readAssetLayout(dir)
  return layout.trail || layout.trailIssue ? names.filter(name => !part.test(name)) : names
}

/** `<m><suffix>` with a `<m>` among `names`, compared without case like motionFile. */
function isCompanion(name: string, names: string[], suffix: string): boolean {
  const lower = name.toLowerCase()
  if (!lower.endsWith(suffix)) return false
  const base = lower.slice(0, -suffix.length)
  return names.some((other) => other.toLowerCase() === base)
}

/** The inspection screen also shows loose PNGs, excluding normal maps and albedo companions. */
function loosePictures(root: string, character: string, layout: ReturnType<typeof readAssetLayout>): string[] {
  const known = new Set(Object.keys(layout.motions).map(name => name.normalize('NFC')))
  const all = pngNames(root, character, layout)
  return all.filter(name => !known.has(name.normalize('NFC')) && !isCompanion(name, all, '_n') && !isCompanion(name, all, '_albedo'))
    .sort((a, b) => a.localeCompare(b))
}

function motionFile(ctx: AssetContext, character: string, motion: string): string | null {
  if (ctx.charRoot === null) return null
  const dir = join(ctx.charRoot, character)
  if (hasMotionPicture(dir, motion)) return join(dir, motion + '.png')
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
function readMotion(ctx: AssetContext, character: string, motion: string, normalImage: boolean, layout: SheetLayout, layoutIssue: string | null, production: ProductionPalette | null,
  mode: 'illustration' | 'smooth' | 'dot', inspection: boolean, shade: ReturnType<typeof wallShadeSize> = null): MotionView | null {
  const file = motionFile(ctx, character, motion)
  if (file === null) return null
  const png = readPng(file)
  if (png === null || png.image === null) return null
  const [bytes, image] = [png.bytes, png.image]
  const nFile = normalFile(ctx, character, motion)
  const normal = nFile === null ? null : readPng(nFile)
  const nImage = normal?.image ?? null
  const smooth = mode === 'smooth'
  const analysis = analyzeSheet(image, layout, production?.palette.colors ?? (smooth ? null : ctx.palette),
    production || ctx.paletteIssue === null ? null : paletteLabel(ctx), layoutIssue, normalImage && mode === 'dot',
    { limit: mode !== 'dot', inspection, gamePalette: production && !smooth ? ctx.palette : null })
  if (smooth) analysis.checks = analysis.checks.filter(({ id }) => id !== 'transparency' && (id !== 'palette' || production))
  const paletteCheck = analysis.checks.find((check) => check.id === 'palette')
  if (paletteCheck) paletteCheck.label = production ? '제작 팔레트' : '게임 팔레트'
  // An _n.png that cannot be read or decoded fails the 노멀맵 row; the motion stays.
  const normalResult = nFile === null ? null : nImage === null ? unreadableNormal() : analyzeNormal(image, nImage, analysis.frameWidth)
  const sheetChecks = shade && basename(file).toLowerCase() === WALL_SHADE_FILE ? shadeChecks(analysis.checks, image, shade) : analysis.checks
  const checks = normalResult === null ? sheetChecks : [...sheetChecks, normalResult.check]
  const key = judgmentKey(character, motion)
  const sheetHash = layout.partRig || layout.weaponless ? createHash('sha256').update(bytes).digest('hex') : undefined
  const matchesLayout = layout.frameWidth === analysis.frameWidth && layout.frameHeight === analysis.frameHeight && layout.frameCount === analysis.frameCount
  return {
    name: motion,
    ...(layout === UNKNOWN_LAYOUT ? { unregistered: true } : {}),
    file: toPosix(relative(ctx.gamePath, file)),
    sheet: {
      image: `data:image/png;base64,${bytes.toString('base64')}`,
      sheetWidth: image.width,
      sheetHeight: image.height,
      ...(smooth && { display: 'smooth' as const }),
      frameWidth: analysis.frameWidth,
      frameHeight: analysis.frameHeight,
      frameCount: analysis.frameCount
    },
    expectedFrames: analysis.expectedFrames,
    hasVisibleFrames: analysis.hasVisibleFrames,
    paintedTop: analysis.paintedTop,
    framesLabel: analysis.framesLabel,
    fps: isAssetFps(ctx.judgments.fps[key]) ? ctx.judgments.fps[key] : DEFAULT_FPS,
    ...(layout.hold !== undefined && { hold: layout.hold }),
    durations: layout.durations,
    ...(layout.of && layout.dir ? { of: layout.of, dir: layout.dir } : {}),
    groundY: layout.partRig?.groundY ?? layout.directionGroundY,
    hurtboxes: layout.hurtboxes,
    hurtboxProblem: layout.hurtboxProblem,
    hand: isMotionHand(layout.hand, analysis.frameCount, analysis.frameWidth, analysis.frameHeight) ? layout.hand : undefined,
    ...(layout.partRig?.weapon || layout.weaponless ? { hasOriginalWeapon: true } : {}),
    weaponless: layout.weaponless && layout.weaponless.sheetSha256 === sheetHash && matchesLayout ? layout.weaponless : undefined,
    partRig: layout.partRig && layout.partRigSheetSha256 === sheetHash && matchesLayout
      ? layout.partRig : undefined,
    loop: layout.loop,
    strides: readStrides(layout.strides, analysis.frameCount),
    grounded: readGrounded(layout.grounded, analysis.frameCount),
    lifts: readLifts(layout.lifts, analysis.frameCount),
    sounds: readMotionSounds(layout.sounds, analysis.frameCount),
    ...(layout.pictureSource ? { pictureSource: layout.pictureSource } : {}),
    frameIntents: layout.frameIntents?.length === analysis.frameCount ? layout.frameIntents : undefined,
    keyPoses: normalImage && layout.frameCount === analysis.frameCount ? readKeyPoses(dirname(file), layout) : undefined,
    checks,
    autoBadge: assetAutoBadge(checks.filter(c => !smooth || !['size', 'frameCount'].includes(c.id) || c.status !== 'pass').map(c => c.status)),
    ...(analysis.colorStats && { colorStats: analysis.colorStats }),
    ...(analysis.checkColors && { checkColors: analysis.checkColors }),
    colors: analysis.colors,
    offPalette: analysis.offPalette,
    offPixels: analysis.offPixels,
    offSummary: analysis.offSummary,
    gamePaletteDifference: smooth ? null : analysis.gamePaletteDifference,
    light:
      nFile === null || normal === null || nImage === null
        ? null
        : {
            normal: normalImage ? `data:image/png;base64,${normal.bytes.toString('base64')}` : '',
            normalFile: toPosix(relative(ctx.gamePath, nFile))
          },
    normalIssuePixels: normalResult?.issuePixels ?? []
  }
}

function readSheetMetadata(file: string): unknown {
  try {
    return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null
  } catch {
    return null
  }
}

function smoothAsset(dir: string, kind: ReadyAssetKind, layout = readAssetLayout(dir)): boolean {
  if (kind === 'character') return layout.display === 'smooth'
  if (kind !== 'prop' && kind !== 'item' && kind !== 'map' && kind !== 'tileset') return false
  const raw = readSheetMetadata(join(dir, kind + '.json'))
  return kind === 'map' ? smoothRoom(dirname(dir), raw) : isRecord(raw) && raw.display === 'smooth'
}

/** Whether a room's one saved picture has any smooth picture in it: only a quarter floor can say so itself. `known` keeps the answers for the next room. */
export function smoothRoom(charRoot: string, map: unknown, known = new Map<string, boolean>()): boolean {
  if (!isRecord(map)) return false
  const list = (value: unknown) => Array.isArray(value) ? value.filter(isRecord) : []
  if ([map.ground, ...list(map.pictures)].some((picture) => isRecord(picture) && picture.display === 'smooth')) return true
  const placed: [ReadyAssetKind, unknown][] = [
    ...list(map.actors).map(({ asset }): [ReadyAssetKind, unknown] => ['character', asset]),
    ...list(map.items).map(({ asset }): [ReadyAssetKind, unknown] => ['item', asset]),
    ...list(map.props).map(({ name }): [ReadyAssetKind, unknown] => ['prop', name]),
    ...list(map.exits).map(({ frame }): [ReadyAssetKind, unknown] => ['prop', frame])
  ]
  return placed.some(([kind, name]) => {
    if (typeof name !== 'string' || !isPlainName(name)) return false
    const smooth = known.get(name) ?? smoothAsset(join(charRoot, name), kind)
    known.set(name, smooth)
    return smooth
  })
}

function readMotions(ctx: AssetContext, character: string, detail?: { kind: ReadyAssetKind; inspection: boolean; layout: ReturnType<typeof readAssetLayout> }): MotionView[] {
  if (ctx.charRoot === null) return []
  const dir = join(ctx.charRoot, character)
  const layout = detail?.layout ?? readAssetLayout(dir)
  const production = readProductionPalette(ctx.gamePath, dir, character)
  const shade = wallShadeSize(readSheetMetadata(join(dir, 'wall.json')))
  // A large room can have millions of off-palette pixels. The viewer finds them on the decoded image when selected.
  const kind = detail?.kind ?? readAssetInfo(dir).kind ?? assetKind(ctx.gamePath, character)
  const smooth = smoothAsset(dir, kind, layout)
  const mode = kind === 'map' ? 'illustration' : smooth && kind !== 'item' && kind !== 'tileset' ? 'smooth' : 'dot'
  const order = Object.keys(layout.motions)
  const registered = order.filter(name => hasMotionPicture(dir, name))
  return [...registered, ...loosePictures(ctx.charRoot, character, layout)].flatMap((motion) => {
    const sheet = Object.hasOwn(layout.motions, motion) ? layout.motions[motion] : UNKNOWN_LAYOUT
    const view = readMotion(ctx, character, motion, detail !== undefined, sheet, layout.issue, production, mode, !!detail?.inspection, shade)
    if (view && smooth) view.sheet.display = 'smooth'
    return view ?? []
  })
}

export function listCharacters(gamePath: string): CharacterListView {
  const ctx = loadContext(gamePath)
  const characters: CharacterRow[] = characterNames(gamePath, ctx.charRoot).map((name) => {
    const motions = readMotions(ctx, name)
    const info = readAssetInfo(join(ctx.charRoot!, name))
    const kind = info.kind ?? assetKind(gamePath, name)
    const thumb = kind === 'character' ? idleMotion(motions) : motions[0]
    return { name, displayName: info.displayName, role: info.role, kind, badge: characterBadge(motions.map((m) => m.autoBadge)), thumb: thumb?.sheet ?? null }
  })
  return {
    characterDir: ctx.settings.characterDir,
    dirExists: ctx.charRoot !== null && existsSync(ctx.charRoot),
    characters
  }
}

/** Names (as the asset list shows them) of registered assets with a colour outside the game palette: an asset with its own production palette is compared with the game palette too. */
export function offGamePaletteAssets(gamePath: string): string[] {
  const ctx = loadContext(gamePath)
  if (ctx.palette === null) return []
  return characterNames(gamePath, ctx.charRoot).filter((name) => readMotions(ctx, name).some((motion) =>
    motion.gamePaletteDifference !== null && (motion.gamePaletteDifference ? motion.gamePaletteDifference.colors > 0 : motion.offPalette.length > 0)))
    .map((name) => readAssetInfo(join(ctx.charRoot!, name)).displayName ?? name)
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

/** A registered asset's absolute folder and kind; null when the name is not a folder of the character folder. */
export function registeredAsset(gamePath: string, name: string): { dir: string; kind: ReadyAssetKind } | null {
  if (!isPlainName(name)) return null
  const settings = readSettings(gamePath)
  if (settings.characterDir === null) return null
  const charRoot = resolve(gamePath, settings.characterDir)
  if (!characterNames(gamePath, charRoot).includes(name)) return null
  const dir = join(charRoot, name)
  return { dir, kind: readAssetInfo(dir).kind ?? assetKind(gamePath, name) }
}

function trailPictures(game: string, dir: string, layout: ReturnType<typeof readAssetLayout>): Pick<CharacterView, 'trail' | 'trailIssue'> {
  const { trail, trailIssue } = layout
  if (!trail) return trailIssue ? { trailIssue } : {}
  const images = { head: '', body: '', tail: '' }
  for (const part of TRAIL_PARTS) {
    const file = join(dir, trailPath(part))
    const label = trailPartName(trail.kind, part)
    const issue = { trailIssue: `${label} 그림을 읽을 수 없습니다. aixel에서 다시 보낸 뒤 가져오세요.` }
    try {
      const info = lstatSync(file)
      if (!info.isFile() || info.size > MAX_TRAIL_PICTURE_BYTES || !realInside(file, game)) return issue
      const size = pngSize(file)
      if (!size || size[0] !== trail[part].width || size[1] !== trail[part].height) return issue
      const bytes = readFileSync(file)
      if (trailPictureProblem(trail, part, bytes)) return issue
      images[part] = `data:image/png;base64,${bytes.toString('base64')}`
    } catch {
      return issue
    }
  }
  return { trail: { ...trail, images } }
}

export function getCharacter(gamePath: string, character: string, inspection = false): CharacterView | null {
  if (!isPlainName(character)) return null
  const ctx = loadContext(gamePath, true)
  if (ctx.charRoot === null) return null
  const dir = join(ctx.charRoot, character)
  if (!existsSync(dir)) return null
  const layout = readAssetLayout(dir)
  const info = readAssetInfo(dir)
  const kind = info.kind ?? assetKind(gamePath, character)
  const motions = readMotions(ctx, character, { kind, layout, inspection })
  const production = readProductionPalette(gamePath, dir, character)
  const { palette } = ctx.settings
  const paletteFile = production ? production.palette.file : palette
  const paletteName = paletteFile === null ? null : basename(paletteFile)
  const sizes = [...new Set(motions.map(({ sheet }) => kind === 'character'
    ? `${sheet.frameWidth}×${sheet.frameHeight}` : `${sheet.sheetWidth}×${sheet.sheetHeight}`))]
  const managed = readAixelManagement(gamePath, dir)
  const summary = [
    sizes.length === 1 ? sizes[0] : sizes.length > 1 ? `${kind === 'character' ? '동작' : '파일'}별 크기 ${sizes.join(' / ')}` : null,
    kind === 'character' ? characterMotionSummary(motions) : `이미지 ${motions.length}개`,
    kind === 'character' && managed?.rig ? partRigLabel(managed.rig) : null,
    production ? `제작 팔레트 ${paletteName ?? `${production.palette.colors.length}색`}` : paletteLabel(ctx),
    kind === 'prop' ? propLightLabel(dir) : null
  ]
    .filter((part) => part !== null)
    .join(' · ')
  return {
    name: character,
    ...(kind === 'character' ? trailPictures(gamePath, dir, layout) : {}),
    displayName: info.displayName,
    role: info.role,
    ...(layout.portrait && { portrait: layout.portrait }),
    ...(info.gameScale !== undefined ? { gameScale: info.gameScale } : {}),
    kind,
    ...(kind === 'map' ? { hasRoomWork: existsSync(join(gamePath, 'art/make', character, '05-map/placement.json')) ||
      (existsSync(join(gamePath, 'art/make', character, 'registered.json')) &&
        readRegistration(gamePath, join('art', 'make', character), character, relative(gamePath, dir)).state === 'v1') } : {}),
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
    ...(layout.directions ? { directions: layout.directions } : {}),
    reactions: layout.reactions,
    swapWeapon: layout.swapWeapon,
    reactionWarnings: layout.reactionWarnings,
    badge: characterBadge(motions.map((m) => m.autoBadge)),
    ...(managed ? { aixelManaged: true, ...(managed.assetId ? { aixelAssetId: managed.assetId } : {}), ...(managed.rig ?? EMPTY_RIG) } : rigFeatures(dir))
  }
}

const EMPTY_RIG = { body: null, weaponPart: false, hasPartRig: false }

function rigFeatures(dir: string): Pick<CharacterView, 'body' | 'weaponPart' | 'hasPartRig'> {
  const rigFile = join(dir, '06-parts', 'rig.json')
  if (!existsSync(rigFile)) return EMPTY_RIG
  try {
    const rig: unknown = JSON.parse(readFileSync(rigFile, 'utf8'))
    if (!isRecord(rig)) return EMPTY_RIG
    const { body, slots } = rig
    return {
      body: body === 'biped' || body === 'quadruped' || body === 'custom' ? body : null,
      weaponPart: Array.isArray(slots) && slots.some(isWeaponSlot),
      hasPartRig: Array.isArray(slots) && slots.some(slot => isRecord(slot) && typeof slot.part === 'string')
    }
  } catch {
    return EMPTY_RIG
  }
}

export function setFps(gamePath: string, character: string, motion: string, fps: number): void {
  if (!isAssetFps(fps)) throw new Error('재생 속도는 초당 1~60프레임 정수여야 합니다.')
  if (!isPlainName(character) || !isPlainName(motion)) return
  updateJudgments(gamePath, (judgments) => {
    judgments.fps[judgmentKey(character, motion)] = fps
  })
}

const REFERENCE_MOTIONS = ['기준그림', 'base']

/** Width × height from a PNG's header only (no pixels read); null when it is not a PNG. */
function pngSize(file: string): [number, number] | null {
  try {
    const head = Buffer.alloc(24)
    const fd = openSync(file, 'r')
    try {
      if (readSync(fd, head, { length: head.length, position: 0 }) !== head.length) return null
      if (head.readBigUInt64BE(0) !== 0x89504e470d0a1a0an || head.toString('latin1', 12, 16) !== 'IHDR') return null
      return [head.readUInt32BE(16), head.readUInt32BE(20)]
    } finally {
      closeSync(fd)
    }
  } catch {
    return null
  }
}

/**
 * 에셋 목록's 게임에 들어간 것: name, kind and one short fact per registered asset, from asset.json, file names and picture headers
 * (no pixels, so 200 assets list quickly).
 */
export function registeredAssets(gamePath: string): { characterDir: string | null; dirExists: boolean; assets: { name: string; title: string; kind: ReadyAssetKind; detail: string; hasPictures: boolean; aixelManaged?: true }[] } {
  const settings = readSettings(gamePath)
  const charRoot = settings.characterDir === null ? null : resolve(gamePath, settings.characterDir)
  const assets = characterNames(gamePath, charRoot).map((name) => {
    const dir = join(charRoot!, name)
    const info = readAssetInfo(dir)
    const kind = info.kind ?? assetKind(gamePath, name)
    const pictures = pngNames(charRoot, name).filter((png) => !png.toLowerCase().endsWith('_n') && !png.toLowerCase().endsWith('_albedo'))
    const bases = kind === 'character' && pictures.some(png => png.startsWith('기준그림-')) ? readAssetLayout(dir).motions : {}
    const directions = pictures.filter(png => bases[png]?.of === '기준그림').length
    const motions = pictures.filter(png => !REFERENCE_MOTIONS.includes(png) && bases[png]?.of !== '기준그림')
    const size = kind !== 'character' && pictures.length > 0 ? pngSize(join(dir, `${pictures[0]}.png`)) : null
    const detail = kind === 'character' ? (motions.length > 0 ? `동작 ${motions.length}개` : '기준 그림') : size ? `${size[0]}×${size[1]}` : '그림 없음'
    return { name, title: info.displayName ?? name, kind, detail: detail + (directions ? ` · 방향 그림 ${directions}개` : ''),
      hasPictures: pictures.length > 0, ...(readAixelRegistration(dir) ? { aixelManaged: true as const } : {}) }
  })
  return { characterDir: settings.characterDir, dirExists: charRoot !== null && existsSync(charRoot), assets }
}

export function registeredHandoffAssets(gamePath: string) {
  const { characterDir } = readSettings(gamePath)
  if (characterDir === null) return []
  const root = resolve(gamePath, characterDir)
  return characterNames(gamePath, root).map(name => {
    const dir = join(root, name)
    const info = readAssetInfo(dir)
    const kind = info.kind ?? assetKind(gamePath, name)
    const pictures = kind === 'character' ? pngNames(root, name) : []
    const motions = pictures.filter(picture => !REFERENCE_MOTIONS.includes(picture) &&
      !picture.startsWith('기준그림-') && !isCompanion(picture, pictures, '_n') && !isCompanion(picture, pictures, '_albedo'))
    return { name, dir, kind, info, motions }
  })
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

export function cropCharacterFrame(source: PNG, frameWidth = source.width, frameHeight = source.height) {
  let left = frameWidth, right = -1, top = frameHeight, bottom = -1
  for (let y = 0; y < frameHeight; y++) {
    for (let x = 0; x < frameWidth; x++) {
      if (source.data[(y * source.width + x) * 4 + 3] === 0) continue
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      bottom = y
    }
  }
  if (right < left) return null
  const width = right - left + 1
  const height = bottom - top + 1
  const crop = new PNG({ width, height })
  PNG.bitblt(source, crop, left, top, width, height, 0, 0)
  return { width, height, image: `data:image/png;base64,${PNG.sync.write(crop).toString('base64')}` }
}

/** Usable registered characters, cropped to its visible pixels at the original scale. */
export const registeredCharacterScales = (gamePath: string): CharacterSizeReference[] =>
  standingAssets(gamePath, ['character']).map(({ name, title, image, width, height }) => ({ name, title, image, width, height }))

/** The same of these kinds, in their order. */
export function standingAssets(gamePath: string, kinds: readonly ReadyAssetKind[]): StandingAsset[] {
  const sizes: StandingAsset[] = []
  const { assets } = registeredAssets(gamePath)
  for (const { kind, name, title } of kinds.flatMap((wanted) => assets.filter((asset) => asset.kind === wanted))) {
    const file = registeredBasePicture(gamePath, name)
    if (file === null) continue
    try {
      const source = PNG.sync.read(readFileSync(file))
      const asset = readAssetLayout(dirname(file))
      const layout = asset.motions[basename(file, '.png')]
      const frameWidth = Math.min(layout?.frameWidth ?? source.width, source.width)
      const frameHeight = Math.min(layout?.frameHeight ?? source.height, source.height)
      const cropped = cropCharacterFrame(source, frameWidth, frameHeight)
      if (!cropped) continue
      const { role, gameScale = 1 } = readAssetInfo(dirname(file))
      if (role === 'portrait') continue
      sizes.push({ kind, name, title, ...(role ? { role } : {}), scale: gameScale, ...cropped, ...(smoothAsset(dirname(file), kind, asset) && { display: 'smooth' as const }) })
    } catch {
      continue
    }
  }
  return sizes
}

/** 그림체 참고 choices: registered assets with a confirmed picture, by name. */
export function styleRefOptions(gamePath: string): StyleRefOption[] {
  return registeredAssets(gamePath).assets
    .filter((a) => registeredBasePicture(gamePath, a.name) !== null)
    .map(({ name, title, kind }) => ({ name, title, kind }))
}

/** Rows from the first to the last painted one in the top-left `width`×`height`; 0 when nothing is painted. */
function drawnHeight(source: PNG, width: number, height: number): number {
  let top = -1
  let bottom = -1
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (source.data[(y * source.width + x) * 4 + 3] === 0) continue
    if (top < 0) top = y
    bottom = y
    break
  }
  return top < 0 ? 0 : bottom - top + 1
}

/** A registered asset's card picture: the first frame of its idle, reference or first motion, at most 64 px. */
export function registeredThumb(gamePath: string, name: string): SpriteSheet | null {
  if (!isPlainName(name)) return null
  const settings = readSettings(gamePath)
  if (settings.characterDir === null) return null
  const charRoot = resolve(gamePath, settings.characterDir)
  const dir = join(charRoot, name)
  try {
    const manifest = readAssetLayout(dir)
    const { motions } = manifest
    const order = Object.keys(motions)
    const kind = readAssetInfo(dir).kind ?? assetKind(gamePath, name)
    if (!order.length && kind === 'character') return null
    const ordered = order.length ? order.filter(id => hasMotionPicture(dir, id)) : loosePictures(charRoot, name, manifest)
    const motion = order.length ? idleMotion(ordered.map((name) => ({ name, of: motions[name]?.of })))?.name :
      REFERENCE_MOTIONS.find((name) => ordered.includes(name)) ?? ordered[0]
    if (!motion) return null
    const source = PNG.sync.read(readFileSync(join(dir, `${motion}.png`)))
    const layout = motions[motion]
    const frameWidth = layout?.frameWidth ?? source.width
    const frameHeight = layout?.frameHeight ?? source.height
    const width = Math.min(frameWidth, source.width)
    const height = Math.min(frameHeight, source.height)
    return { ...pngThumbnail(source, width, height, smoothAsset(dir, kind, manifest)), drawnHeight: drawnHeight(source, width, height) }
  } catch {
    return null
  }
}

/** "빛 · 따뜻한 색 · 보통 · 약 3칸" for a registered prop that gives off light; null for other props. */
function propLightLabel(dir: string): string | null {
  try {
    const meta: unknown = JSON.parse(readFileSync(join(dir, 'prop.json'), 'utf8'))
    if (!meta || typeof meta !== 'object' || !('light' in meta) || !isPropLight(meta.light)) return null
    const tileSize = 'tileSize' in meta && typeof meta.tileSize === 'number' ? meta.tileSize : 32
    return propLightSummary(meta.light, tileSize)
  } catch {
    return null
  }
}
