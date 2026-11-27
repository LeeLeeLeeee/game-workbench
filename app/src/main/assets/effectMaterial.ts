import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, sep } from 'node:path'
import { PNG } from 'pngjs'
import { effectTargetFile, hasEffectsTab, validTargetKey } from '../../shared/assetEffects'
import { godotEffectShader, selectShaderEffects } from '../../shared/effectShader'
import { PLAY_ID } from '../../shared/validators'
import { within } from '../infra/pathGuard'
import { sha256 } from '../infra/jsonStore'
import { readAssetEffects } from './assetEffects'
import { readAssetLayout } from './layout'
import { registeredAsset } from './scan'
import { registrationJson, registrationPath, safeRegistrationPath } from './registrationOutput'
import { REGISTRATION_MARKER, registrationRecordPath } from './registrationState'
import { isRecord } from '../workbench'

export interface EffectMaterialStatus {
  state: 'missing' | 'same' | 'different'
  folder: string
  madeAt: string | null
}

const material = `[gd_resource type="ShaderMaterial" load_steps=2 format=3]

[ext_resource type="Shader" path="effect.gdshader" id="1"]

[resource]
shader = ExtResource("1")
`

function materialTarget(game: string, asset: string, key: string) {
  const found = registeredAsset(game, asset)
  if (!found || !hasEffectsTab(found.kind) || !validTargetKey(found.kind, key)) throw new Error('효과를 넣을 수 없는 대상입니다.')
  if (found.kind === 'character' && ['base', '기준그림'].includes(key)) throw new Error('기준그림에는 효과를 넣을 수 없습니다.')
  const target = found.kind === 'character' ? key : key.slice(0, -4)
  // Keep unusual PNG stems (including ".png" and "..png") distinct and inside the output root.
  const parts = target.split('/').map(part => /^\.*$|^~/.test(part) ? `~${part}` : part)
  let folder = realpathSync(game)
  for (const part of ['generated', 'asset-effects', found.kind, asset, ...parts]) {
    folder = join(folder, part)
    const stat = lstatSync(folder, { throwIfNoEntry: false })
    if (!stat) continue
    if (!stat.isDirectory()) throw new Error(`일반 폴더가 아닙니다: ${folder}`)
    folder = realpathSync.native(folder)
  }
  return { ...found, folder }
}

function source(game: string, asset: string, key: string, target: ReturnType<typeof materialTarget>) {
  const picture = realpathSync(join(target.dir, effectTargetFile(target.kind, key)))
  if (!picture.startsWith(realpathSync(target.dir) + sep)) throw new Error('등록 폴더 밖의 그림입니다.')
  const bytes = readFileSync(picture)
  const { width, height } = PNG.sync.read(bytes)
  const layout = target.kind === 'character' ? readAssetLayout(target.dir).motions[key] : undefined
  const frameWidth = Math.min(width, layout?.frameWidth ?? width)
  const saved = readAssetEffects(game, asset)
  if (saved.problem) throw new Error(saved.problem)
  const effects = selectShaderEffects(saved.file.targets[key] ?? []).active
  const shader = godotEffectShader(effects, frameWidth, height)
  const sourceHash = sha256(bytes)
  const settingsHash = sha256(JSON.stringify(effects.map(({ kind, values }) => ({ kind, values }))))
  return { enabled: effects.length, shader: `// source-sha256 ${sourceHash}\n// settings-sha256 ${settingsHash}\n${shader}` }
}

function output(path: string): string | null {
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (!stat) return null
  if (!stat.isFile()) throw new Error(`일반 파일이 아닙니다: ${path}`)
  return readFileSync(path, 'utf8')
}

export function getEffectMaterial(game: string, asset: string, key: string): EffectMaterialStatus {
  const target = materialTarget(game, asset, key)
  const { folder } = target
  const shader = output(join(folder, 'effect.gdshader'))
  const tres = output(join(folder, 'effect.tres'))
  if (shader === null && tres === null) return { state: 'missing', folder, madeAt: null }
  const madeAt = shader?.match(/^\/\/ made-at (\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z)\n/)?.[1] ?? null
  if (!madeAt || tres !== material) return { state: 'different', folder, madeAt }
  const current = source(game, asset, key, target)
  const same = current.enabled > 0 && shader === `// made-at ${madeAt}\n${current.shader}`
  return { state: same ? 'same' : 'different', folder, madeAt }
}

function protectRegisteredAssets(game: string, sourceDir: string, folder: string) {
  const makers = registrationPath(game, 'art/make')
  if (makers.stat?.isDirectory()) {
    for (const entry of readdirSync(makers.path, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const recordPath = registrationRecordPath('art/make/' + entry.name)
      if (!registrationPath(game, recordPath).stat) continue
      let raw: unknown
      try { raw = registrationJson(game, recordPath) } catch { /* A damaged record may still have a game marker. */ }
      if (!isRecord(raw) || !safeRegistrationPath(raw.dir)) continue
      const dir = join(realpathSync(game), raw.dir)
      if (within(dir, folder) || within(folder, dir)) throw new Error(`머티리얼 출력 위치가 등록 폴더와 겹칩니다: ${dir}`)
    }
  }
  const roots = [
    { path: dirname(sourceDir), art: true },
    ...['effects', 'skills', 'sounds'].map(kind => ({ path: join(game, 'assets', kind), art: false }))
  ]
  for (const root of roots) {
    if (!existsSync(root.path)) continue
    const parent = realpathSync.native(root.path)
    if (!within(folder, parent) && !within(parent, folder)) continue
    for (const entry of readdirSync(parent, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const dir = join(parent, entry.name)
      if (!within(folder, dir) && !within(dir, folder)) continue
      if (root.art) {
        // Discovery hides output folders. Still protect existing art at that location.
        // A registered picture folder has a manifest, maker registration or a legacy PNG.
        const hasArt = dir === realpathSync.native(sourceDir) || existsSync(join(dir, 'asset.json'))
          || !!lstatSync(join(dir, REGISTRATION_MARKER), { throwIfNoEntry: false })
          || existsSync(join(dir, 'asset-effects.json')) || existsSync(join(game, 'art/make', entry.name, 'registered.json'))
          || readdirSync(dir, { withFileTypes: true }).some(child => child.isFile() && /\.png$/i.test(child.name))
        if (!hasArt && within(folder, dir, false)) continue
      } else if (!PLAY_ID.test(entry.name)) continue
      throw new Error(`머티리얼 출력 위치가 등록 폴더와 겹칩니다: ${dir}`)
    }
  }
}

export function makeEffectMaterial(game: string, asset: string, key: string): EffectMaterialStatus {
  const target = materialTarget(game, asset, key)
  protectRegisteredAssets(game, target.dir, target.folder)
  const current = source(game, asset, key, target)
  if (!current.enabled) throw new Error('켠 효과가 없습니다.')
  const { folder } = target
  mkdirSync(folder, { recursive: true })
  const shaderPath = join(folder, 'effect.gdshader')
  const tresPath = join(folder, 'effect.tres')
  const oldShader = output(shaderPath)
  const oldTres = output(tresPath)
  const stage = mkdtempSync(join(folder, '.effect-'))
  const madeAt = new Date().toISOString()
  let keepBackup = false
  try {
    writeFileSync(join(stage, 'new-shader'), `// made-at ${madeAt}\n${current.shader}`)
    // A generated .tres always refers to its sibling shader. Normal rebuilds only replace the shader.
    if (oldTres !== material) {
      writeFileSync(join(stage, 'new-material'), material)
      if (oldTres !== null) copyFileSync(tresPath, join(stage, 'effect.tres'))
      if (oldShader !== null) copyFileSync(shaderPath, join(stage, 'effect.gdshader'))
    }
    protectRegisteredAssets(game, target.dir, folder)
    if (oldTres !== material) renameSync(join(stage, 'new-material'), tresPath)
    try {
      renameSync(join(stage, 'new-shader'), shaderPath)
    } catch (error) {
      try {
        if (oldTres === null) rmSync(tresPath)
        else if (oldTres !== material) renameSync(join(stage, 'effect.tres'), tresPath)
      } catch (restoreError) {
        keepBackup = true
        throw new Error(`셰이더 교체 실패 (${String(error)}). 머티리얼 복구 실패 (${String(restoreError)}). 백업 폴더: ${stage}`)
      }
      throw error
    }
  } finally {
    if (!keepBackup) rmSync(stage, { recursive: true, force: true })
  }
  return { state: 'same', folder, madeAt }
}
