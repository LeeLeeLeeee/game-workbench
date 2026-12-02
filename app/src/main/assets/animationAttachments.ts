import { readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { PNG } from 'pngjs'
import type { AnimationPathAttachment, AnimationPathEdit, AnimationSpec } from '../../shared/animation'
import type { AnimationPose, PoseEditorDraft, PosePoint, WeaponTips } from '../../shared/animationPose'
import { isSkillGuidePath, parsePlacement, pathPixelColumn, pathPointAt, pathValue, placePathPoint, PATH_VIEW_NOTICE } from '../../shared/paths'
import { sha256 } from '../infra/jsonStore'
import { isRecord } from '../workbench'
import { getPath, readPathGameView } from './pathStore'
import { registeredDirectory } from './registeredDirectory'
import { CHARACTER_RIG, registrationBytes, rigPartNames } from './registrationOutput'

export function readRegisteredPoseRig(game: string, asset: string) {
  const folder = relative(game, registeredDirectory(game, asset))
  const rigFile = registrationBytes(game, `${folder}/${CHARACTER_RIG}`)
  if (!rigFile) return null
  const rig: unknown = JSON.parse(rigFile.toString('utf8'))
  const parts = rigPartNames(rig).sort().map((name) => {
    const path = `${folder}/06-parts/parts/${name}.json`
    const bytes = registrationBytes(game, path)
    if (!bytes) throw new Error(`등록된 리그의 부위 파일이 없습니다. ${path}`)
    return { name, bytes }
  })
  const hash = poseRigHash(rigFile, parts)
  return { folder, hash, rig, parts: Object.fromEntries(parts.map(({ name, bytes }) => [name, JSON.parse(bytes.toString('utf8')) as unknown])) }
}

export function poseRigHash(rig: Buffer, parts: { name: string; bytes: Buffer }[]): string {
  return sha256(JSON.stringify([sha256(rig), parts.map(({ name, bytes }) => [name, sha256(bytes)])]))
}

type RigSnapshot = NonNullable<ReturnType<typeof readRegisteredPoseRig>>
const weaponPattern = /(^|[_.-])(weapon|sword|blade|dagger|axe|spear|staff|bow|club|hammer|mace|gun|rifle|shield)([_.-]|$)/i
const numberIn = (value: unknown, limit: number): value is number => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= limit
const pointIn = (value: unknown, limit: number): value is PosePoint => Array.isArray(value) &&
  value.length === 2 && value.every((n) => numberIn(n, limit))

export function registeredTips(game: string, snapshot: RigSnapshot): WeaponTips {
  const bytes = registrationBytes(game, snapshot.folder + '/weapon-tips.json')
  if (!bytes || !isRecord(snapshot.rig) || !Array.isArray(snapshot.rig.slots)) return {}
  const data: unknown = JSON.parse(bytes.toString('utf8'))
  if (!isRecord(data) || data.version !== 1 || data.rigSha256 !== snapshot.hash || !isRecord(data.tips)) return {}
  const tips = data.tips
  return Object.fromEntries(snapshot.rig.slots.flatMap((slot: unknown) => {
    if (!isRecord(slot) || typeof slot.name !== 'string' || typeof slot.part !== 'string' || slot.fx ||
        ![slot.name, slot.bone, slot.part].some((n) => typeof n === 'string' && weaponPattern.test(n))) return []
    const raw = snapshot.parts[slot.part]
    const at = tips[slot.name]
    if (!isRecord(raw) || !Array.isArray(raw.rows) || !pointIn(at, 4096)) return []
    const width = Math.max(0, ...raw.rows.map((row: unknown) => typeof row === 'string' ? row.length : 0))
    return at.every((n) => Number.isInteger(n) && n >= 0) && at[0] < width && at[1] < raw.rows.length ? [[slot.name, at]] : []
  }))
}

export const poseSource = (spec: AnimationSpec) => ({
  motion: spec.sourceMotion, frame: spec.sourceFrame, sha256: spec.source.sha256, ...(spec.sourceJob ? { job: spec.sourceJob } : {})
})

export interface SavedPoses {
  version: 1
  rigSha256: string
  source: ReturnType<typeof poseSource>
  canvas: PosePoint
  poses: (AnimationPose & { frame: number })[]
  weaponTips: WeaponTips
}

export function poseInput(raw: PoseEditorDraft, spec: AnimationSpec, snapshot: RigSnapshot, tips: WeaponTips): SavedPoses {
  if (!isRecord(raw) || raw.sha256 !== snapshot.hash || !pointIn(raw.canvas, 1024) ||
      raw.canvas[0] !== spec.frameWidth || raw.canvas[1] !== spec.frameHeight || !isRecord(raw.poses) ||
      !isRecord(snapshot.rig) || !Array.isArray(snapshot.rig.bones) || !Array.isArray(snapshot.rig.slots)) {
    throw new Error('등록 부위나 기준 그림이 바뀌었습니다. 자세 편집을 다시 열어 확인해 주세요.')
  }
  const bones = new Set(snapshot.rig.bones.filter(isRecord).map((bone) => bone.name))
  const slots = new Map(snapshot.rig.slots.filter(isRecord).map((slot) => [slot.name, slot.part]))
  const chains = isRecord(snapshot.rig.ik) ? Object.keys(snapshot.rig.ik) : []
  const poses = Object.entries(raw.poses).map(([key, pose]) => {
    const frame = Number(key)
    if (!Number.isInteger(frame) || frame < 1 || frame > spec.frameCount || String(frame) !== key)
      throw new Error('고정한 컷이 프레임 범위 밖에 있습니다. 컷 수나 고정을 확인해 주세요.')
    if (!isRecord(pose)) throw new Error(frame + '번 고정 자세를 확인해 주세요.')
    for (const [channel, value] of Object.entries(pose)) {
      let valid = false
      switch (channel) {
        case 'note': valid = typeof value === 'string' && value.length <= 300; break
        case 'air': case 'turn': valid = typeof value === 'boolean'; break
        case 'rot': case 'world': case 'order': case 'move': case 'ik': case 'attach':
          valid = isRecord(value) && Object.entries(value).every(([name, n]) => {
            if (channel === 'attach') return slots.has(name) && slots.get(name) === n
            if (channel === 'ik') return chains.includes(name) && pointIn(n, Math.max(...raw.canvas) * 4)
            if (channel === 'move') return bones.has(name) && pointIn(n, Math.max(...raw.canvas) * 4)
            return (channel === 'order' ? slots.has(name) : bones.has(name)) && numberIn(n, 3600)
          })
          break
      }
      if (!valid) throw new Error(frame + '번 고정 자세의 ' + channel + ' 항목을 확인해 주세요.')
    }
    return { ...pose, frame }
  })
  return { version: 1, rigSha256: snapshot.hash, source: poseSource(spec), canvas: raw.canvas, poses, weaponTips: tips }
}

export function savedAttachment<T>(dir: string, name: string, sha: string): T {
  const bytes = readFileSync(join(dir, name))
  if (sha256(bytes) !== sha) throw new Error(name + '이 요청에서 확정한 사본과 다릅니다.')
  const data: unknown = JSON.parse(bytes.toString('utf8'))
  if (!isRecord(data) || data.version !== 1) throw new Error(name + ' 형식이 올바르지 않습니다.')
  return data as T
}

function feet(png: PNG, width: number, frame: number) {
  for (let y = png.height - 1; y >= 0; y--) {
    let first = width
    let last = -1
    for (let x = 0; x < width; x++) {
      if (png.data[(y * png.width + (frame - 1) * width + x) * 4 + 3] === 0) continue
      first = Math.min(first, x)
      last = x
    }
    if (last >= 0) return { x: (first + last + 1) / 2, y: y + 1 }
  }
  throw new Error('경로를 붙일 기준 그림에서 발 아래를 찾을 수 없습니다.')
}

export function pathOnSheet(saved: AnimationPathAttachment, sheet: PNG, frameWidth: number): AnimationPathAttachment {
  const anchor = feet(sheet, frameWidth, saved.startFrame)
  const move = <T extends { x: number; y: number }>(point: T): T => ({
    ...point, x: point.x + anchor.x - saved.anchor.x, y: point.y + anchor.y - saved.anchor.y
  })
  return { ...saved, anchor, points: saved.points.map(move), samples: saved.samples.map(move) }
}

export function pathInput(game: string, spec: AnimationSpec, edit: AnimationPathEdit, durations: number[],
  reference: PNG, sheet: PNG | null, tips: WeaponTips, rigSha256: string | undefined, prior?: AnimationPathAttachment): AnimationPathAttachment {
  const { startFrame, endFrame } = edit
  if (!isRecord(edit.ref) || typeof edit.sha256 !== 'string' || !Number.isInteger(startFrame) || !Number.isInteger(endFrame) ||
      startFrame < 1 || endFrame > spec.frameCount || startFrame >= endFrame) throw new Error('경로와 시작·끝 컷을 확인해 주세요.')
  if (readPathGameView(game) !== 'side') throw new Error(PATH_VIEW_NOTICE)
  const { path, sha256 } = prior && prior.sha256 === edit.sha256 && prior.path.id === edit.ref.id && prior.path.revision === edit.ref.revision
    ? prior : pathValue(getPath(game, edit.ref))
  if (sha256 !== edit.sha256) throw new Error('경로 판이 바뀌었습니다. 다시 열어 확인해 주세요.')
  if (!isSkillGuidePath(path)) throw new Error('발을 기준으로 그린 옆모습의 시간 있는 경로를 골라 주세요.')
  const placement = pathValue(parsePlacement(edit.placement))
  if (edit.times !== undefined && !isRecord(edit.times)) throw new Error('경로를 붙일 컷의 시간을 확인해 주세요.')
  const times = [...durations]
  for (const [key, value] of Object.entries(edit.times ?? {})) {
    const frame = Number(key)
    if (!Number.isInteger(frame) || String(frame) !== key || frame < startFrame || frame >= endFrame ||
        (spec.targetFrames && !spec.targetFrames.includes(frame)) || !Number.isInteger(value) || value < 20 || value > 60000)
      throw new Error('경로를 붙일 수정 컷의 시간을 확인해 주세요.')
    times[frame - 1] = value
  }
  const intervals = times.slice(startFrame - 1, endFrame - 1)
  const durationMs = intervals.reduce((a, b) => a + b, 0)
  const originalMs = path.points.at(-1)!.tMs
  if (durationMs !== originalMs && edit.rescale !== true) {
    throw new Error('컷 사이 시간 ' + durationMs + 'ms · 원본 경로 ' + originalMs + 'ms. 컷 시간을 바꾸거나 경로 사본의 시간을 맞춰 주세요.')
  }
  const anchor = feet(sheet ?? reference, spec.frameWidth, sheet ? startFrame : 1)
  const left = /왼쪽|\bleft\b/i.test(spec.direction)
  const placed = (p: { x: number; y: number }) => {
    const at = placePathPoint(p, path, placement)
    return { x: anchor.x + pathPixelColumn(at.x, left) + 0.5, y: anchor.y + at.y }
  }
  const samples = []
  let tMs = 0
  for (let frame = startFrame; frame <= endFrame; frame++) {
    const original = tMs / durationMs * originalMs
    const point = placed(pathPointAt(path.points, original))
    const next = path.points.findIndex((p) => p.tMs > original)
    const i = next < 0 ? path.points.length - 1 : next
    const a = placePathPoint(path.points[i - 1], path, placement, left)
    const b = placePathPoint(path.points[i], path, placement, left)
    const length = Math.hypot(b.x - a.x, b.y - a.y)
    samples.push({ frame, tMs, ...point, dx: length ? (b.x - a.x) / length : 0, dy: length ? (b.y - a.y) / length : 0 })
    tMs += intervals[frame - startFrame] ?? 0
  }
  return { version: 1, path, sha256, startFrame, endFrame, placement, left, anchor, durationMs, intervals, points: path.points.map(placed), samples, weaponTips: tips, ...(rigSha256 ? { rigSha256 } : {}) }
}
