import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { basename, join, relative, resolve } from 'node:path'
import {
  assetAutoBadge,
  assetJudgmentBadge,
  characterBadge,
  type MotionFacts
} from '../../shared/status'
import type {
  CharacterListView,
  CharacterRow,
  CharacterView,
  GameSettings,
  Judgments,
  MotionView,
  Verdict
} from '../../shared/types'
import { readJudgments, readSettings, updateJudgments } from '../workbench'
import { analyzeSheet, decodePng, parseGpl, type Rgba } from './checks'

// Asset discovery and view models (spec §3): <characterDir>/<char>/<motion>.png.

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

function loadContext(gamePath: string): AssetContext {
  const settings = readSettings(gamePath)
  return {
    gamePath,
    settings,
    judgments: readJudgments(gamePath),
    charRoot: settings.characterDir === null ? null : resolve(gamePath, settings.characterDir),
    ...readPalette(gamePath, settings.palette)
  }
}

/** A set palette that is missing, unreadable or without `R G B` lines is reported, not checked against. */
function readPalette(gamePath: string, palette: string | null): Pick<AssetContext, 'palette' | 'paletteIssue'> {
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
function isPlainName(name: string): boolean {
  return name !== '' && name !== '.' && name !== '..' && !/[\\/]/.test(name)
}

function characterNames(charRoot: string | null): string[] {
  if (charRoot === null || !existsSync(charRoot)) return []
  return readdirSync(charRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b))
}

/** Motion names in settings.frameCounts order first (idle, walk, attack), then the rest by name. */
function motionNames(ctx: AssetContext, character: string): string[] {
  if (ctx.charRoot === null) return []
  const dir = join(ctx.charRoot, character)
  if (!existsSync(dir)) return []
  const names = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.png'))
    .map((entry) => entry.name.slice(0, -'.png'.length))
  const order = Object.keys(ctx.settings.frameCounts)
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

/** PNG bytes + pixels; null when the file cannot be read or decoded (e.g. mid-save). */
function readPng(file: string): { bytes: Buffer; image: Rgba } | null {
  try {
    const bytes = readFileSync(file)
    return { bytes, image: decodePng(bytes) }
  } catch {
    return null
  }
}

function readMotion(ctx: AssetContext, character: string, motion: string): MotionView | null {
  const file = motionFile(ctx, character, motion)
  if (file === null) return null
  const png = readPng(file)
  if (png === null) return null
  const { bytes, image } = png
  const analysis = analyzeSheet(image, motion, ctx.settings, ctx.palette, ctx.paletteIssue === null ? null : paletteLabel(ctx))
  const key = judgmentKey(character, motion)
  const judgment = ctx.judgments.assets[key]
  const verdict = judgment?.verdict ?? null
  const changed = verdict !== null && judgment?.fileHash !== sha1(bytes)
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
    checks: analysis.checks,
    autoBadge: assetAutoBadge(analysis.checks.map((c) => c.status)),
    judgmentBadge: assetJudgmentBadge(verdict, changed),
    judgment: { verdict, memo: judgment?.memo ?? '', changed },
    colors: analysis.colors,
    offPalette: analysis.offPalette,
    offPixels: analysis.offPixels,
    offSummary: analysis.offSummary
  }
}

function motionFacts(motion: MotionView): MotionFacts {
  return {
    checks: motion.checks.map((c) => c.status),
    verdict: motion.judgment.verdict,
    changed: motion.judgment.changed
  }
}

function readMotions(ctx: AssetContext, character: string): MotionView[] {
  return motionNames(ctx, character).flatMap((motion) => readMotion(ctx, character, motion) ?? [])
}

export function listCharacters(gamePath: string): CharacterListView {
  const ctx = loadContext(gamePath)
  const characters: CharacterRow[] = characterNames(ctx.charRoot).map((name) => {
    const motions = readMotions(ctx, name)
    return { name, badge: characterBadge(motions.map(motionFacts)), thumb: motions[0]?.sheet ?? null }
  })
  return {
    characterDir: ctx.settings.characterDir,
    dirExists: ctx.charRoot !== null && existsSync(ctx.charRoot),
    characters
  }
}

export function getCharacter(gamePath: string, character: string): CharacterView | null {
  if (!isPlainName(character)) return null
  const ctx = loadContext(gamePath)
  if (ctx.charRoot === null) return null
  const dir = join(ctx.charRoot, character)
  if (!existsSync(dir)) return null
  const motions = readMotions(ctx, character)
  const { frameWidth, frameHeight, palette } = ctx.settings
  const paletteName = palette === null ? null : basename(palette)
  const summary = [
    frameWidth !== null && frameHeight !== null ? `${frameWidth}×${frameHeight}` : null,
    `동작 ${motions.length}개`,
    paletteLabel(ctx)
  ]
    .filter((part) => part !== null)
    .join(' · ')
  return {
    name: character,
    dir: toPosix(relative(gamePath, dir)),
    summary,
    paletteName,
    paletteIssue: ctx.paletteIssue,
    paletteSwatches: ctx.palette ?? [],
    motions,
    badge: characterBadge(motions.map(motionFacts))
  }
}

/** Facts of every readable motion of the game, for the sidebar count. */
export function assetMotionFacts(gamePath: string): MotionFacts[] {
  const ctx = loadContext(gamePath)
  return characterNames(ctx.charRoot).flatMap((name) => readMotions(ctx, name).map(motionFacts))
}

/** G/F: stores the verdict and memo with the PNG's current sha1 (clears 바뀜). verdict null + empty memo removes the entry. */
export function setAssetJudgment(gamePath: string, character: string, motion: string, verdict: Verdict | null, memo: string): void {
  if (!isPlainName(character) || !isPlainName(motion)) return
  const ctx = loadContext(gamePath)
  const file = motionFile(ctx, character, motion)
  if (file === null) return
  const fileHash = sha1(readFileSync(file))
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
