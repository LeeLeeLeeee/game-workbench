/**
 * Gym experiments (docs/design/gym-workbench/effect-skill-assets-implementation.md, claude-gym-authoring-request.md).
 * request → agent work (tools/gym/gym.py) → review in the app → feedback → new attempt → user adoption.
 * App-owned: experiment.json (verdicts, feedback, adoption) and each attempt's request/input. Agent-owned: agent.json,
 * result.json inside one attempt folder. Pure helpers only.
 */
import playRules from './rules/playRules.json'
import { canonical, parseEffect, parseSkill, preserveSkillSounds, PLAY_ID, sameValue, skillEffectIds, type EffectFile, type PlayBundle } from './playAssets'
import type { GymFailure, WiringCheck, WiringInput, WiringStart } from './contracts/gym'
import type { CombatScene } from './combat'

export type ExperimentKind = 'staging' | 'logic' | 'wiring'
export const KIND_LABEL: Record<ExperimentKind, string> = { staging: '연출', logic: '로직', wiring: '전투 잇기' }

export interface ExperimentRequest {
  /** 원하는 느낌 / 결과. */
  want: string
  /** 현재 문제. */
  problem: string
  /** 유지할 부분. */
  keep: string
}

/** Feedback tied to a moment of the replay (frame/time/phase), or general when those are null. */
export interface ExperimentNote {
  id: string
  text: string
  at: string
  frame: number | null
  timeMs: number | null
  phase: string | null
  /** Who wrote it: the user in the app (default) or an AI through Workbench MCP. */
  source?: 'user' | 'agent'
}

export interface ActorRef { name: string; motion: string; facesLeft: boolean }
export interface FileRef { path: string; sha256: string }

/** What a staging attempt replays besides the bundle: the same target, scene and seed for every attempt. */
export interface StagingConditions { target: ActorRef; attackerFacesLeft: boolean; scene: 'hit' | 'miss'; seed: number; combat?: CombatScene }

export interface StagingStart { bundle: PlayBundle; conditions: StagingConditions; files: FileRef[] }
export interface LogicStart { scene: string; files: FileRef[]; bug?: { id: string; input: string | null } }

export interface AttemptRecord {
  id: string
  n: number
  createdAt: string
  /** Attempt this one revises (its result and feedback were handed over); null for the first. */
  from: string | null
  /** First line of 원하는 느낌, for the attempt list. */
  summary: string
  /** User marked the result unusable (kept with the reason). */
  rejected: { reason: string; at: string } | null
  feedback: ExperimentNote[]
}

export interface ExperimentFile {
  version: 1
  id: string
  name: string
  kind: ExperimentKind
  /** Skill id (staging) or gym scene name (logic) the experiment is about; label for display. */
  target: { skill: string | null; scene: string | null; label: string }
  archived: boolean
  createdAt: string
  updatedAt: string
  start: { staging: StagingStart | null; logic: LogicStart | null; wiring?: WiringStart }
  /** Attempt the user adopted; history keeps every adoption. */
  adopted: string | null
  adoptions: { attempt: string; at: string }[]
  /** A free-lab local save this was imported from (the local entry is left untouched). */
  importedFrom: { local: string; savedAt: string } | null
  attempts: AttemptRecord[]
}

/** attempts/<aN>/input.json, fixed when the request is saved. */
export interface AttemptInput {
  version: 1
  experiment: string
  attempt: string
  kind: ExperimentKind
  request: ExperimentRequest
  /** ExperimentNote of the attempt being revised. */
  feedback: ExperimentNote[]
  base: string | null
  staging: StagingStart | null
  logic: (LogicStart & { run?: GymFailure }) | null
  wiring?: WiringInput
  /** sha256 of canonical(input without inputHash). Results must carry the same hash. */
  inputHash: string
}

/** attempts/<aN>/agent.json — written only by tools/gym/gym.py. */
export interface AgentStatus { version: 1; experiment: string; attempt: string; inputHash: string; status: 'working' | 'failed' | 'done'; reason: string; at: string }

/** attempts/<aN>/result.json — written only by tools/gym/gym.py. */
export interface AttemptResult {
  version: 1
  experiment: string
  attempt: string
  inputHash: string
  summary: string
  /** Changes by moment: 1-based frame or null for the whole attempt. */
  changes: { frame: number | null; text: string }[]
  /** Staging: the proposed skill + effect definitions. */
  bundle: PlayBundle | null
  /** Staging: images the bundle draws, with hashes at result time. Logic: files the agent changed. */
  files: FileRef[]
  /** Wiring: game-relative .tscn path selected by the agent. */
  scene?: string
  savedAt: string
}

/**
 * The skill values a proposal was made against, to merge it with the skill as it is now: the input of the first
 * attempt in its chain of unconfirmed proposals (다시 요청 on 결과 1 builds on it, and 결과 1 was never written to the
 * skill), or the confirmed result that chain started from. `fromStart`: the chain began at the experiment's start.
 */
export function proposalBase(experiment: ExperimentFile, inputOf: (attempt: string) => PlayBundle | null, attempt: string): { bundle: PlayBundle | null; fromStart: boolean } {
  const adopted = new Set(experiment.adoptions.map((entry) => entry.attempt))
  let id = attempt
  for (let step = 0; step < experiment.attempts.length; step++) {
    const from = experiment.attempts.find((record) => record.id === id)?.from ?? null
    if (from === null) return { bundle: inputOf(id) ?? experiment.start.staging?.bundle ?? null, fromStart: true }
    if (adopted.has(from)) break
    id = from
  }
  return { bundle: inputOf(id) ?? experiment.start.staging?.bundle ?? null, fromStart: false }
}

export type AttemptState = 'waiting' | 'working' | 'failed' | 'review' | 'invalid' | 'rejected' | 'adopted'
/** 내 차례 · 작업 중 · 멈춤 · 완료, with which kind after a dot (2026-11-14); 채택 is now 확정. */
export const ATTEMPT_LABEL: Record<AttemptState, string> = {
  waiting: '아직 실행 안 함', working: '작업 중', failed: '멈춤 · 에이전트 실패', review: '내 차례', invalid: '멈춤 · 결과 오류', rejected: '완료 · 쓰지 않음', adopted: '완료 · 확정'
}

export type ExperimentState = 'draft' | AttemptState
export const EXPERIMENT_LABEL: Record<ExperimentState, string> = { draft: '요청 작성 중', ...ATTEMPT_LABEL }

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

export const EXPERIMENT_ID = PLAY_ID
export const ATTEMPT_ID = new RegExp(playRules.attemptPattern)

export function validWiringScene(value: unknown): value is string {
  return typeof value === 'string' && value.endsWith('.tscn') && !/[:\\]/.test(value)
    && value.split('/').every((part) => part && part !== '.' && part !== '..')
}

/** Agent status/result of one attempt as the app reads it: wrong experiment, attempt or input = not this attempt's. */
export function checkResult(input: AttemptInput, value: unknown): { result: AttemptResult } | { problem: string } {
  if (!isRecord(value) || value.version !== 1) return { problem: 'result.json 형식(version 1)이 아닙니다.' }
  if (value.experiment !== input.experiment || value.attempt !== input.attempt) return { problem: `다른 실험/시도(${String(value.experiment)}/${String(value.attempt)})의 결과라 이 시도에 붙이지 않았습니다.` }
  if (value.inputHash !== input.inputHash) return { problem: '이 시도의 입력과 다른 입력으로 만든 결과입니다. 새 시도에서 다시 작업하세요.' }
  if (typeof value.summary !== 'string' || !value.summary.trim()) return { problem: '결과 요약이 없습니다.' }
  const changes = Array.isArray(value.changes) ? value.changes.flatMap((item) => isRecord(item) && typeof item.text === 'string'
    ? [{ frame: typeof item.frame === 'number' && Number.isInteger(item.frame) && item.frame > 0 ? item.frame : null, text: item.text }] : []) : []
  const files = Array.isArray(value.files) ? value.files.flatMap((item) => isRecord(item) && typeof item.path === 'string' && typeof item.sha256 === 'string' ? [{ path: item.path, sha256: item.sha256 }] : []) : []
  let bundle: PlayBundle | null = null
  if (input.kind === 'staging') {
    const parsed = parseBundle(value.bundle)
    if ('problem' in parsed) return { problem: `결과 묶음을 읽을 수 없습니다: ${parsed.problem}` }
    bundle = parsed.bundle
    if (input.staging) {
      bundle.skill = preserveSkillSounds(bundle.skill, input.staging.bundle.skill)
      const changed = changedEffects(input.staging.bundle.effects, bundle.effects)
      if (changed) return { problem: changed }
    }
  }
  const scene = input.kind === 'wiring' ? value.scene : undefined
  if (input.kind === 'wiring' && (!validWiringScene(scene) || typeof value.savedAt !== 'string' || !Number.isFinite(Date.parse(value.savedAt)))) {
    return { problem: '결과에 게임 폴더 기준 전투 장면 경로(.tscn)와 저장 시간이 필요합니다.' }
  }
  return { result: { version: 1, experiment: input.experiment, attempt: input.attempt, inputHash: input.inputHash, summary: value.summary, changes, bundle, files,
    ...(typeof scene === 'string' ? { scene } : {}), savedAt: typeof value.savedAt === 'string' ? value.savedAt : '' } }
}

/**
 * Staging experiments change skill values only (M35c): every effect of a result is the one its attempt started with.
 * Effects are made and changed in aixel. Returns why a result is refused, or null.
 */
export function changedEffects(start: readonly EffectFile[], result: readonly EffectFile[]): string | null {
  const changed = result.filter((effect) => {
    const before = start.find((item) => item.id === effect.id)
    return !before || !sameValue(before, effect)
  }).map((effect) => effect.id)
  return changed.length ? `실험에서는 이펙트 정의를 바꾸지 않습니다. 시작 입력과 다른 이펙트: ${changed.join(', ')}. 이펙트는 aixel에서 고칩니다.` : null
}

export function parseBundle(value: unknown): { bundle: PlayBundle } | { problem: string } {
  if (!isRecord(value)) return { problem: 'skill·effects 묶음이 아닙니다' }
  const skill = parseSkill(value.skill)
  if (!skill.ok) return { problem: skill.problems.join(' · ') }
  const effects = Array.isArray(value.effects) ? value.effects.map(parseEffect) : []
  const bad = effects.find((item) => !item.ok)
  if (bad && !bad.ok) return { problem: bad.problems.join(' · ') }
  const list = effects.flatMap((item) => item.ok ? [item.value] : [])
  const missing = skillEffectIds(skill.value).filter((id) => !list.some((effect) => effect.id === id))
  if (missing.length) return { problem: `묶음에 없는 이펙트를 참조합니다: ${[...new Set(missing)].join(', ')}` }
  return { bundle: { skill: skill.value, effects: list } }
}

export function attemptState(experiment: ExperimentFile, record: AttemptRecord, agent: AgentStatus | null, result: AttemptResult | null, resultProblem: string | null): AttemptState {
  if (experiment.adopted === record.id) return 'adopted'
  if (record.rejected) return 'rejected'
  if (resultProblem) return 'invalid'
  if (result) return 'review'
  if (agent?.status === 'failed') return 'failed'
  if (agent?.status === 'working') return 'working'
  return 'waiting'
}

/**
 * Adoption is the user's: the attempt needs a valid result, unchanged inputs (staging images) and, for logic, a real
 * Godot run after the result. Returns why it cannot be adopted, or null.
 */
export function adoptBlock(kind: ExperimentKind, result: AttemptResult | null, resultProblem: string | null, changedFiles: string[], runsAfter: number, wiring?: WiringCheck | null): string | null {
  if (resultProblem) return resultProblem
  if (!result) return '에이전트 결과가 아직 없습니다. 결과가 저장된 뒤 재생해 보고 확정하세요.'
  if (kind === 'staging' && changedFiles.length) return `이 결과를 만든 뒤 그림이 바뀌었습니다: ${changedFiles.join(', ')}. 지금 그림으로 다시 요청하세요.`
  if (kind === 'wiring' && (!wiring?.passed || wiring.scene !== result.scene || Date.parse(wiring.at) < Date.parse(result.savedAt))) {
    return `자동 검사를 통과하지 않았습니다: ${wiring?.passed ? '결과가 바뀌었습니다. 다시 검사하세요.' : wiring?.detail ?? '검사 기록이 없습니다.'}`
  }
  if (kind === 'logic' && runsAfter === 0) return '결과 저장 뒤 실제 Godot 검사 기록이 없습니다. 로직 검사에서 실행한 뒤 확정하세요.'
  return null
}

export function experimentState(states: AttemptState[]): ExperimentState {
  return states.length === 0 ? 'draft' : states[states.length - 1]
}

/** Hash input excluding the hash field (callers compute sha256 of this string). */
export function inputHashSource(input: Omit<AttemptInput, 'inputHash'>): string {
  return canonical(input)
}

export function parseExperiment(value: unknown): { experiment: ExperimentFile } | { problem: string } {
  if (!isRecord(value) || value.version !== 1) return { problem: 'experiment.json 형식(version 1)이 아닙니다.' }
  if (typeof value.id !== 'string' || !EXPERIMENT_ID.test(value.id)) return { problem: 'id가 올바르지 않습니다.' }
  if (typeof value.name !== 'string' || !value.name.trim()) return { problem: '이름이 없습니다.' }
  if (value.kind !== 'staging' && value.kind !== 'logic' && value.kind !== 'wiring') return { problem: '실험 종류를 읽을 수 없습니다.' }
  if (!Array.isArray(value.attempts) || !isRecord(value.target) || !isRecord(value.start)) return { problem: '시도·대상 정보가 없습니다.' }
  if (value.kind === 'wiring') {
    const wiring = value.start.wiring
    if (!isRecord(wiring) || typeof wiring.skill !== 'string' || (wiring.scene !== null && !validWiringScene(wiring.scene))) return { problem: '전투 잇기의 시작 조건이 없습니다.' }
  }
  // Structure was written by the app; the checks above guard against hand edits that would break the screens.
  return { experiment: value as unknown as ExperimentFile }
}

export function attemptSummary(request: ExperimentRequest): string {
  const line = (request.want || request.problem).split('\n')[0].trim()
  return line.length > 60 ? `${line.slice(0, 59)}…` : line
}
