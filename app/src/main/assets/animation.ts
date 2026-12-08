import { HUMAN_CHECK_FILE, readHumanCheck, type HumanCheckView } from '../../shared/humanCheck'
import { createHash, randomUUID } from 'node:crypto'
import { constants, copyFileSync, cpSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { mkdtemp, open, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, extname, isAbsolute, join, relative, resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { PNG } from 'pngjs'
import { agentLiveness, runReason, startFailed, type AgentRunView } from '../../shared/agents'
import { AIXEL_MOTION_BLOCK, ANIMATION_PRESETS, DIRECTION_LABELS, fixedDirectionReference, isDirectionId, motionDurations } from '../../shared/animation'
import type { AnimationAttachmentFiles, AnimationAttachments, AnimationCreateRequest, AnimationLiveFrames, AnimationMarkupRef, AnimationPathAttachment,
  AnimationResult, AnimationRetryOptions, AnimationReviewFacts, AnimationReviewReference, AnimationSpec, AnimationView } from '../../shared/animation'
import { isMarkupHash, type DesignMarkupComparison, type DesignMarkupView, type MarkupBase, type MarkupSource } from '../../shared/markup'
import { latestMarkupRevision, markupDraftPath, markupPicture, outsideMarkupMask, readMarkup, saveMarkupDraft } from './markup'
import type { AnimationPose, PoseEditorDraft } from '../../shared/animationPose'
import { pathInput, pathOnSheet, poseInput, poseRigHash, poseSource, readRegisteredPoseRig, registeredTips, savedAttachment, type SavedPoses } from './animationAttachments'
import { isRecord, writeJsonAtomic } from '../workbench'
import { makeDir } from '../productionFiles'
import { ANIMATE_COMMANDS, type AgentLaunch, type McpLaunch } from '../agents/launch'
import { manualCommands } from '../agents/providers'
import { asepriteBinary, exportAnimationSheet } from '../maker/asepriteBridge'
import { readAssetLayout } from './layout'
import { readAixelManagement } from '../aixel/library'
import { migrationBusyText, migrationReservation } from '../aixel/migrationFiles'
import { getCharacter } from './scan'
import { assetFile, registeredDirectory } from './transfer'
import { resolveInside, within } from '../infra/pathGuard'
import { CHARACTER_RIG, registrationBytes, rigPartNames } from './registrationOutput'
import { pendingRegistration } from './registrationState'
import { registrationJsonBytes, withRegistrationLock } from './registrationTransaction'
import { commitAnimationPublication, hasAnimationPublication, recoverAnimationPublication } from './animationPublish'
import { equippedWeapon, weaponItems } from './equipment'
import { reviewedHand } from './hand'
import type { WeaponItem } from '../../shared/contracts/assets'
import type { MotionHand } from '../../shared/weapon'
import type { ActionResult } from '../../shared/types'

const hash = (bytes: Buffer | string): string => createHash('sha256').update(bytes).digest('hex')
const quote = (value: string): string => `'${value.replaceAll("'", "'\"'\"'")}'`
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const failure = (error: unknown): AnimationResult => ({ ok: false, message: error instanceof Error ? error.message : String(error) })
const attachmentJson = { userPoses: 'user-poses.json', path: 'path.json' } as const
const attachmentKinds = ['userPoses', 'path'] as const
const approvalPath = (dir: string): string => dir + '.attachments.json'
const digest = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v)

function safe(game: string, path: string): string {
  let parent = path
  while (!existsSync(parent)) {
    const next = resolve(parent, '..')
    if (next === parent) throw new Error('제작 폴더를 찾을 수 없습니다.')
    parent = next
  }
  const realGame = realpathSync(game)
  if (!within(realpathSync(parent), realGame)) throw new Error('게임 안의 일반 제작 폴더만 사용합니다.')
  return path
}

export function animationAssetHash(asset: string): string {
  return hash(asset).slice(0, 16)
}

function root(game: string, asset: string): string {
  registeredDirectory(game, asset)
  return safe(game, join(makeDir(game), '.animations', animationAssetHash(asset)))
}

function directory(game: string, asset: string, id: string): string {
  if (!uuid.test(id)) throw new Error('애니메이션 요청 ID가 올바르지 않습니다.')
  return safe(game, join(root(game, asset), id))
}

function json(file: string): unknown {
  return JSON.parse(readFileSync(file, 'utf8')) as unknown
}

function animationStatus(file: string): unknown {
  try { return json(file) } catch { return null }
}

function isToolFailure(status: unknown): boolean {
  return isRecord(status) && status.state === 'failed' && status.cause === 'tool'
}

function specAt(dir: string): AnimationSpec {
  const s = json(join(dir, 'request.json'))
  if (!isRecord(s) || s.version !== 1 || typeof s.id !== 'string' || !uuid.test(s.id) || typeof s.asset !== 'string' ||
      typeof s.motion !== 'string' || !/^[a-z][a-z0-9_-]{0,47}$/.test(s.motion) || typeof s.sourceMotion !== 'string' ||
      !Number.isSafeInteger(s.sourceFrame) || typeof s.sourceFrame !== 'number' || s.sourceFrame < 0 ||
      typeof s.direction !== 'string' || typeof s.brief !== 'string' || typeof s.createdAt !== 'string' ||
      (s.parent !== null && typeof s.parent !== 'string') || typeof s.loop !== 'boolean' || (s.route !== 'sheet' && s.route !== 'gif') ||
      (s.hand !== undefined && typeof s.hand !== 'boolean') ||
      (s.otherDirections !== undefined && typeof s.otherDirections !== 'boolean') ||
      !validNumber(s.frameWidth, 1, 1024) || !validNumber(s.frameHeight, 1, 1024) ||
      !validNumber(s.frameCount, 2, 16) || !validNumber(s.durationMs, 20, 60000) ||
      (s.of !== undefined && (typeof s.of !== 'string' || !isDirectionId(s.direction) || s.motion !== `${s.of}-${s.direction}` ||
        !Array.isArray(s.durations) || s.durations.length !== s.frameCount || !s.durations.every((ms: unknown) => validNumber(ms, 20, 60000)))) ||
      (s.of === undefined && s.durations !== undefined) ||
      (s.targetFrames !== undefined && !validTargetFrames(s.targetFrames, s.frameCount)) ||
      (s.attachmentsApproved !== undefined && s.attachmentsApproved !== true) ||
      (s.attachments !== undefined && !validAttachmentFiles(s.attachments, s.frameCount)) ||
      !isRecord(s.source) || typeof s.source.file !== 'string' || typeof s.source.sha256 !== 'string' ||
      typeof s.source.layout !== 'string' || typeof s.source.paletteSha256 !== 'string' ||
      !Array.isArray(s.source.palette) || !s.source.palette.every((c: unknown) => typeof c === 'string' && /^#[0-9a-f]{6}$/.test(c))) {
    throw new Error('애니메이션 request.json 형식이 올바르지 않습니다.')
  }
  return s as unknown as AnimationSpec
}

const validPurpose = (v: unknown): boolean => v === undefined || (typeof v === 'string' && v.length <= 300)
const validStyle = (v: unknown): boolean => v === undefined || v === null || (isRecord(v) && typeof v.title === 'string' && v.title.trim() !== '' &&
  v.title.length <= 60 && Array.isArray(v.flow) && v.flow.length >= 1 && v.flow.length <= 8 &&
  v.flow.every((step: unknown) => typeof step === 'string' && step.trim() !== '' && step.length <= 80))

function validNumber(n: unknown, min: number, max: number): n is number {
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= min && n <= max
}

function validTargetFrames(frames: unknown, count: number): frames is number[] {
  return Array.isArray(frames) && frames.length > 0 && frames.length <= count &&
    [...frames].every((frame) => validNumber(frame, 1, count)) && new Set(frames).size === frames.length
}

function validMarkup(refs: unknown, count: number): refs is AnimationMarkupRef[] {
  return Array.isArray(refs) && refs.length <= count &&
    [...refs].every((ref: unknown) => isRecord(ref) && validNumber(ref.frame, 1, count) &&
      typeof ref.id === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(ref.id) && validNumber(ref.revision, 1, Number.MAX_SAFE_INTEGER) &&
      (ref.sha256 === undefined || isMarkupHash(ref.sha256))) &&
    new Set(refs.map((ref) => ref.frame)).size === refs.length
}

function validAttachmentFiles(files: unknown, count: number): files is AnimationAttachmentFiles {
  return isRecord(files) && (files.markup === undefined || validMarkup(files.markup, count)) && attachmentKinds.every((kind) => {
    const file = files[kind]
    return file === undefined || (isRecord(file) && digest(file.sha256) && (kind !== 'userPoses' || digest(file.rigSha256)))
  })
}

function verifyAttachmentApproval(dir: string, spec: AnimationSpec): void {
  const file = approvalPath(dir)
  if (!existsSync(file)) {
    if (spec.attachmentsApproved) throw new Error('앱이 확정한 첨부 기록을 찾을 수 없습니다.')
    if (!spec.attachments?.userPoses && existsSync(join(dir, attachmentJson.userPoses))) {
      throw new Error('request.json에 user-poses.json 첨부 정보가 없습니다.')
    }
    return
  }
  if (!lstatSync(file).isFile()) throw new Error('앱이 확정한 첨부 기록 형식이 올바르지 않습니다.')
  const approved = json(file)
  if (!isRecord(approved) || approved.version !== 1 || approved.id !== spec.id ||
      !validAttachmentFiles(approved.attachments, spec.frameCount)) throw new Error('앱이 확정한 첨부 기록 형식이 올바르지 않습니다.')
  const names = { ...attachmentJson, markup: '표시' } as const
  for (const key of [...attachmentKinds, 'markup'] as const) {
    if (!isDeepStrictEqual(approved.attachments[key], spec.attachments?.[key])) {
      throw new Error(`request.json의 ${names[key]} 첨부 정보가 앱에서 확정한 기록과 다릅니다.`)
    }
  }
}

const markupPath = (ref: AnimationMarkupRef): string => join('.markup', ref.id, `rev-${ref.revision}`)
type SavedMarkup = ReturnType<typeof readMarkup>
const frameMarkupId = (id: string, frame: number): string => hash(`${id}/${frame}`)
const changedMarkup = '표시를 저장한 뒤 결과가 바뀌었습니다. 그림을 다시 열고 표시해 주세요.'

function readSentMarkup(dir: string, ref: AnimationMarkupRef): SavedMarkup {
  const saved = readMarkup(dir, markupPath(ref), ref.sha256 ? { ...ref, attempt: 1, sha256: ref.sha256 } : undefined)
  if (saved.kind !== 'animation' || saved.animation?.frame !== ref.frame ||
      saved.ref.id !== frameMarkupId(saved.animation.jobId, ref.frame)) throw new Error('보낸 표시의 프레임 정보가 다릅니다.')
  return saved
}

function copyAttachment(from: string, to: string, name: string): void {
  const source = resolveInside(from, name, { mustExist: true, label: '동작 요청 첨부' })
  const copy = join(to, name)
  if (!existsSync(copy)) cpSync(source, copy, { recursive: true, filter: (entry) => {
    const stat = lstatSync(entry)
    if (!stat.isFile() && !stat.isDirectory()) throw new Error('동작 요청 첨부에 일반 파일만 사용할 수 있습니다.')
    return true
  } })
}

function appliedPosePlan(dir: string, count: number): { sha256: string; poses: Record<number, AnimationPose>; durations: (number | undefined)[] } | undefined {
  const file = join(dir, 'rig-plan.json')
  const record = animationStatus(join(dir, 'import.json'))
  if (!isRecord(record) || !isRecord(record.rig) || !existsSync(file)) return
  const bytes = readFileSync(file)
  const sha256 = hash(bytes)
  if (record.rig.planSha256 !== sha256) return
  const plan: unknown = JSON.parse(bytes.toString('utf8'))
  if (!isRecord(plan) || !Array.isArray(plan.poses) || plan.poses.length !== count) return
  const poses: Record<number, AnimationPose> = {}
  const durations = Array<number | undefined>(count)
  for (const value of plan.poses as unknown[]) {
    if (!isRecord(value) || !validNumber(value.frame, 1, count) || poses[value.frame]) return
    const { frame, ms, ...pose } = value
    poses[frame] = pose
    durations[frame - 1] = validNumber(ms, 20, 60000) ? ms : undefined
  }
  return { sha256, poses, durations }
}

function poseMap(saved: SavedPoses): PoseEditorDraft {
  return { sha256: saved.rigSha256, canvas: saved.canvas, tips: saved.weaponTips,
    poses: Object.fromEntries(saved.poses.map(({ frame, ...pose }) => [frame, pose])) }
}

function verifyPoseContext(poses: SavedPoses, sha: string, spec: AnimationSpec): void {
  const source = poseSource(spec)
  if (poses.rigSha256 !== sha || poses.canvas[0] !== spec.frameWidth || poses.canvas[1] !== spec.frameHeight ||
      poses.source.motion !== source.motion || poses.source.frame !== source.frame || poses.source.sha256 !== source.sha256 ||
      poses.source.job !== source.job || poses.poses.some(({ frame }) => !validNumber(frame, 1, spec.frameCount))) {
    throw new Error('기준 프레임이나 등록 부위가 바뀌었습니다. 자세 편집에서 고정 컷을 다시 확인해 주세요.')
  }
}

function saveAttachments(game: string, dir: string, spec: AnimationSpec, source: string | undefined, parent: AnimationSpec | null,
  input: AnimationAttachments | undefined, reference: PNG, marked: ReadonlyMap<number, SavedMarkup>): AnimationAttachmentFiles | undefined {
  if (input !== undefined && !isRecord(input as unknown)) throw new Error('동작 요청 첨부를 확인해 주세요.')
  if (input?.userPoses === null || input?.path === null) throw new Error('동작 요청 첨부를 확인해 주세요.')
  const inherited = parent?.attachments
  if (input?.markup !== undefined && (!Array.isArray(input.markup) || input.markup.length !== marked.size)) {
    throw new Error('검토할 프레임에서 저장한 표시만 첨부할 수 있습니다.')
  }
  const files = { ...inherited }
  if (marked.size) {
    files.markup = [...(inherited?.markup ?? []).filter((ref) => !marked.has(ref.frame))]
    for (const [frame, { ref }] of marked) files.markup.push({ frame, id: ref.id, revision: ref.revision, sha256: ref.sha256 })
  }
  for (const ref of files.markup ?? []) {
    const saved = marked.get(ref.frame)
    if (saved) {
      const folder = join(dir, markupPath(ref))
      mkdirSync(folder, { recursive: true })
      for (const [file, bytes] of saved.files) writeFileSync(join(folder, file), bytes, { flag: 'wx' })
    } else {
      if (!source) throw new Error('표시를 가져올 동작 요청을 확인해 주세요.')
      if (ref.sha256) readSentMarkup(source, ref)
      copyAttachment(source, dir, markupPath(ref))
      if (ref.sha256) readSentMarkup(dir, ref)
    }
  }
  const rig = input?.userPoses || input?.path || inherited?.userPoses ? readRegisteredPoseRig(game, spec.asset) : null
  const tips = rig ? registeredTips(game, rig) : {}
  if (input?.userPoses !== undefined) {
    if (!rig) throw new Error('자세를 고정할 등록 부위가 없습니다.')
    const poses = poseInput(input.userPoses, spec, rig, tips)
    if (spec.targetFrames) {
      const priorPoses = source && inherited?.userPoses
        ? savedAttachment<SavedPoses>(source, attachmentJson.userPoses, inherited.userPoses.sha256) : undefined
      const before = priorPoses ? poseMap(priorPoses).poses : {}
      const after = poseMap(poses).poses
      for (let frame = 1; frame <= spec.frameCount; frame++) {
        if (!spec.targetFrames.includes(frame) && JSON.stringify(before[frame]) !== JSON.stringify(after[frame]))
          throw new Error(frame + '번 고정 자세는 수정 범위에 포함한 뒤 바꿔 주세요.')
      }
      if (priorPoses) verifyPoseContext(priorPoses, rig.hash, spec)
    }
    delete files.userPoses
    if (poses.poses.length) {
      const file = join(dir, attachmentJson.userPoses)
      writeJsonAtomic(file, poses)
      files.userPoses = { sha256: hash(readFileSync(file)), rigSha256: poses.rigSha256 }
    }
  } else if (parent && inherited?.userPoses && source) {
    if (inherited.userPoses.rigSha256 !== rig?.hash || JSON.stringify(poseSource(parent)) !== JSON.stringify(poseSource(spec)))
      throw new Error('기준 프레임이나 등록 부위가 바뀌었습니다. 자세 편집에서 고정 컷을 다시 확인해 주세요.')
    copyAttachment(source, dir, attachmentJson.userPoses)
  }
  if (input?.path !== undefined) {
    const priorPath = source && inherited?.path
      ? savedAttachment<AnimationPathAttachment>(source, attachmentJson.path, inherited.path.sha256) : undefined
    const approved = parent && source ? matchingOutput(source, parent) : null
    const plan = source && parent ? appliedPosePlan(source, spec.frameCount) : undefined
    const durations = approved?.durations ?? Array.from({ length: spec.frameCount }, (_, i) => plan?.durations[i] ?? spec.durations?.[i] ?? spec.durationMs)
    const path = pathInput(game, spec, input.path, durations, reference, approved?.png ?? null, tips, rig?.hash, priorPath)
    const file = join(dir, attachmentJson.path)
    writeJsonAtomic(file, path)
    files.path = { sha256: hash(readFileSync(file)) }
  } else if (inherited?.path && source) {
    copyAttachment(source, dir, attachmentJson.path)
  }
  return Object.keys(files).length > 0 ? files : undefined
}

function matchingOutput(dir: string, spec: AnimationSpec): { png: PNG; durations: number[] } | null {
  try {
    const result = json(join(dir, 'result.json'))
    const bytes = readFileSync(join(dir, 'sheet.png'))
    if (!isRecord(result) || result.requestSha256 !== hash(readFileSync(join(dir, 'request.json'))) ||
        result.pngSha256 !== hash(bytes) || result.asepriteSha256 !== hash(readFileSync(join(dir, 'draft.aseprite'))) ||
        !Array.isArray(result.durations) || result.durations.length !== spec.frameCount ||
        !result.durations.every((ms: unknown) => validNumber(ms, 20, 60000))) return null
    const png = PNG.sync.read(bytes)
    return png.width === spec.frameWidth * spec.frameCount && png.height === spec.frameHeight ? { png, durations: result.durations } : null
  } catch { return null }
}

function poseConflict(status: unknown, spec: AnimationSpec): AnimationView['poseConflict'] {
  if (!spec.attachments?.userPoses || !isRecord(status) || status.state !== 'failed' ||
      status.cause !== 'pose-conflict' || !isRecord(status.poseConflict)) return
  const { frames, reason } = status.poseConflict
  if (validTargetFrames(frames, spec.frameCount) && frames.length >= 2 && typeof reason === 'string' && reason.trim())
    return { frames, reason }
}

function scopeFailure(status: unknown, spec: AnimationSpec): AnimationView['scopeFailure'] {
  if (!spec.targetFrames || !isRecord(status)) return
  if (!(status.state === 'failed' && status.cause === 'scope') &&
      !(status.state === 'review' && status.cause === 'recheck-scope')) return
  const { affectedFrames, suggestedTargetFrames } = status
  if (!validTargetFrames(affectedFrames, spec.frameCount) || !validTargetFrames(suggestedTargetFrames, spec.frameCount)) return
  const target = new Set(spec.targetFrames)
  if (affectedFrames.some((n) => target.has(n))) return
  const union = new Set([...target, ...affectedFrames])
  if (suggestedTargetFrames.length !== union.size || !suggestedTargetFrames.every((n) => union.has(n))) return
  return { affectedFrames, suggestedTargetFrames }
}

/** Where a request's reference frame comes from: a registered motion, or another request's reviewed sheet. */
interface Source { motion: { file: string; sheet: { frameWidth: number; frameHeight: number; frameCount: number } }; bytes: Buffer; palette: string[]; layout: string }

/** A request still in review (sheet.png from clip.py review) as a reference: its frames and the palette it was made with. */
function jobSourceInfo(game: string, asset: string, id: string): Source {
  const dir = directory(game, asset, id)
  const s = ownedSpec(dir, asset, id)
  const file = join(dir, 'sheet.png')
  if (!existsSync(file) || !existsSync(join(dir, 'result.json'))) throw new Error('기준으로 고른 등록 전 동작에 검토한 그림이 없습니다.')
  return { motion: { file: relative(game, file), sheet: { frameWidth: s.frameWidth, frameHeight: s.frameHeight, frameCount: s.frameCount } },
    bytes: readFileSync(file), palette: s.source.palette, layout: JSON.stringify([s.frameWidth, s.frameHeight, s.frameCount]) }
}

function sourceInfo(game: string, asset: string, name: string): Source {
  const character = getCharacter(game, asset)
  const motion = character?.motions.find((m) => m.name === name)
  if (!character || !motion) throw new Error('기준 동작을 읽을 수 없습니다.')
  const file = assetFile(game, motion.file)
  if (!file) throw new Error('기준 PNG가 없습니다.')
  const bytes = readFileSync(file)
  // Game settings are a comparison palette, not permission to recolor an approved asset.
  const palette = motion.colors.map((c) => c.hex)
  if (palette.length === 0 || palette.length > 256) throw new Error('기준 그림의 색을 1~256색으로 정리해 주세요.')
  return { motion, bytes, palette, layout: JSON.stringify([motion.sheet.frameWidth, motion.sheet.frameHeight, motion.sheet.frameCount]) }
}

/** Whether the registered asset already has this motion: it holds each motion name once. Throws when the asset is gone. */
export function motionTaken(game: string, asset: string, motion: string): boolean {
  const dir = safe(game, registeredDirectory(game, asset))
  const names = readdirSync(dir).map((n) => n.toLowerCase())
  return ['.png', '.aseprite', '.ase'].some((ext) => names.includes(motion.toLowerCase() + ext)) ||
    Object.keys(readAssetLayout(dir).motions).some((n) => n.toLowerCase() === motion.toLowerCase())
}

function targetFree(game: string, asset: string, motion: string): void {
  if (['_n', '_albedo'].some((suffix) => motion.endsWith(suffix)) || motionTaken(game, asset, motion)) {
    throw new Error('이미 있는 동작 이름입니다. 새 이름을 사용해 주세요. 기존 동작은 보존합니다.')
  }
}

/**
 * request.md (2026-11-18): only this request; the procedure is the RUNBOOK's, which the agent reads once. Numbers and
 * colours are in request.json. Commands are written for the app's run (tools/agent/run checks the folder).
 */
function prompt(s: AnimationSpec, dir: string): string {
  const d = quote(dir)
  const style = s.style === undefined ? null : s.style
  const how = style
    ? `${style.title}: ${style.flow.join(' → ')}`
    : `정해 두지 않았습니다. ${s.styleHint?.trim() ? `사용자 설명: "${s.styleHint.trim()}". 이 설명을 먼저 따르고, ` : ''}reference.png와 에셋을 보고 이 캐릭터에 맞는 방식을 정하세요(예: 날개가 있으면 날아서 이동, 다리가 없으면 튀어서 이동). plan.md 첫 줄에 "동작 방식: <제목>: <흐름 → 흐름>"으로 적습니다.`
  const continuation = s.targetFrames
    ? `부분 수정 컷 ${s.targetFrames.join(', ')}번. draft.aseprite를 이어서 쓰고 .baseline/은 보존합니다.
픽셀·시간 손질은 선택한 컷에만 합니다. PNG의 후보는 import --only ${s.targetFrames.join(' ')} --out chosen으로 만들고 patch-frames로 적용합니다. 리그와 hold도 같은 방식으로 선택한 컷만 적용합니다. 공유 모양의 변경이 범위 밖에 닿으면 앱에서 범위 확인을 기다립니다. 적용한 뒤 전체 동작을 재생하고 look frames와 review를 실행하세요.`
    : `draft.aseprite가 이미 있으면 이전 손질을 이어받은 수정 요청입니다. 설명 끝의 "다시 요청:"이 자세·동작 흐름을 바꾸면(팔·다리 위치, 서 있는 자세) 그림을 새로 받고 import --restart로 새 작업본을 만드세요. 색·몇 칸 수준이면 작업본만 고칩니다. parts-rig/가 함께 왔으면 부위 리그로 만든 작업본입니다: 자세는 poses.json을, 모양은 parts-rig의 모양 파일을 고쳐 rigbuild를 다시 돌립니다.`
  const marked = s.attachments?.markup?.filter(ref => ref.sha256 && s.targetFrames?.includes(ref.frame)) ?? []
  const markupNotes = marked.length ? `
## 프레임에 그린 표시
표시를 보낸 프레임은 검토한 원본과 마스크를 함께 확인하세요. markup.json의 칸 범위는 프레임 왼쪽 위 (0, 0)부터 세며 양 끝을 포함합니다.
표시한 프레임은 draft.aseprite에서 마스크 안을 손질하고, 바깥은 그대로 두세요.

${marked.map(ref => {
    const folder = markupPath(ref)
    const { marks } = readSentMarkup(dir, ref)
    return `### ${ref.frame}번 프레임 · ${folder}/source.png
${marks.map((mark, i) =>
      `- ${folder}/mask-${i + 1}.png: ${mark.text}`).join('\n')}`
  }).join('\n\n')}
` : ''
  const sections: string[] = []
  if (s.attachments?.userPoses) {
    const { poses } = json(join(dir, attachmentJson.userPoses)) as SavedPoses
    sections.push(`고정 자세 ${poses.length}컷 (${poses.map((p) => p.frame).join(', ')}번). user-poses.json에서 고정 자세를 poses.json으로 복사하고 나머지 컷을 채웁니다. 고정 컷은 rigplan·rigbuild를 거쳐 만들고, 바뀌거나 충돌하면 앱에서 확인할 수 있게 멈춥니다.`)
    for (const { frame, note } of poses) if (note) sections.push(`${frame}번 사용자가 쓴 자세 설명:\n${note.split('\n').map((line) => '> ' + line).join('\n')}`)
  }
  if (s.attachments?.path) {
    sections.push('path.json에 붙인 경로의 판과 뜻, 시작·끝 컷이 있습니다. samples의 점을 참고하고 intervals에 적힌 컷 간격을 유지하세요.')
  }
  const attachmentGuide = sections.length ? '\n## 첨부\n' + sections.join('\n\n') + '\n' : ''
  return `# ${s.asset} · ${s.motion} 애니메이션

tools/animate/RUNBOOK.md를 읽고 그 순서대로 진행하세요. 다른 문서는 RUNBOOK이 가리킬 때만 봅니다.
작업 폴더: ${dir}
이 폴더에서만 작업합니다. 숫자·색은 request.json이 기준입니다. 명령은 앱 실행용으로 앞에 tools/agent/run을 붙였습니다(터미널에서는 뺍니다).

## 동작
- 이름 ${s.motion} · ${s.frameCount}프레임 · 기본 ${s.durationMs}ms · ${s.loop ? '반복' : '한 번 재생 후 마지막 자세 유지'} · 캔버스 ${s.frameWidth}×${s.frameHeight}
- 목적: ${s.purpose?.trim() || '아래 설명을 따릅니다.'}
- 방식: ${how}
- 방향: ${isDirectionId(s.direction) ? DIRECTION_LABELS[s.direction] : s.direction}
${s.of ? `- 기준 동작 ${s.of}의 컷별 시간: ${s.durations?.join(', ')}ms. 컷 수와 컷별 시간을 유지하세요.\n` : ''}- 설명: ${s.brief.trim() || '없음'}
- 기준 그림: reference.png (${s.sourceJob ? '등록 전 ' : ''}${s.sourceMotion} ${s.sourceFrame + 1}번 프레임${s.sourceJob ? ', 아직 등록하지 않은 동작에서 고름' : ''})${s.rig ? ' · 부위: rig/ (자세가 바뀌는 동작은 RUNBOOK의 rig 갈래로 부위를 움직여 만듭니다)' : ''}
${s.hand ? '- 손 정보: RUNBOOK의 손 정보 절을 따라 hand.json을 채우고 hand-check.png에서 무기 자세를 확인하세요.\n' : ''}

## 시작
tools/agent/run python3 tools/animate/clip.py start ${d}
${continuation}
${attachmentGuide}${markupNotes}`
}

export function createAnimation(game: string, asset: string, input: AnimationCreateRequest,
  { parent = null, targetFrames, marked = new Map() }: { parent?: AnimationSpec | null; targetFrames?: number[]; marked?: ReadonlyMap<number, SavedMarkup> } = {}): AnimationResult {
  let dir: string | null = null
  try {
    const { attachments, ...request } = input
    if (!/^[a-z][a-z0-9_-]{0,47}$/.test(request.motion) || !validNumber(request.frameCount, 2, 16) ||
        !validNumber(request.durationMs, 20, 60000) || !validNumber(request.sourceFrame, 0, 100000) ||
        typeof request.loop !== 'boolean' || !['sheet', 'gif'].includes(request.route) ||
        (request.hand !== undefined && typeof request.hand !== 'boolean') ||
        (request.otherDirections !== undefined && typeof request.otherDirections !== 'boolean') ||
        typeof request.direction !== 'string' || !request.direction.trim() || request.direction.length > 120 ||
        typeof request.brief !== 'string' || request.brief.length > 6000 || !validPurpose(request.purpose) || !validStyle(request.style) || !validPurpose(request.styleHint) ||
        !(request.brief.trim() || request.purpose?.trim())) throw new Error('동작 이름·설명·프레임 수·시간을 확인해 주세요.')
    const destination = safe(game, registeredDirectory(game, asset))
    const registered = relative(game, destination)
    const maker = relative(game, join(makeDir(game), asset))
    return withRegistrationLock(game, maker, registered, () => {
      if (safe(game, registeredDirectory(game, asset)) !== destination) throw new Error('등록 폴더 설정이 바뀌었습니다.')
      if (pendingRegistration(game, maker, registered)) throw new Error('중단된 에셋 등록을 먼저 복구하세요.')
      if (migrationReservation(game, { dir: registered, maker })) throw new Error(migrationBusyText)
      if (readAixelManagement(game, destination)) throw new Error(AIXEL_MOTION_BLOCK)
      recoverAnimationPublication(destination, id => directory(game, asset, id))
      const layout = readAssetLayout(destination)
      if (layout.issue) throw new Error(layout.issue)
      let of: string | undefined
      let durations: number[] | undefined
      let fixedReference: ReturnType<typeof fixedDirectionReference>
      const directions = layout.directions
      if (directions && !parent && !isDirectionId(request.direction)) throw new Error('그림을 등록한 방향을 골라 주세요.')
      if (directions && isDirectionId(request.direction)) {
        const { direction } = request
        if (!directions.drawn.includes(direction)) throw new Error('그림을 등록한 방향을 골라 주세요.')
        const motions = getCharacter(game, asset)?.motions ?? []
        fixedReference = fixedDirectionReference(motions, directions, direction)
        if (direction !== directions.base && !fixedReference) throw new Error('이 방향의 기준 그림을 먼저 등록해 주세요.')
        if (direction !== directions.base) {
          of = parent?.of ?? request.motion
          const base = motions.find(m => m.name === of && !m.of)
          if (!base || !validNumber(base.sheet.frameCount, 2, 16)) throw new Error('기준 방향의 동작(2~16프레임)을 먼저 등록해 주세요.')
          if (motions.some(m => m.of === of && m.dir === direction)) throw new Error('이 방향 동작이 이미 등록되어 있습니다.')
          const name = `${of}-${direction}`
          if (name.length > 48) throw new Error('방향을 붙인 동작 이름은 48자 이하여야 합니다.')
          const duplicate = !parent && requestIds(root(game, asset)).some((id) => {
            try {
              const other = directory(game, asset, id)
              if (existsSync(join(other, 'published.json')) || existsSync(join(other, 'superseded.json'))) return false
              const spec = ownedSpec(other, asset, id)
              return spec.of === of && spec.direction === direction
            } catch { return false }
          })
          if (duplicate) {
            const label = ANIMATION_PRESETS.find(preset => preset.id === of)?.label ?? of
            throw new Error(`${DIRECTION_LABELS[direction]} ${label} 요청이 이미 있습니다.`)
          }
          durations = parent?.durations ?? motionDurations(base)
          request.motion = name
          request.frameCount = durations.length
          request.durationMs = durations[0]
          request.loop = parent?.loop ?? base.loop ?? request.loop
        }
      } else if (parent?.of) {
        throw new Error('기준 동작의 방향 정보를 읽을 수 없습니다.')
      }
      if (fixedReference) {
        request.sourceMotion = fixedReference.name
        request.sourceFrame = 0
        delete request.sourceJob
      }
      targetFree(game, asset, request.motion)
      if (request.sourceJob !== undefined && !uuid.test(request.sourceJob)) throw new Error('기준으로 고른 요청을 찾을 수 없습니다.')
      const info = request.sourceJob ? jobSourceInfo(game, asset, request.sourceJob) : sourceInfo(game, asset, request.sourceMotion)
      const sheet = info.motion.sheet
      if (request.sourceFrame >= sheet.frameCount || sheet.frameWidth > 1024 || sheet.frameHeight > 1024) throw new Error('기준 프레임 범위 또는 크기를 확인해 주세요. 최대 1024×1024입니다.')
      const id = randomUUID()
      dir = directory(game, asset, id)
      const spec: AnimationSpec = { ...request, route: 'sheet', version: 1, id, asset, parent: parent?.id ?? null, createdAt: new Date().toISOString(),
        frameWidth: sheet.frameWidth, frameHeight: sheet.frameHeight,
        source: { file: info.motion.file, sha256: hash(info.bytes), layout: info.layout, palette: info.palette, paletteSha256: hash(JSON.stringify(info.palette)) } }
      // Only a validated retry scope may enter the spec, even if an IPC caller sends extra fields.
      delete spec.of
      delete spec.durations
      if (of && durations) {
        spec.of = of
        spec.durations = durations
      }
      delete spec.targetFrames
      if (targetFrames !== undefined) spec.targetFrames = targetFrames
      delete spec.hand
      const hand = parent ? parent.hand : layout.swapWeapon ? request.hand !== false : undefined
      if (hand !== undefined) spec.hand = hand
      mkdirSync(dir, { recursive: true })
      if (spec.hand) {
        const basis = fixedReference?.name ?? '기준그림'
        const base = layout.motions[basis]
        if (base?.hand && base.frameCount === 1 && base.frameWidth === spec.frameWidth && base.frameHeight === spec.frameHeight) {
          const image = registrationBytes(game, `${registered}/${basis}.png`)
          if (image) {
            writeJsonAtomic(join(dir, 'hand-reference.json'), base.hand)
            writeFileSync(join(dir, 'hand-reference.png'), image)
          }
        }
        const item = equippedWeapon(game, asset)
        if (item) {
          const bytes = registrationBytes(game, `${item.dir}/${item.poseSet.sheet}`)
          if (bytes) {
            writeJsonAtomic(join(dir, 'hand-weapon.json'), item)
            writeFileSync(join(dir, 'hand-weapon.png'), bytes)
          }
        }
      }
      const sourceId = parent?.id ?? request.sourceJob
      const sourceDir = sourceId && directory(game, asset, sourceId)
      const rigBytes = registrationBytes(game, `${registered}/${CHARACTER_RIG}`)
      spec.rig = !fixedReference && rigBytes !== null
      const rig: unknown = rigBytes && JSON.parse(rigBytes.toString('utf8'))
      spec.body = isRecord(rig) && (rig.body === 'biped' || rig.body === 'quadruped' || rig.body === 'custom') ? rig.body : null
      if (spec.rig && rigBytes) {
        const parts = rigPartNames(rig)
        mkdirSync(join(dir, 'rig', 'parts'), { recursive: true })
        for (const part of parts) {
          const path = `${registered}/06-parts/parts/${part}.json`
          const bytes = registrationBytes(game, path)
          if (!bytes) throw new Error(`등록된 리그의 부위 파일이 없습니다: ${path}`)
          writeFileSync(join(dir, 'rig', 'parts', part + '.json'), bytes)
        }
        writeFileSync(join(dir, 'rig', 'rig.json'), rigBytes)
      }
      const reference = new PNG({ width: sheet.frameWidth, height: sheet.frameHeight })
      PNG.bitblt(PNG.sync.read(info.bytes), reference, request.sourceFrame * sheet.frameWidth, 0, sheet.frameWidth, sheet.frameHeight, 0, 0)
      writeFileSync(join(dir, 'reference.png'), PNG.sync.write(reference))
      const files = saveAttachments(game, dir, spec, sourceDir, parent, attachments, reference, marked)
      if (files) spec.attachments = files
      spec.attachmentsApproved = true
      writeJsonAtomic(approvalPath(dir), { version: 1, id, attachments: files ?? {} })
      writeJsonAtomic(join(dir, 'request.json'), spec)
      writeFileSync(join(dir, 'request.md'), prompt(spec, dir))
      return { ok: true, id }
    })
  } catch (error) {
    if (dir) {
      rmSync(approvalPath(dir), { force: true })
      rmSync(dir, { recursive: true, force: true })
    }
    return failure(error)
  }
}

type Facts = Omit<AnimationReviewFacts, 'styleLine'>
const NO_FACTS: Facts = { verdict: null, open: [], warnings: [], metrics: null }

/** result.json's frameQuality notes, for results written before clip.py wrote `warnings`. */
function qualityWarnings(fq: unknown): Facts['warnings'] {
  if (!isRecord(fq) || !Array.isArray(fq.frames)) return []
  return fq.frames.flatMap((f: unknown) => isRecord(f) && typeof f.frame === 'number' && Array.isArray(f.warnings)
    ? f.warnings.filter((t: unknown): t is string => typeof t === 'string').map((text) => ({ frame: f.frame as number, text })) : [])
}

/** One line from clip.py's metrics: minutes, image generations, cells touched up. */
function metricsLine(m: Record<string, unknown>): string | null {
  const parts = [
    typeof m.minutes === 'number' ? `${m.minutes}분` : null,
    typeof m.generations === 'number' ? `그림 생성 ${m.generations}번` : null,
    typeof m.touchedPx === 'number' ? `손질 ${m.touchedPx}칸${typeof m.edits === 'number' ? `(${m.edits}번)` : ''}` : null
  ].filter((p): p is string => p !== null)
  return parts.length ? parts.join(' · ') : null
}

/** clip.py review's verdict, open problems, warnings and metrics (2026-11-18); older results have only frameQuality. */
function reviewFacts(result: Record<string, unknown>, selected?: number[]): Facts {
  const changed = (frames: unknown): frames is number[] => Array.isArray(frames) &&
    frames.every((frame: unknown) => typeof frame === 'number' && selected?.includes(frame)) &&
    new Set(frames).size === frames.length
  const revision = result.revision
  return {
    ...(selected && isRecord(revision) && changed(revision.redrawn) && changed(revision.retimed)
      ? { revision: { redrawn: revision.redrawn, retimed: revision.retimed } } : {}),
    verdict: result.verdict === 'ready' || result.verdict === 'draft' ? result.verdict : null,
    open: Array.isArray(result.open) ? result.open.filter((t: unknown): t is string => typeof t === 'string' && t.trim() !== '') : [],
    warnings: Array.isArray(result.warnings)
      ? result.warnings.flatMap((w: unknown) => isRecord(w) && typeof w.frame === 'number' && typeof w.text === 'string' ? [{ frame: w.frame, text: w.text }] : [])
      : qualityWarnings(result.frameQuality),
    metrics: isRecord(result.metrics) ? metricsLine(result.metrics) : null
  }
}

/** plan.md's "동작 방식:" line: the style the agent chose when the request left it open. */
function planStyle(dir: string): string | null {
  try {
    return /^동작 방식\s*[:：]\s*(.+)$/m.exec(readFileSync(join(dir, 'plan.md'), 'utf8'))?.[1]?.trim() ?? null
  } catch {
    return null
  }
}

function hasUnreviewedSave(game: string, dir: string): boolean {
  const result = animationStatus(join(dir, 'result.json'))
  const draft = assetFile(game, join(dir, 'draft.aseprite'))
  return !!draft && isRecord(result) && digest(result.asepriteSha256) && hash(readFileSync(draft)) !== result.asepriteSha256
}

function reviewedSource(game: string, dir: string, s: AnimationSpec, allowEdited = false) {
  verifyAttachmentApproval(dir, s)
  const result = json(join(dir, 'result.json'))
  const pngFile = assetFile(game, join(dir, 'sheet.png'))
  const aseFile = assetFile(game, join(dir, 'draft.aseprite'))
  const bytes = pngFile && readFileSync(pngFile)
  const sha256 = bytes && hash(bytes)
  const draftSha256 = aseFile && hash(readFileSync(aseFile))
  if (!bytes || !sha256 || !draftSha256 || !isRecord(result) || result.version !== 1 || result.requestSha256 !== hash(readFileSync(join(dir, 'request.json'))) ||
      result.pngSha256 !== sha256 || !digest(result.asepriteSha256) || (!allowEdited && result.asepriteSha256 !== draftSha256) ||
      typeof result.review !== 'string' || !result.review.trim() || !Array.isArray(result.durations) ||
      result.durations.length !== s.frameCount || !result.durations.every((ms: unknown) => validNumber(ms, 20, 60000))) throw new Error('결과가 바뀌었거나 검토 기록이 없습니다. review 명령으로 다시 내보내고 검사해 주세요.')
  const png = PNG.sync.read(bytes)
  if (png.width !== s.frameWidth * s.frameCount || png.height !== s.frameHeight) throw new Error('결과 캔버스·프레임 수가 요청과 다릅니다.')
  return { bytes, png, sha256, draftSha256, asepriteSha256: result.asepriteSha256, edited: result.asepriteSha256 !== draftSha256,
    result, durations: result.durations as number[], review: result.review }
}

function sealedDraft(dir: string, sha256: string): string | null {
  try {
    const sealed = resolveInside(dir, '.sealed', { mustExist: true })
    return resolveInside(sealed, sha256 + '.aseprite', { mustBeFile: true, label: '검사한 그림의 사본' })
  } catch { return null }
}

/** The cut 「되돌리기 취소」 puts back: the last check restored it (clip.py restore-cut), whose files from before are kept. */
function undoableRestore(dir: string, result: Record<string, unknown>, s: AnimationSpec): number | undefined {
  const restored = result.restoredCut
  if (!isRecord(restored) || typeof restored.frame !== 'number' || !s.targetFrames?.includes(restored.frame) ||
      !digest(restored.fromAsepriteSha256)) return undefined
  try {
    resolveInside(dir, '.restore-cut', { mustExist: true })
    return restored.frame
  } catch { return undefined }
}

/** Restores the reviewed draft while retaining the user's current edit. The sealed sheet and result already match. */
export function revertAnimation(game: string, asset: string, id: string): ActionResult {
  try {
    const dir = directory(game, asset, id)
    const spec = ownedSpec(dir, asset, id)
    const job = jobState(game, dir, spec, null, sources(game, asset))
    if (job.state !== 'edited' || job.stale) throw new Error('확인 중에 손으로 고친 그림만 되돌릴 수 있습니다.')
    const checked = reviewedSource(game, dir, spec, true)
    const snapshot = sealedDraft(dir, checked.asepriteSha256)
    if (!snapshot) throw new Error('검사한 그림의 사본이 없습니다.')
    const restored = readFileSync(snapshot)
    if (hash(restored) !== checked.asepriteSha256) throw new Error('검사한 그림의 사본이 바뀌어 되돌릴 수 없습니다.')
    const draft = resolveInside(dir, 'draft.aseprite', { mustBeFile: true })
    const statusFile = resolveInside(dir, 'status.json', { mustBeFile: true })
    const status = json(statusFile)
    if (!isRecord(status) || status.state !== 'review') throw new Error('확인 중인 동작만 되돌릴 수 있습니다.')

    const temp = mkdtempSync(join(dir, '.revert-'))
    try {
      const replacement = join(temp, 'draft.aseprite')
      const edited = join(temp, 'undone.aseprite')
      const archive = join(dirname(snapshot), `undone-${Date.now()}-${randomUUID()}.aseprite`)
      writeFileSync(replacement, restored)
      const edit = readFileSync(draft)
      const changedMessage = '되돌리는 동안 그림이 바뀌었습니다. 저장을 마치고 다시 시도하세요.'
      if (!checked.edited || hash(edit) !== checked.draftSha256) throw new Error(changedMessage)
      writeFileSync(edited, edit)
      linkSync(edited, archive)
      if (hash(readFileSync(draft)) !== checked.draftSha256) throw new Error(changedMessage)
      renameSync(replacement, draft)
      if (status.cause !== 'recheck-scope') return { ok: true }
      const { cause, affectedFrames, suggestedTargetFrames, ...previous } = status
      try {
        writeJsonAtomic(statusFile, { ...previous, message: '앱에서 재생 검토 후 등록하세요.', updatedAt: new Date().toISOString() })
      } catch (error) {
        // Restore the edit if the status update fails, unless Aseprite has already saved again.
        if (hash(readFileSync(draft)) === checked.asepriteSha256) renameSync(edited, draft)
        throw error
      }
    } finally {
      rmSync(temp, { recursive: true, force: true })
    }
    return { ok: true }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
}

/** The time a valid review result was sealed. Status updates and heartbeats are not seals. */
export function animationSealedAt(game: string, asset: string, id: string): string | null {
  try {
    const dir = directory(game, asset, id)
    const file = assetFile(game, join(dir, 'result.json'))
    if (!file) return null
    reviewedSource(game, dir, ownedSpec(dir, asset, id))
    return statSync(file).mtime.toISOString()
  } catch {
    return null
  }
}

function output(game: string, dir: string, s: AnimationSpec) {
  const { bytes, png, sha256, asepriteSha256, result, durations, review, edited } = reviewedSource(game, dir, s, true)
  const extraChecks: string[] = []
  if (s.attachments?.userPoses) {
    const entry = s.attachments.userPoses
    const poses = savedAttachment<SavedPoses>(dir, attachmentJson.userPoses, entry.sha256)
    const root = join(dir, 'rig')
    const rig = readFileSync(join(root, 'rig.json'))
    const parts = rigPartNames(JSON.parse(rig.toString('utf8'))).sort()
      .map((name) => ({ name, bytes: readFileSync(join(root, 'parts', name + '.json')) }))
    if (poseRigHash(rig, parts) !== entry.rigSha256) throw new Error('고정 자세를 검사한 등록 부위 사본이 바뀌었습니다.')
    verifyPoseContext(poses, entry.rigSha256, s)
    const plan = appliedPosePlan(dir, s.frameCount)
    if (!plan || !isRecord(result.fixedPoses) || result.fixedPoses.sha256 !== entry.sha256 || result.fixedPoses.planSha256 !== plan.sha256)
      throw new Error('고정 자세와 적용한 제작 계획을 review 명령으로 다시 검사해 주세요.')
    extraChecks.push('고정 컷 부위 재조립')
  }
  let savedPath: AnimationPathAttachment | undefined
  if (s.attachments?.path) {
    savedPath = savedAttachment<AnimationPathAttachment>(dir, attachmentJson.path, s.attachments.path.sha256)
    const start = savedPath.startFrame - 1
    if (savedPath.intervals.some((ms, i) => ms !== durations[start + i]))
      throw new Error('경로를 붙인 컷의 간격이 바뀌었습니다. 앱에서 경로를 다시 맞춰 주세요.')
    extraChecks.push('경로를 붙인 컷 간격')
  }
  const palette = new Set(s.source.palette)
  const counts = Array.from({ length: s.frameCount }, () => 0)
  for (let y = 0; y < png.height; y++) for (let x = 0; x < png.width; x++) {
    const at = (y * png.width + x) * 4
    const a = png.data[at + 3]
    if (a === 0) continue
    if (a !== 255) throw new Error('반투명 픽셀이 있습니다. Aseprite에서 이진 투명도로 손질해 주세요.')
    const color = '#' + png.data.subarray(at, at + 3).toString('hex')
    if (!palette.has(color)) throw new Error('게임 팔레트 밖의 색이 있습니다. Aseprite에서 손질해 주세요.')
    counts[Math.floor(x / s.frameWidth)]++
  }
  if (counts.some((n) => n === 0 || n === s.frameWidth * s.frameHeight)) throw new Error('빈 프레임 또는 불투명 배경이 있습니다.')
  const unique = new Set<string>()
  for (let i = 0; i < s.frameCount; i++) {
    const frame = new PNG({ width: s.frameWidth, height: s.frameHeight })
    PNG.bitblt(png, frame, i * s.frameWidth, 0, s.frameWidth, s.frameHeight, 0, 0)
    unique.add(hash(frame.data))
  }
  if (unique.size < 2) throw new Error('모든 프레임이 같습니다. 실제 동작을 만들어 주세요.')
  return { edited, revertable: edited && sealedDraft(dir, asepriteSha256) !== null,
    restoredCut: edited ? undefined : undoableRestore(dir, result, s),
    sheet: { image: `data:image/png;base64,${bytes.toString('base64')}`, sheetWidth: png.width, sheetHeight: png.height,
    frameWidth: s.frameWidth, frameHeight: s.frameHeight, frameCount: s.frameCount },
  hand: s.hand ? reviewedHand(dir, result.handSha256, s.frameCount, s.frameWidth, s.frameHeight) : undefined,
  path: savedPath && pathOnSheet(savedPath, png, s.frameWidth),
  reviewedSheetSha256: sha256, durations, checks: ['캔버스·프레임 수', '팔레트·투명도', '빈 그림·동일 프레임', 'Aseprite 내보내기 기록', ...extraChecks], review,
  facts: { ...reviewFacts(result, s.targetFrames), humanCheck: animationHumanCheck(dir, s.frameCount) } }
}

function animationHumanCheck(dir: string, frameCount: number): HumanCheckView | undefined {
  try {
    const file = resolveInside(dir, HUMAN_CHECK_FILE)
    if (!existsSync(file)) return undefined
    const raw: unknown = json(file)
    return readHumanCheck(raw, 'animation', path => {
      try {
        const bytes = readFileSync(resolveInside(dir, path, { mustBeFile: true, allowSymlink: true }))
        const { width, height } = PNG.sync.read(bytes)
        return { sha256: hash(bytes), width, height }
      } catch { return undefined }
    }, { frameCount })
  } catch {
    return { items: [], stale: false, problem: 'JSON으로 읽을 수 없습니다.' }
  }
}

/** partrig's anim_* tools: the agent looks at and fixes draft.aseprite through them (2026-11-18). */
export const ANIM_MCP_TOOLS = ['anim_read', 'anim_render', 'anim_pixels', 'anim_patch', 'anim_copy', 'anim_shift', 'anim_timing', 'anim_undo']

/** partrig (tools/partrig, the repository's Aseprite MCP) rooted at one request folder, so its files are the request's. */
function animationMcp(repo: string, dir: string): McpLaunch {
  let aseprite: string | null = null
  try { aseprite = asepriteBinary() } catch { /* partrig then looks on PATH and reports a missing Aseprite itself */ }
  return { name: 'partrig', command: 'python3', args: ['-m', 'partrig.mcp'], tools: ANIM_MCP_TOOLS,
    env: { PYTHONPATH: join(repo, 'tools/partrig'), PARTRIG_ROOT: dir, PYTHONDONTWRITEBYTECODE: '1', ...(aseprite ? { ASEPRITE: aseprite } : {}) } }
}

/** The agent works in the workbench and writes the request folder and the game's Aseprite bridge. */
function animationLaunch(game: string, repo: string, dir: string): AgentLaunch {
  const prompt = `tools/animate/RUNBOOK.md를 읽고 ${JSON.stringify(join(dir, 'request.md'))}의 애니메이션 제작을 진행하세요. 사용자 승인·등록은 앱에 맡기고 재생 검토에서 멈추세요.`
  return { cwd: repo, gameDir: game, prompt, dirs: [dir, join(makeDir(game), '.aseprite-bridge')], edit: [dir], bash: ANIMATE_COMMANDS, mcp: animationMcp(repo, dir) }
}

/** 실행 for one animation request; throws a Korean sentence for a missing, published or replaced request. */
export function animationRunLaunch(game: string, asset: string, id: string, repo: string): AgentLaunch {
  const destination = registeredDirectory(game, asset)
  if (migrationReservation(game, { dir: relative(game, destination) })) throw new Error(migrationBusyText)
  if (readAixelManagement(game, destination)) throw new Error(AIXEL_MOTION_BLOCK)
  const dir = directory(game, asset, id)
  const spec = specAt(dir)
  if (spec.asset !== asset || spec.id !== id) throw new Error('요청 소유자가 다릅니다.')
  verifyAttachmentApproval(dir, spec)
  if (existsSync(join(dir, 'published.json'))) throw new Error('이미 등록한 동작입니다.')
  if (existsSync(join(dir, 'superseded.json'))) throw new Error('새 수정 요청으로 대체했습니다. 최신 요청을 실행하세요.')
  const status = animationStatus(join(dir, 'status.json'))
  if (hasUnreviewedSave(game, dir)) throw new Error('앱에서 손으로 고친 그림을 다시 검사하세요.')
  if (poseConflict(status, spec)) throw new Error('앱에서 충돌한 고정 컷의 자세를 다시 확인해 주세요.')
  if (scopeFailure(status, spec)) throw new Error('앱에서 수정 범위를 확인해 다시 요청하세요.')
  return animationLaunch(game, repo, dir)
}

function interruptedRunMessage(run: AgentRunView | null): string | null {
  if (run?.state === 'stopped') return '멈췄습니다. 「실행」을 누르면 이어서 만듭니다.'
  if (run?.state !== 'failed') return null
  if (startFailed(run)) return `${run.reason ?? '에이전트를 시작하지 못했습니다'} · 이유를 확인한 뒤 「실행」을 눌러 다시 시도하세요.`
  return `${runReason(run)} · 작업 기록을 확인하고 「실행」을 눌러 다시 시도하세요.`
}

type JobState = Pick<AnimationView, 'state' | 'toolFailure' | 'scopeFailure' | 'message' | 'stale' | 'superseded' | 'sheet' | 'path' | 'reviewedSheetSha256' | 'durations' | 'checks' | 'review' | 'revertable' | 'restoredCut'> & { facts: Facts; hand?: MotionHand; messageHasNextAction?: true }

/** One request's state from its own files; `source` reads the asset's current motion once per listing. */
function jobState(game: string, dir: string, s: AnimationSpec, run: AgentRunView | null, source: (motion: string) => Source | null): JobState {
  const job: JobState = { state: 'requested', message: run?.state === 'running' ? '요청을 저장했습니다.'
    : interruptedRunMessage(run) ?? '요청을 저장했습니다. 실행을 누르면 에이전트가 시작합니다.', stale: false, sheet: null, durations: [], checks: [], review: '', facts: NO_FACTS }
  // A frame of another request is stale once that request's reviewed sheet changes.
  const current = source(s.sourceJob ? `job:${s.sourceJob}` : s.sourceMotion)
  job.stale = current === null || hash(current.bytes) !== s.source.sha256 || current.layout !== s.source.layout || hash(JSON.stringify(current.palette)) !== s.source.paletteSha256
  const statusFile = join(dir, 'status.json')
  if (existsSync(statusFile)) {
    const status = animationStatus(statusFile)
    if (!isRecord(status) || !['working', 'failed', 'review'].includes(String(status.state))) {
      // One unreadable request stays visible as stopped; it never hides the others or allows approval.
      job.state = 'failed'
      job.message = '제작 상태(status.json)를 읽을 수 없습니다. 작업 기록을 확인하고 다시 요청하세요.'
    } else {
      job.state = status.state as 'working' | 'failed' | 'review'
      job.message = typeof status.message === 'string' ? status.message : ''
      if (job.state === 'failed' && !job.message.trim()) job.message = interruptedRunMessage(run) ?? '제작이 멈췄습니다. 작업 기록을 확인하세요.'
      job.scopeFailure = scopeFailure(status, s)
      if (isToolFailure(status)) {
        job.toolFailure = true
        job.message = 'Aseprite 저장 또는 내보내기에 실패했습니다'
      }
      const agent = job.state === 'working' ? agentLiveness(run, typeof status.updatedAt === 'string' ? status.updatedAt : null) : null
      if (!job.toolFailure && !job.scopeFailure) {
        if (agent === 'gone') {
          job.message = interruptedRunMessage(run)
            ?? '앱에서 실행한 에이전트가 끝났지만 제작 상태가 작업 중으로 남았습니다. 작업 기록을 확인하고 다시 실행하세요.'
          job.messageHasNextAction = true
        } else if (agent === null && job.state === 'working' && (typeof status.updatedAt !== 'string' || Date.now() - Date.parse(status.updatedAt) > 20 * 60_000)) job.message = '20분 동안 갱신이 없습니다. 기존 에이전트가 실행 중인지 확인하세요.'
      }
    }
  }
  if (job.state === 'review') {
    try {
      const { edited, ...checked } = output(game, dir, s)
      Object.assign(job, checked)
      if (edited) job.state = 'edited'
      else job.scopeFailure = undefined
      if (s.of) {
        const count = source(s.of)?.motion.sheet.frameCount
        const text = count === undefined ? `기준 동작 ${s.of}을 읽을 수 없습니다.`
          : count !== s.frameCount ? `기준 동작 ${s.of}은 ${count}컷이고 이 방향은 ${s.frameCount}컷입니다.`
          : s.durations?.some((ms, i) => ms !== job.durations[i]) ? `기준 동작 ${s.of}에서 가져온 컷별 시간과 다릅니다.` : null
        if (text) job.facts.warnings = [...job.facts.warnings, { frame: 0, text }]
      }
      job.message = edited ? '손으로 고친 뒤 아직 검사하지 않음' : job.facts.verdict === 'draft'
        ? `초안입니다. 남은 문제 ${job.facts.open.length}개를 보고 다시 요청하거나, 이대로 쓸 만하면 등록하세요.`
        : '재생·프레임 정지로 동작을 확인한 뒤 등록하세요.'
    } catch (error) { job.state = 'failed'; job.message = error instanceof Error ? error.message : String(error) }
  }
  if (existsSync(join(dir, 'published.json'))) { job.state = 'published'; job.message = '등록 에셋의 동작 목록에 추가했습니다.' }
  if (existsSync(join(dir, 'superseded.json')) && job.state !== 'published') {
    job.stale = true
    job.superseded = true
    job.message = `${job.sheet ? '이전 초안입니다.' : '이전 요청입니다.'} 같은 이름의 최신 요청을 열어 이어서 진행하세요.`
  } else if (job.stale && job.state !== 'published') {
    job.message = '요청을 저장한 뒤 기준 그림, 프레임 정보 또는 팔레트가 바뀌었습니다. 새 기준으로 다시 요청하세요.'
  }
  return job
}

/** The asset's motions as they are now, read once per listing (not once per request). */
function sources(game: string, asset: string): (motion: string) => Source | null {
  const read = new Map<string, Source | null>()
  return (motion) => {
    if (!read.has(motion)) {
      try { read.set(motion, motion.startsWith('job:') ? jobSourceInfo(game, asset, motion.slice(4)) : sourceInfo(game, asset, motion)) } catch { read.set(motion, null) }
    }
    return read.get(motion) ?? null
  }
}

function ownedSpec(dir: string, asset: string, id: string): AnimationSpec {
  const s = specAt(dir)
  if (s.id !== id || s.asset !== asset) throw new Error('요청 소유자가 다릅니다.')
  return s
}

/** Frames using the same part variant, for the scope hint in review. */
function sharedShapes(dir: string, spec: AnimationSpec): number[][] | undefined {
  try {
    const record = json(resolveInside(dir, 'import.json', { mustBeFile: true }))
    const rig = isRecord(record) ? record.rig : null
    if (!isRecord(rig) || typeof rig.char !== 'string' || typeof rig.tag !== 'string' ||
        !/^[a-z0-9_]+$/.test(rig.char) || !/^[a-z0-9_]+$/.test(rig.tag)) return
    const motion = json(resolveInside(dir, `parts-rig/${rig.char}/motions/${rig.tag}.json`, { mustBeFile: true }))
    if (!isRecord(motion) || !Array.isArray(motion.frames) || motion.frames.length !== spec.frameCount) return
    const used = motion.frames.map((frame: unknown) => new Set(isRecord(frame) && Array.isArray(frame.parts)
      ? frame.parts.flatMap((p: unknown) => isRecord(p) && typeof p.part === 'string' && typeof p.variant === 'string'
        ? [JSON.stringify([p.part, p.variant])] : []) : []))
    return used.map((parts, i) => used.flatMap((other, j) => i !== j && [...parts].some((part) => other.has(part)) ? [j + 1] : []))
  } catch { return undefined }
}

function animationLiveStamp(dir: string): string | undefined {
  try {
    const stat = lstatSync(join(dir, 'draft.aseprite'), { throwIfNoEntry: false })
    return stat?.isFile() ? `${stat.ino},${stat.size},${stat.mtimeMs}` : undefined
  } catch { return undefined }
}

function animationView(game: string, asset: string, repo: string, id: string, run: AgentRunView | null, source: (motion: string) => Source | null,
  reviewWeapon: () => WeaponItem | null): AnimationView {
  const dir = directory(game, asset, id)
  const s = ownedSpec(dir, asset, id)
  const job = jobState(game, dir, s, run, source)
  const launch = animationLaunch(game, repo, dir)
  const label = run?.state === 'running' && (job.state === 'requested' || job.state === 'working') ? '작업 중'
    : job.state === 'review' && job.facts.verdict === 'draft' ? '내 차례 · 초안'
    : job.state === 'failed' && job.toolFailure ? '멈춤 · Aseprite 확인'
    : { requested: '멈춤 · 실행 전', working: '작업 중', review: '내 차례', edited: '손으로 고친 뒤 아직 검사하지 않음', failed: '멈춤 · 수정 필요', published: '완료' }[job.state]
  // 1 + the requests this one was asked again from (spec.parent), so the screen can say how many tries it took.
  let attempt = 1
  for (let parent = s.parent; parent !== null && attempt < 50; attempt++) {
    try { parent = specAt(directory(game, asset, parent)).parent } catch { break }
  }
  const reference = { image: `data:image/png;base64,${readFileSync(join(dir, 'reference.png')).toString('base64')}`,
    sheetWidth: s.frameWidth, sheetHeight: s.frameHeight, frameWidth: s.frameWidth, frameHeight: s.frameHeight, frameCount: 1 }
  // 할 일 (todo.ts animations): a run that ended, or 20 minutes without an update, means nobody is working on it.
  const running = run?.state === 'running' || (!job.stale && job.state === 'working' && run === null && !job.message.startsWith('20분'))
  const liveStamp = !job.stale && !job.sheet && (job.state === 'failed' || running && (job.state === 'requested' || job.state === 'working'))
    ? animationLiveStamp(dir) : undefined
  const { facts, hand, messageHasNextAction: _messageHasNextAction, ...rest } = job
  const item = hand?.frames.some(Boolean) ? reviewWeapon() : null
  const attachmentView: Partial<AnimationView> = {}
  try {
    if (s.attachments?.userPoses) attachmentView.poseDraft = poseMap(savedAttachment<SavedPoses>(dir, attachmentJson.userPoses, s.attachments.userPoses.sha256))
    if (!job.path && s.attachments?.path) attachmentView.path = savedAttachment<AnimationPathAttachment>(dir, attachmentJson.path, s.attachments.path.sha256)
    if (s.rig && (job.state === 'review' || job.state === 'edited' || job.state === 'failed')) {
      const baseline = job.state === 'failed' && s.targetFrames ? preservedDraft(game, dir) : null
      const plan = appliedPosePlan(baseline?.from ?? dir, s.frameCount)
      attachmentView.initialPoses = plan?.poses
      attachmentView.poseDurations = plan?.durations.map((ms) => ms ?? s.durationMs)
    }
    if (job.state === 'review' || job.state === 'edited') {
      const result = animationStatus(join(dir, 'result.json'))
      if (isRecord(result) && isRecord(result.poseOverlay) && isRecord(result.poseOverlay.joints) && isRecord(result.poseOverlay.tips))
        attachmentView.poseOverlay = result.poseOverlay as unknown as AnimationView['poseOverlay']
    }
  } catch { /* A damaged attachment must not hide the request or the status message. */ }
  return { spec: s, dir: relative(game, dir), ...rest, facts: { ...facts, styleLine: s.style ? null : planStyle(dir) }, attempt, running, lastRun: run?.state, label, reference, liveStamp,
    heldWeapon: item && hand ? { item, hand } : undefined,
    ...attachmentView, poseConflict: poseConflict(animationStatus(join(dir, 'status.json')), s),
    sharedShapes: job.state === 'review' || job.state === 'edited' ? sharedShapes(dir, s) : undefined,
    canPublish: job.state === 'review' && !job.stale,
    commands: { ...manualCommands(launch), prompt: readFileSync(join(dir, 'request.md'), 'utf8') } }
}

const requestIds = (folder: string): string[] => existsSync(folder) ? readdirSync(folder).filter((id) => uuid.test(id)) : []

function animationReviewWeapon(game: string, asset: string): WeaponItem | null {
  return equippedWeapon(game, asset) ?? weaponItems(game).find((item) => item.poseSet.madeFor === asset) ?? null
}

/** `runOf`: the app-launched agent run of a request, which decides 작업 중 over the 20-minute guess. */
export function listAnimations(game: string, asset: string, repo: string, runOf: (id: string) => AgentRunView | null = () => null): AnimationView[] {
  recoverPublishedAnimation(game, asset)
  const source = sources(game, asset)
  let weapon: WeaponItem | null | undefined
  const reviewWeapon = () => weapon === undefined ? (weapon = animationReviewWeapon(game, asset)) : weapon
  return requestIds(root(game, asset)).map((id) => {
    try {
      return animationView(game, asset, repo, id, runOf(id), source, reviewWeapon)
    } catch (error) {
      // Keep an unreadable request visible through the caller's error, rather than allowing approval.
      throw new Error(`${id}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }).sort((a, b) => b.spec.createdAt.localeCompare(a.spec.createdAt))
}

/** One request for 할 일's decision screen: another request's broken files do not hide it. */
export function getAnimation(game: string, asset: string, id: string, repo: string, run: AgentRunView | null): AnimationView {
  recoverPublishedAnimation(game, asset)
  return animationView(game, asset, repo, id, run, sources(game, asset), () => animationReviewWeapon(game, asset))
}

const pngUrl = (png: PNG): string => `data:image/png;base64,${PNG.sync.write(png).toString('base64')}`

function registeredReference(game: string, asset: string, dir: string, spec: AnimationSpec): AnimationReviewReference['base'] {
  const folder = registeredDirectory(game, asset)
  const layout = readAssetLayout(folder)
  const selected = layout.motions[spec.sourceMotion]
  const directed = selected?.of === '기준그림' && selected.dir === spec.direction && selected.frameCount === 1
  if (spec.of && !directed) return { kind: 'missing' }
  const name = readdirSync(folder).find((file) => {
    if (extname(file).toLowerCase() !== '.png') return false
    const motion = file.slice(0, -4)
    if (directed) return motion === spec.sourceMotion
    return ['기준그림', 'base'].includes(motion.toLowerCase()) && (layout.motions[motion]?.frameCount ?? 1) === 1
  })
  const file = name && assetFile(game, join(folder, name))
  if (!file) return { kind: 'missing' }
  const base = PNG.sync.read(readFileSync(file))
  const request = resolveInside(dir, 'reference.png', { mustBeFile: true })
  const reference = PNG.sync.read(readFileSync(request))
  if (base.width === reference.width && base.height === reference.height && base.data.equals(reference.data)) return { kind: 'same' }
  return { kind: 'different', image: pngUrl(base) }
}

/** Match Python's round at half-pixel grid edges (frame_import.cells). */
function roundGrid(value: number): number {
  const floor = Math.floor(value)
  return value - floor === 0.5 && floor % 2 === 0 ? floor : Math.round(value)
}

type FrameSource = { kind: 'rig'; path: string; sha256?: string } |
  { kind: 'raw'; path: string; sha256: string; columns: number; box?: unknown }

function frameSource(record: Record<string, unknown>, frame: number, count: number): FrameSource | null {
  const saved = record.frameSources
  if (isRecord(saved) && Object.hasOwn(saved, String(frame))) {
    const source = saved[String(frame)]
    if (!isRecord(source) || typeof source.path !== 'string' || typeof source.sha256 !== 'string') return null
    if (source.kind === 'rig') return { kind: 'rig', path: source.path, sha256: source.sha256 }
    if (source.kind === 'raw' && validNumber(source.columns, 1, count)) {
      return { kind: 'raw', path: source.path, sha256: source.sha256, columns: source.columns, box: source.box }
    }
    return null
  }
  if (isRecord(record.rig)) return { kind: 'rig', path: 'plan-poses.png' }
  if (typeof record.raw !== 'string' || !validNumber(record.columns, 1, count) || typeof record.rawSha256 !== 'string') return null
  return { kind: 'raw', path: record.raw, sha256: record.rawSha256, columns: record.columns, box: record.box }
}

function sourceFile(game: string, dir: string, path: string): string | null {
  if (extname(path).toLowerCase() !== '.png') return null
  try { return isAbsolute(path) ? assetFile(game, path) : resolveInside(dir, path, { mustBeFile: true }) }
  catch { return null }
}

const referenceSheets = new Map<string, { stamp: string; sheet: PNG | null }>()

function readReferenceSheet(file: string, sha256?: string): PNG | null {
  const stat = statSync(file, { bigint: true })
  const stamp = [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(',')
  const key = JSON.stringify([file, sha256])
  const cached = referenceSheets.get(key)
  if (cached?.stamp === stamp) {
    referenceSheets.delete(key)
    referenceSheets.set(key, cached)
    return cached.sheet
  }
  const bytes = readFileSync(file)
  const sheet = !sha256 || hash(bytes) === sha256 ? PNG.sync.read(bytes) : null
  referenceSheets.set(key, { stamp, sheet })
  if (referenceSheets.size > 4) referenceSheets.delete(referenceSheets.keys().next().value!)
  return sheet
}

function referenceCut(game: string, dir: string, spec: AnimationSpec, index: number): AnimationReviewReference['cut'] {
  const record = json(resolveInside(dir, 'import.json', { mustBeFile: true }))
  if (!isRecord(record) || record.version !== 1) return null
  const source = frameSource(record, index + 1, spec.frameCount)
  if (!source) return null
  const file = sourceFile(game, dir, source.path)
  const sheet = file && readReferenceSheet(file, source.sha256)
  if (!sheet) return null
  if (source.kind === 'rig') {
    const { frameWidth: width, frameHeight: height, frameCount } = spec
    if (sheet.width !== width * frameCount || sheet.height !== height) return null
    const cut = new PNG({ width, height })
    PNG.bitblt(sheet, cut, index * width, 0, width, height, 0, 0)
    return { kind: 'rig', image: pngUrl(cut) }
  }
  const box = source.box ?? [0, 0, sheet.width, sheet.height]
  if (!Array.isArray(box) || box.length !== 4 || !box.every((value: unknown) => validNumber(value, 0, Number.MAX_SAFE_INTEGER))) return null
  const [x, y, w, h] = box
  if (w === 0 || h === 0 || x + w > sheet.width || y + h > sheet.height) return null
  const columns = source.columns
  const rows = Math.ceil(spec.frameCount / columns)
  const col = index % columns
  const row = Math.floor(index / columns)
  const left = roundGrid(col * w / columns)
  const top = roundGrid(row * h / rows)
  const width = roundGrid((col + 1) * w / columns) - left
  const height = roundGrid((row + 1) * h / rows) - top
  if (width < 1 || height < 1) return null
  const cut = new PNG({ width, height })
  PNG.bitblt(sheet, cut, x + left, y + top, width, height, 0, 0)
  return { kind: 'raw', image: pngUrl(cut) }
}

/** Read just the selected cut. Optional reference files do not block review of the produced clip. */
export function getAnimationReviewReference(game: string, asset: string, id: string, frame: number): AnimationReviewReference {
  const dir = directory(game, asset, id)
  const spec = ownedSpec(dir, asset, id)
  if (!validNumber(frame, 1, spec.frameCount)) throw new Error('참고 프레임 번호를 확인해 주세요.')
  let base: AnimationReviewReference['base'] = { kind: 'missing' }
  let cut: AnimationReviewReference['cut'] = null
  try { base = registeredReference(game, asset, dir, spec) } catch { /* Optional registered picture. */ }
  try { cut = referenceCut(game, dir, spec, frame - 1) } catch { /* Old or unavailable source art. */ }
  return { base, cut }
}

/** 할 일's light line of one request: no pictures or commands; `motion` null when request.json cannot be read. */
export interface AnimationTodoRow extends Pick<AnimationView, 'state' | 'stale' | 'message' | 'toolFailure' | 'scopeFailure'> {
  id: string; motion: string | null; of?: string; createdAt: string; reviewedAt?: string; superseded: boolean; targetFrames?: number[]
  messageHasNextAction?: true
}

export function animationTodoRows(game: string, asset: string, runOf: (id: string) => AgentRunView | null): AnimationTodoRow[] {
  recoverPublishedAnimation(game, asset)
  const source = sources(game, asset)
  const folder = root(game, asset)
  return requestIds(folder).map((id): AnimationTodoRow => {
    const dir = join(folder, id)
    try {
      const s = ownedSpec(dir, asset, id)
      const row = { id, motion: s.motion, of: s.of, createdAt: s.createdAt, stale: false, message: '', targetFrames: s.targetFrames }
      // Registered or replaced requests leave 할 일 without reading their pictures again.
      if (existsSync(join(dir, 'published.json'))) return { ...row, state: 'published', superseded: false }
      if (existsSync(join(dir, 'superseded.json'))) return { ...row, state: 'requested', superseded: true }
      const job = jobState(game, dir, s, runOf(id), source)
      const reviewedAt = job.state === 'review' || job.state === 'edited'
        ? statSync(join(dir, 'result.json'), { throwIfNoEntry: false })?.mtime.toISOString()
        : undefined
      return { ...row, reviewedAt, state: job.state, stale: job.stale, message: job.message,
        toolFailure: job.toolFailure, scopeFailure: job.scopeFailure, messageHasNextAction: job.messageHasNextAction, superseded: false }
    } catch (error) {
      let createdAt = ''
      try { createdAt = statSync(dir).mtime.toISOString() } catch { /* sorted first */ }
      return { id, motion: null, createdAt, state: 'failed', stale: false, message: `요청(request.json)을 읽을 수 없습니다: ${error instanceof Error ? error.message : String(error)}`, superseded: false }
    }
  })
}

/**
 * 삭제 (2026-11-18): one request's folder goes to the trash. Its registered motion, if it was registered, stays. A request
 * that took its 기준 from this one turns stale (기준이 바뀌었습니다), as when a registered motion changes.
 */
export async function deleteAnimation(game: string, asset: string, id: string, trash: (path: string) => Promise<void>): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    const dir = directory(game, asset, id)
    ownedSpec(dir, asset, id)
    await trash(dir)
    return { ok: true }
  } catch (error) {
    return failure(error)
  }
}

/** sha256 over a folder's files (relative path and bytes), '' when it is missing: whether two requests' rig/ match. */
function treeHash(dir: string): string {
  if (!existsSync(dir)) return ''
  const hash = createHash('sha256')
  const walk = (at: string, rel: string): void => {
    for (const name of readdirSync(at).sort()) {
      const path = join(at, name)
      const stat = lstatSync(path)
      if (stat.isSymbolicLink()) continue
      if (stat.isDirectory()) walk(path, `${rel}${name}/`)
      else if (stat.isFile()) hash.update(`${rel}${name}\0`).update(readFileSync(path)).update('\0')
    }
  }
  walk(dir, '')
  return hash.digest('hex')
}

/**
 * A draft built from the part rig (clip.py rigbuild, 2026-11-21) also hands on its plan, its touched part shapes and
 * the build record: the next rigbuild keeps the touch-ups and still refuses a draft edited by hand after the build.
 * When the asset's parts were made again in between (its rig/ differs), only the plan goes on: shapes cut from the old
 * parts would be kept by name and bring the old cut back (2026-11-21, the golem's shoulder stone).
 */
function inheritWork(game: string, oldDir: string, from: string, nextDir: string, count: number,
  output = nextDir, sourceFallback?: string): void {
  // The request root already has its own snapshots. A recovered baseline keeps the older snapshots.
  if (output !== nextDir) inheritAttachments(from, output)
  const hand = assetFile(game, join(from, 'hand.json'))
  if (hand) copyFileSync(hand, join(output, 'hand.json'), constants.COPYFILE_EXCL)
  const recordFile = assetFile(game, join(from, 'import.json')) ??
    (sourceFallback && assetFile(game, join(sourceFallback, 'import.json')))
  const record = recordFile && animationStatus(recordFile)
  if (!recordFile || !isRecord(record) || record.version !== 1) return
  const rig = isRecord(record.rig) ? record.rig : null
  const plan = rig?.plan
  if (typeof plan === 'string' && /^[\w.-]+\.json$/.test(plan)) {
    const canonical = assetFile(game, join(from, 'rig-plan.json'))
    const poses = canonical ?? assetFile(game, join(from, plan))
    if (poses) copyFileSync(poses, join(output, plan), constants.COPYFILE_EXCL)
    if (treeHash(join(oldDir, 'rig')) !== treeHash(join(nextDir, 'rig'))) return
    const shapes = join(from, 'parts-rig')
    if (existsSync(shapes) && lstatSync(shapes).isDirectory()) {
      cpSync(shapes, join(output, 'parts-rig'), { recursive: true, filter: (src) => !lstatSync(src).isSymbolicLink() })
      if (poses && typeof rig?.planSha256 === 'string' && hash(readFileSync(poses)) === rig.planSha256 && plan !== 'rig-plan.json') {
        copyFileSync(poses, join(output, 'rig-plan.json'), constants.COPYFILE_EXCL)
      }
    }
  }
  const copied = new Map<string, { path: string; sha256: string } | null>()
  const saved = (source: FrameSource): FrameSource | null => {
    const key = JSON.stringify([source.path, source.sha256])
    if (!copied.has(key)) {
      let copy = null
      const file = sourceFile(game, oldDir, source.path) ?? (sourceFallback && sourceFile(game, sourceFallback, source.path))
      const bytes = file && readFileSync(file)
      if (bytes) {
        const sha256 = hash(bytes)
        if (!source.sha256 || source.sha256 === sha256) {
          const path = `.frame-sources/${sha256}.png`
          mkdirSync(join(nextDir, '.frame-sources'), { recursive: true })
          writeFileSync(join(nextDir, path), bytes)
          copy = { path, sha256 }
        }
      }
      copied.set(key, copy)
    }
    const copy = copied.get(key)
    return copy ? { ...source, ...copy } : null
  }
  const frameSources: Record<number, FrameSource | { kind: string } | null> = {}
  const recorded = isRecord(record.frameSources) ? record.frameSources : {}
  let hasSource = false
  for (let frame = 1; frame <= count; frame++) {
    const source = frameSource(record, frame, count)
    const entry = recorded[String(frame)]
    const kind = isRecord(entry) ? entry.kind : !Object.hasOwn(recorded, String(frame)) && 'hold' in record ? 'hold' : null
    // Legacy rig poses lived in the request root. Scoped snapshots only reference hashed files.
    frameSources[frame] = (source && saved(source)) ??
      (kind === 'hold' || kind === 'raw' || kind === 'rig' ? { kind } : null)
    hasSource ||= frameSources[frame] !== null
  }
  if (hasSource || isRecord(record.frameSources)) {
    const { raw: _raw, rawSha256: _rawSha256, ...metadata } = record
    writeJsonAtomic(join(output, 'import.json'), { ...metadata, frameSources })
  } else if (rig) {
    copyFileSync(recordFile, join(output, 'import.json'), constants.COPYFILE_EXCL)
  }
}

function saveBaseline(dir: string, source: string): void {
  const destination = join(dir, '.baseline')
  mkdirSync(destination)
  if (existsSync(join(dir, '.markup'))) copyAttachment(dir, destination, '.markup')
  for (const name of Object.values(attachmentJson)) {
    if (existsSync(join(source, name))) copyAttachment(source, destination, name)
  }
  for (const name of ['draft.aseprite', 'import.json', 'rig-plan.json', 'parts-rig', 'hand.json']) {
    const file = join(dir, name)
    if (existsSync(file)) cpSync(file, join(destination, name), { recursive: true })
  }
}

function inheritAttachments(from: string, to: string): void {
  for (const name of ['.markup', ...Object.values(attachmentJson)]) {
    if (existsSync(join(from, name))) copyAttachment(from, to, name)
  }
}

/** Verify either the saved draft or the earlier request from before baseline snapshots. */
function preservedDraft(game: string, oldDir: string): { from: string; owner: string; draft: string; sha: string; prior?: string } | null {
  const previous = animationStatus(join(oldDir, 'previous.json'))
  if (!isRecord(previous) || typeof previous.asepriteSha256 !== 'string') return null
  const sha = previous.asepriteSha256
  const verified = (dir: string): string | null => {
    try {
      if (!lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) return null
      const file = assetFile(game, join(dir, 'draft.aseprite'))
      return file && hash(readFileSync(file)) === sha ? file : null
    } catch { return null }
  }
  const from = join(oldDir, '.baseline')
  const draft = verified(from)
  const prior = typeof previous.folder === 'string' && !isAbsolute(previous.folder) ? resolve(game, previous.folder) : oldDir
  const old = prior !== oldDir && dirname(prior) === dirname(oldDir) ? verified(prior) : null
  if (draft) return { from, owner: oldDir, draft, sha, prior: old ? prior : undefined }
  return old ? { from: prior, owner: prior, draft: old, sha, prior } : null
}

function copyVerifiedDraft(from: string, to: string, sha: string): void {
  copyFileSync(from, to, constants.COPYFILE_EXCL)
  if (hash(readFileSync(to)) !== sha) throw new Error('복사 중 작업본이 바뀌었습니다. 다시 요청하세요.')
}

export async function getAnimationScopeBaseline(game: string, asset: string, id: string): Promise<AnimationView['sheet']> {
  const dir = directory(game, asset, id)
  const spec = ownedSpec(dir, asset, id)
  if (!scopeFailure(animationStatus(join(dir, 'status.json')), spec)) return null
  const saved = preservedDraft(game, dir)
  if (!saved) return null
  const bytes = await readFile(saved.draft)
  if (hash(bytes) !== saved.sha) return null
  return (await exportDraftSheet(bytes, spec))?.sheet ?? null
}

type RevisionBaseline = NonNullable<AnimationView['sheet']>
const revisionBaselines = new Map<string, Promise<RevisionBaseline>>()

/**
 * The request's preserved draft as one sheet, for the review stage's 수정 전 next to a redrawn cut (W24-2 V1). Only for
 * the partial request whose checked sheet the screen shows, while that sheet's revision lists a redrawn cut. One export is
 * reused while the preserved draft's hash and the cut size stay the same.
 */
export async function getAnimationRevisionBaseline(game: string, asset: string, id: string, sheetSha256: string): Promise<RevisionBaseline> {
  const dir = directory(game, asset, id)
  const spec = ownedSpec(dir, asset, id)
  if (!spec.targetFrames?.length) throw new Error('부분 수정 요청이 아닙니다.')
  const checked = reviewedSource(game, dir, spec, true)
  if (checked.sha256 !== sheetSha256) throw new Error('검토 그림이 바뀌었습니다. 다시 열어 주세요.')
  if (!reviewFacts(checked.result, spec.targetFrames).revision?.redrawn.length) throw new Error('새로 그린 컷 기록이 없습니다.')
  // Only this request's own copy: the earlier request's draft that preservedDraft falls back to may have changed since.
  const saved = preservedDraft(game, dir)
  if (!saved || saved.from !== join(dir, '.baseline')) throw new Error('수정 전 보존 사본이 없거나 기록과 다릅니다.')
  const key = JSON.stringify([saved.sha, spec.frameWidth, spec.frameHeight, spec.frameCount])
  const cached = revisionBaselines.get(key)
  if (cached) return cached
  const pending = readFile(saved.draft).then(async (bytes) => {
    if (hash(bytes) !== saved.sha) throw new Error('수정 전 보존 사본이 기록과 다릅니다.')
    const exported = await exportDraftSheet(bytes, spec)
    if (!exported) throw new Error('수정 전 그림의 크기가 요청과 다릅니다.')
    return exported.sheet
  })
  cachePreview(revisionBaselines, key, pending)
  pending.catch(() => { if (revisionBaselines.get(key) === pending) revisionBaselines.delete(key) })
  return pending
}

async function exportDraftSheet(bytes: Buffer, spec: AnimationSpec) {
  const tmp = await mkdtemp(join(tmpdir(), 'wb-preview-'))
  try {
    const source = join(tmp, 'draft.aseprite')
    await writeFile(source, bytes)
    const exported = await exportAnimationSheet(source, join(tmp, 'sheet.png'))
    if (!exported || exported.width !== spec.frameWidth * spec.frameCount || exported.height !== spec.frameHeight) return null
    return { bytes: exported.bytes, sheet: {
      image: `data:image/png;base64,${exported.bytes.toString('base64')}`, sheetWidth: exported.width, sheetHeight: exported.height,
      frameWidth: spec.frameWidth, frameHeight: spec.frameHeight, frameCount: spec.frameCount
    } }
  } finally { await rm(tmp, { recursive: true, force: true }) }
}

type LiveRevision = Pick<AnimationLiveFrames, 'changed'> & { retryAt?: number }
type BaselineHashes = { hashes: string[] } | { retryAt: number }
const noLiveFrames: AnimationLiveFrames = { sheet: null, inherited: false }
const liveExports = new Map<string, Promise<AnimationLiveFrames>>()
const liveSheets = new Map<string, { sha: string; sheet: NonNullable<AnimationLiveFrames['sheet']> } & LiveRevision>()
const savedFrameHashes = new Map<string, BaselineHashes>()

function cachePreview<T>(cache: Map<string, T>, key: string, value: T): T {
  cache.delete(key)
  cache.set(key, value)
  if (cache.size > 16) cache.delete(cache.keys().next().value!)
  return value
}

function frameHashes(bytes: Buffer, spec: AnimationSpec): string[] {
  const png = PNG.sync.read(bytes)
  return Array.from({ length: spec.frameCount }, (_, i) => hash(cropFrame(spec, png, i + 1).data))
}

async function readBaselineHashes(saved: { draft: string; sha: string }, spec: AnimationSpec): Promise<BaselineHashes> {
  try {
    const bytes = await readFile(saved.draft)
    const exported = hash(bytes) === saved.sha ? await exportDraftSheet(bytes, spec) : null
    if (exported) return { hashes: frameHashes(exported.bytes, spec) }
  } catch { /* Keep the work visible if only its comparison failed. */ }
  return { retryAt: Date.now() + 60_000 }
}

async function compareLiveFrames(game: string, dir: string, spec: AnimationSpec, sha: string, png: Buffer): Promise<LiveRevision> {
  const saved = preservedDraft(game, dir)
  if (!saved) return {}
  let current: string[]
  try { current = frameHashes(png, spec) } catch { return {} }
  const key = JSON.stringify([saved.sha, spec.frameWidth, spec.frameHeight, spec.frameCount])
  if (sha === saved.sha) {
    cachePreview(savedFrameHashes, key, { hashes: current })
    return { changed: [] }
  }
  let baseline = savedFrameHashes.get(key)
  if (!baseline || ('retryAt' in baseline && baseline.retryAt <= Date.now())) {
    baseline = cachePreview(savedFrameHashes, key, await readBaselineHashes(saved, spec))
  }
  if ('retryAt' in baseline) return baseline
  const { hashes } = baseline
  return { changed: current.flatMap((frame, i) => frame === hashes[i] ? [] : [i + 1]) }
}

async function readLiveDraft(dir: string): Promise<Buffer | null> {
  try {
    const file = await open(join(dir, 'draft.aseprite'), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    try { return (await file.stat()).isFile() ? await file.readFile() : null }
    finally { await file.close() }
  } catch { return null }
}

async function exportLiveDraft(game: string, dir: string, spec: AnimationSpec): Promise<AnimationLiveFrames> {
  const bytes = await readLiveDraft(dir)
  if (!bytes) return noLiveFrames
  const sha = hash(bytes)
  const previous = animationStatus(join(dir, 'previous.json'))
  const inherited = isRecord(previous) && previous.asepriteSha256 === sha
  const cached = liveSheets.get(dir)
  const sameDraft = cached?.sha === sha ? cached : undefined
  if (sameDraft && (sameDraft.retryAt === undefined || sameDraft.retryAt > Date.now())) {
    const { sheet, changed } = sameDraft
    return { sheet, inherited, ...(changed !== undefined && { changed }) }
  }

  const exported = sameDraft
    ? { sheet: sameDraft.sheet, bytes: Buffer.from(sameDraft.sheet.image.slice('data:image/png;base64,'.length), 'base64') }
    : await exportDraftSheet(bytes, spec).catch(() => null)
  if (!exported) return { sheet: null, inherited }
  const { sheet } = exported
  const revision = spec.targetFrames ? await compareLiveFrames(game, dir, spec, sha, exported.bytes) : {}
  cachePreview(liveSheets, dir, { sha, sheet, ...revision })
  return { sheet, inherited, ...(revision.changed !== undefined && { changed: revision.changed }) }
}

export async function getAnimationLiveFrames(game: string, asset: string, id: string): Promise<AnimationLiveFrames> {
  const dir = directory(game, asset, id)
  const spec = ownedSpec(dir, asset, id)
  const previous = liveExports.get(dir)
  const read = () => exportLiveDraft(game, dir, spec)
  const next = previous ? previous.then(read, read) : read()
  liveExports.set(dir, next)
  try { return await next }
  finally { if (liveExports.get(dir) === next) liveExports.delete(dir) }
}

function markupReview(game: string, dir: string, spec: AnimationSpec) {
  const status = animationStatus(join(dir, 'status.json'))
  if (!isRecord(status) || status.state !== 'review' || existsSync(join(dir, 'superseded.json')) ||
      existsSync(join(dir, 'published.json'))) throw new Error('검토 중인 최신 동작에서 표시를 사용하세요.')
  return reviewedSource(game, dir, spec)
}

function cropFrame(spec: AnimationSpec, png: PNG, frame: number): PNG {
  if (!validNumber(frame, 1, spec.frameCount)) throw new Error('표시할 프레임 번호를 확인해 주세요.')
  const cut = new PNG({ width: spec.frameWidth, height: spec.frameHeight })
  PNG.bitblt(png, cut, (frame - 1) * cut.width, 0, cut.width, cut.height, 0, 0)
  return cut
}

function draftMarkup(dir: string, id: string, frame: number): SavedMarkup | null {
  const root = join(dir, '.markup')
  const key = frameMarkupId(id, frame)
  const revision = latestMarkupRevision(root, key)
  if (!revision) return null
  const saved = readMarkup(root, markupDraftPath(key, revision))
  if (saved.kind !== 'animation' || saved.ref.id !== key || saved.ref.revision !== revision || saved.ref.attempt !== 1 ||
      saved.animation?.frame !== frame || saved.animation.jobId !== id) throw new Error('저장한 표시의 프레임 정보가 다릅니다.')
  return saved
}

export function openAnimationMarkup(game: string, asset: string, id: string, frame: number, expectedSheet?: string): DesignMarkupView {
  const dir = directory(game, asset, id)
  const spec = ownedSpec(dir, asset, id)
  const { png, sha256 } = markupReview(game, dir, spec)
  if (expectedSheet !== undefined && expectedSheet !== sha256) throw new Error(changedMarkup)
  const bytes = PNG.sync.write(cropFrame(spec, png, frame))
  const sourceSha256 = hash(bytes)
  const saved = draftMarkup(dir, id, frame)
  const current = saved?.animation?.sheetSha256 === sha256 && saved.sourceSha256 === sourceSha256
  return { attempt: 1, sourceSha256, basisSha256: sha256, picture: markupPicture(bytes),
    ref: current ? saved.ref : null, marks: current ? saved.marks : [], staleTexts: current ? [] : saved?.marks.map(mark => mark.text) ?? [] }
}

export function saveAnimationMarkup(game: string, asset: string, id: string, frame: number, base: MarkupBase, marks: unknown): AnimationMarkupRef {
  const dir = directory(game, asset, id)
  const spec = ownedSpec(dir, asset, id)
  const { png, sha256 } = markupReview(game, dir, spec)
  const cut = cropFrame(spec, png, frame)
  const bytes = PNG.sync.write(cut)
  const source: MarkupSource = { kind: 'animation', animation: { jobId: id, frame, sheetSha256: sha256 },
    file: 'sheet.png', attempt: 1, width: cut.width, height: cut.height, sha256: hash(bytes) }
  if (base.attempt !== source.attempt || base.sourceSha256 !== source.sha256 || base.basisSha256 !== sha256) throw new Error(changedMarkup)
  const ref = saveMarkupDraft(join(dir, '.markup'), frameMarkupId(id, frame), source, bytes, marks)
  return { frame, id: ref.id, revision: ref.revision, sha256: ref.sha256 }
}

export function listAnimationMarkup(game: string, asset: string, id: string, sheetSha256: string): AnimationMarkupRef[] {
  const dir = directory(game, asset, id)
  const spec = ownedSpec(dir, asset, id)
  const refs: AnimationMarkupRef[] = []
  for (let frame = 1; frame <= spec.frameCount; frame++) {
    try {
      const saved = draftMarkup(dir, id, frame)
      if (saved?.marks.length && saved.animation?.sheetSha256 === sheetSha256) {
        refs.push({ frame, id: saved.ref.id, revision: saved.ref.revision, sha256: saved.ref.sha256 })
      }
    } catch { /* A broken draft can be inspected separately by opening its frame. */ }
  }
  return refs
}

export function compareAnimationMarkup(game: string, asset: string, id: string, frame: number, expectedSheet?: string): DesignMarkupComparison {
  const dir = directory(game, asset, id)
  const spec = ownedSpec(dir, asset, id)
  const ref = spec.attachments?.markup?.find(ref => ref.frame === frame && ref.sha256)
  if (!ref) throw new Error('이 프레임에 보낸 표시가 없습니다.')
  const { png, sha256 } = markupReview(game, dir, spec)
  if (expectedSheet !== undefined && expectedSheet !== sha256) throw new Error(changedMarkup)
  const result = cropFrame(spec, png, frame)
  const sent = readSentMarkup(dir, ref)
  return { original: sent.picture, result: markupPicture(PNG.sync.write(result)), marks: sent.marks, outside: outsideMarkupMask(sent, result) }
}

export function retryAnimation(game: string, asset: string, id: string, reason: string, options?: AnimationRetryOptions | number[]): AnimationResult {
  try {
    const oldDir = directory(game, asset, id)
    const spec = ownedSpec(oldDir, asset, id)
    verifyAttachmentApproval(oldDir, spec)
    if (hasUnreviewedSave(game, oldDir)) throw new Error('앱에서 손으로 고친 그림을 다시 검사하세요.')
    if (options !== undefined && (options === null || typeof options !== 'object')) throw new Error('수정할 프레임 번호를 확인해 주세요.')
    const requestedFrames = Array.isArray(options) ? options : options?.targetFrames
    const attachments = Array.isArray(options) ? undefined : options?.attachments
    const refs = attachments?.markup ?? []
    if (!validMarkup(refs, spec.frameCount)) throw new Error('동작 요청 첨부를 확인해 주세요.')
    const hasReason = reason.trim() !== ''
    const hasCorrection = hasReason || Boolean(attachments?.markup?.length || attachments?.userPoses || attachments?.path)
    const status = animationStatus(join(oldDir, 'status.json'))
    const conflict = scopeFailure(status, spec)
    if (reason.length > 4000 || (!hasCorrection && !conflict && !isToolFailure(status))) {
      throw new Error('수정할 점을 적어 주세요.')
    }
    if (requestedFrames !== undefined && !validTargetFrames(requestedFrames, spec.frameCount)) {
      throw new Error('수정할 프레임 번호를 확인해 주세요.')
    }
    if (!hasCorrection && conflict && (!requestedFrames || requestedFrames.length !== conflict.suggestedTargetFrames.length ||
        !requestedFrames.every((n) => conflict.suggestedTargetFrames.includes(n)))) throw new Error('넓힐 수정 범위를 확인해 주세요.')
    const selected = hasCorrection ? requestedFrames ?? (refs.length ? refs.map(ref => ref.frame)
      : attachments?.userPoses || attachments?.path ? spec.targetFrames : undefined)
      : conflict?.suggestedTargetFrames ?? spec.targetFrames
    const targetFrames = selected && (refs.length || selected.length < spec.frameCount || (!hasCorrection && spec.attachments?.markup?.some(ref => ref.sha256)))
      ? [...selected].sort((a, b) => a - b) : undefined
    const marked = new Map<number, SavedMarkup>()
    const reviewed = refs.length ? markupReview(game, oldDir, spec) : null
    if (reviewed) {
      for (const ref of refs) {
        if (!targetFrames?.includes(ref.frame)) throw new Error('표시가 있는 프레임을 모두 수정 대상으로 고르세요.')
        const saved = draftMarkup(oldDir, id, ref.frame)
        const cut = cropFrame(spec, reviewed.png, ref.frame)
        if (!saved?.marks.length || saved.ref.id !== ref.id || saved.ref.revision !== ref.revision || (ref.sha256 && ref.sha256 !== saved.ref.sha256) ||
            saved.animation?.sheetSha256 !== reviewed.sha256 || saved.sourceSha256 !== hash(PNG.sync.write(cut))) throw new Error(changedMarkup)
        marked.set(ref.frame, saved)
      }
    }
    const brief = hasReason ? `${spec.brief}\n\n다시 요청: ${reason}` : spec.brief
    const next = createAnimation(game, asset, { ...spec, brief, attachments }, { parent: spec, targetFrames, marked })
    if (!next.ok) return next
    const nextDir = directory(game, asset, next.id)
    try {
      const current = specAt(nextDir)
      const failedPartial = spec.targetFrames && isRecord(status) && status.state === 'failed'
      const continuing = failedPartial && !conflict && isToolFailure(status)
      const saved = failedPartial && (!continuing || targetFrames) ? preservedDraft(game, oldDir) : null
      const restart = continuing ? null : saved
      const draft = failedPartial && !continuing ? restart?.draft : assetFile(game, join(oldDir, 'draft.aseprite'))
      const compatible = current.source.sha256 === spec.source.sha256 && current.source.layout === spec.source.layout &&
        current.source.paletteSha256 === spec.source.paletteSha256
      if (targetFrames && (!draft || !compatible || (continuing && !saved))) {
        throw new Error('부분 수정에 이어 쓸 작업본 또는 보존 사본이 없습니다. 전체 동작을 다시 요청해 주세요.')
      }
      if (draft && compatible) {
        const sha256 = reviewed?.draftSha256 ?? restart?.sha ?? hash(readFileSync(draft))
        copyVerifiedDraft(draft, join(nextDir, 'draft.aseprite'), sha256)
        inheritWork(game, restart?.owner ?? oldDir, restart?.from ?? oldDir, nextDir, spec.frameCount, nextDir, restart?.prior)
        const comparison = targetFrames ? saved : restart
        writeJsonAtomic(join(nextDir, 'previous.json'), { folder: relative(game, comparison?.prior ?? comparison?.owner ?? oldDir),
          asepriteSha256: comparison?.sha ?? sha256 })
        if (targetFrames && continuing && saved) {
          const baseline = join(nextDir, '.baseline')
          mkdirSync(baseline)
          copyVerifiedDraft(saved.draft, join(baseline, 'draft.aseprite'), saved.sha)
          inheritWork(game, saved.owner, saved.from, nextDir, spec.frameCount, baseline, saved.prior)
        } else if (targetFrames) saveBaseline(nextDir, restart?.from ?? oldDir)
      }
      if (!hasCorrection && conflict) {
        writeFileSync(join(nextDir, 'request.md'), `\n범위 충돌에서 이어 온 요청입니다. 수정 범위는 ${selected?.join(', ')}번이며, 수정 전 보존 사본에서 시작합니다.\n`, { flag: 'a' })
      } else if (!hasCorrection && draft) {
        writeFileSync(join(nextDir, 'request.md'), '\nAseprite 오류로 멈춘 작업입니다. 현재 작업 파일이 있으면 그대로 사용해 재시도하세요.\n', { flag: 'a' })
      }
      writeJsonAtomic(join(oldDir, 'superseded.json'), { id: next.id })
    } catch (error) {
      rmSync(approvalPath(nextDir), { force: true })
      rmSync(nextDir, { recursive: true, force: true })
      throw error
    }
    return next
  } catch (error) { return failure(error) }
}

/**
 * `run`: the request's agent run; one still running may change the files after this copy (T7 review P2-2). `waiting`:
 * its agent is being started or waits in line, and would work on a request already in the game (T7 re-review P2-2).
 */
export function publishAnimation(game: string, asset: string, id: string, repo: string, run: AgentRunView | null = null,
  waiting: 'starting' | 'queued' | null = null): AnimationResult {
  try {
    if (run?.state === 'running') throw new Error('에이전트가 아직 마무리하는 중입니다. 끝난 뒤 게임에 넣으세요.')
    if (waiting !== null) throw new Error('에이전트가 이 요청을 시작하려는 중입니다. 멈추거나 끝난 뒤 게임에 넣으세요.')
    const destination = safe(game, registeredDirectory(game, asset))
    const maker = relative(game, join(makeDir(game), asset))
    const configured = relative(game, destination)
    return withRegistrationLock(game, maker, configured, () => {
      if (safe(game, registeredDirectory(game, asset)) !== destination) throw new Error('등록 폴더 설정이 바뀌었습니다. 새 폴더를 확인한 뒤 다시 시도하세요.')
      if (migrationReservation(game, { dir: configured, maker })) throw new Error(migrationBusyText)
      if (readAixelManagement(game, destination)) throw new Error(AIXEL_MOTION_BLOCK)
      const pending = pendingRegistration(game, maker, configured)
      if (pending) throw new Error(`중단된 에셋 등록을 먼저 복원하세요: ${pending}`)
      recoverAnimationPublication(destination, previous => directory(game, asset, previous))
      const view = animationView(game, asset, repo, id, null, sources(game, asset), () => animationReviewWeapon(game, asset))
      if (!view?.canPublish || !view.sheet) throw new Error('기준과 결과가 유효한 재생 검토 단계에서만 등록할 수 있습니다.')
      targetFree(game, asset, view.spec.motion)
      return installAnimation(game, asset, view, directory(game, asset, id), destination)
    })
  } catch (error) {
    return failure(error)
  }
}

function recoverPublishedAnimation(game: string, asset: string): void {
  try {
    const destination = safe(game, registeredDirectory(game, asset))
    if (!hasAnimationPublication(destination)) return
    withRegistrationLock(game, relative(game, join(makeDir(game), asset)), relative(game, destination), () => {
      if (safe(game, registeredDirectory(game, asset)) === destination) {
        recoverAnimationPublication(destination, id => directory(game, asset, id))
      }
    })
  } catch {
    // Keep request views usable while another app owns the lock or a receipt cannot be repaired.
    // The next registration attempt reports the recovery error if it persists.
  }
}

export function createOtherDirectionRequests(game: string, asset: string, id: string) {
  const spec = ownedSpec(directory(game, asset, id), asset, id)
  if (!spec.otherDirections || spec.of) return []
  const character = getCharacter(game, asset)
  const layout = character?.directions
  if (!layout || spec.direction !== layout.base) return []
  return layout.drawn.filter(direction => direction !== layout.base).map(direction => ({ direction,
    result: createAnimation(game, asset, {
      motion: spec.motion, direction, sourceMotion: spec.sourceMotion, sourceFrame: 0, frameCount: spec.frameCount,
      durationMs: spec.durationMs, loop: spec.loop, purpose: spec.purpose, brief: spec.brief,
      style: spec.style, styleHint: spec.styleHint, hand: spec.hand, route: 'sheet'
    })
  }))
}

function installAnimation(game: string, asset: string, view: AnimationView, dir: string, destination: string): AnimationResult {
  const info = getCharacter(game, asset)!
  const file = join(destination, 'asset.json')
  const before = existsSync(file) ? readFileSync(file) : null
  const raw: unknown = before ? JSON.parse(before.toString('utf8')) : { version: 1, motions: {} }
  if (!isRecord(raw) || raw.version !== 1 || !isRecord(raw.motions) || readAssetLayout(destination).issue) throw new Error('asset.json을 먼저 복구해 주세요.')
  const motions = { ...raw.motions }
  // Existing PNGs without layout retain their current whole-image interpretation.
  for (const motion of info.motions) {
    if (motions[motion.name]) continue
    motions[motion.name] = { frameWidth: motion.sheet.frameWidth, frameHeight: motion.sheet.frameHeight, frameCount: motion.sheet.frameCount }
  }
  const sealed = json(join(dir, 'result.json'))
  if (!isRecord(sealed)) throw new Error('검토 기록을 읽을 수 없습니다.')
  const { frameWidth, frameHeight, frameCount, loop, of, direction } = view.spec
  if (of && (!info.directions || !isDirectionId(direction) || direction === info.directions.base ||
      !info.directions.drawn.includes(direction) || !info.motions.some(m => m.name === of && !m.of) ||
      info.motions.some(m => m.of === of && m.dir === direction))) {
    throw new Error('기준 동작 또는 방향 정보가 바뀌었습니다. 등록된 동작을 확인해 주세요.')
  }
  const hand = view.spec.hand ? reviewedHand(dir, sealed.handSha256, frameCount, frameWidth, frameHeight) : undefined
  motions[view.spec.motion] = { frameWidth, frameHeight, frameCount, durations: view.durations, loop, ...(of ? { of, dir: direction } : {}), ...(hand ? { hand } : {}) }
  const manifest = registrationJsonBytes({ ...raw, motions })
  const sheet = readFileSync(join(dir, 'sheet.png'))
  const draft = readFileSync(join(dir, 'draft.aseprite'))
  const requestHash = hash(readFileSync(join(dir, 'request.json')))
  const pngHash = hash(sheet)
  const aseHash = hash(draft)
  if (pngHash !== sealed.pngSha256 || aseHash !== sealed.asepriteSha256 || requestHash !== sealed.requestSha256) {
    throw new Error('등록하는 동안 작업 파일이 바뀌었습니다. 다시 검토해 주세요.')
  }
  commitAnimationPublication(destination, dir, before && hash(before), {
    id: view.spec.id, motion: view.spec.motion, at: new Date().toISOString(), requestHash,
    manifestHash: hash(manifest), pngHash, aseHash
  }, manifest, sheet, draft)
  return { ok: true, id: view.spec.id }
}

/**
 * The same animation as request `id` (2026-11-24 user: 최종 애니메이션을 등록하면 나머지는 지움): the asset's other
 * requests for the same motion name. The asset holds each motion name once, so once one is registered the others can
 * never be. Requests whose request.json cannot be read are left alone.
 */
export function sameMotionRequests(game: string, asset: string, id: string) {
  const motion = ownedSpec(directory(game, asset, id), asset, id).motion.toLowerCase()
  const folder = root(game, asset)
  return requestIds(folder).filter((other) => other !== id).flatMap((other) => {
    const dir = join(folder, other)
    try {
      if (ownedSpec(dir, asset, other).motion.toLowerCase() !== motion || hasUnreviewedSave(game, dir)) return []
      const draft = draftIdentity(game, dir)
      const unchanged = () => {
        try {
          return ownedSpec(directory(game, asset, other), asset, other).motion.toLowerCase() === motion &&
            draftIdentity(game, dir) === draft && !hasUnreviewedSave(game, dir)
        } catch { return false }
      }
      return [{ id: other, dir, unchanged }]
    } catch { return [] }
  })
}

function draftIdentity(game: string, dir: string): string | null {
  const path = join(dir, 'draft.aseprite')
  const stat = lstatSync(path, { bigint: true, throwIfNoEntry: false })
  if (!stat) return null
  if (!stat.isFile() || !assetFile(game, path)) throw new Error('일반 작업 파일만 비교할 수 있습니다.')
  return `${stat.dev}:${stat.ino}:${stat.mtimeNs}:${stat.ctimeNs}:${hash(readFileSync(path))}`
}

export function animationWorkFile(game: string, asset: string, id: string): string {
  const dir = directory(game, asset, id)
  const spec = specAt(dir)
  if (spec.asset !== asset || spec.id !== id) throw new Error('요청 소유자가 다릅니다.')
  const file = assetFile(game, join(dir, 'draft.aseprite'))
  if (!file || !lstatSync(file).isFile()) throw new Error('아직 Aseprite 작업 파일이 없습니다.')
  return file
}
