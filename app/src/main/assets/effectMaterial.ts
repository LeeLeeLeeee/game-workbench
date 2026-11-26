import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, sep } from 'node:path'
import { PNG } from 'pngjs'
import { effectTargetFile, hasEffectsTab, validTargetKey } from '../../shared/assetEffects'
import { godotEffectShader, selectShaderEffects } from '../../shared/effectShader'
import { within } from '../infra/pathGuard'
import { sha256 } from '../infra/jsonStore'
import { readAssetEffects } from './assetEffects'
import { readAssetLayout } from './layout'
import { registeredAsset } from './scan'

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

export function makeEffectMaterial(game: string, asset: string, key: string): EffectMaterialStatus {
  const target = materialTarget(game, asset, key)
  // Registered art shares the configured parent. Effects, skills and sounds use fixed roots.
  const roots = [dirname(target.dir), ...['effects', 'skills', 'sounds'].map(kind => join(game, 'assets', kind))]
  for (const root of roots) {
    if (!existsSync(root)) continue
    const registered = realpathSync.native(root)
    if (within(target.folder, registered) || within(registered, target.folder)) {
      throw new Error(`머티리얼 출력 위치가 등록 폴더와 겹칩니다: ${registered}`)
    }
  }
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
      renameSync(join(stage, 'new-material'), tresPath)
    }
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
