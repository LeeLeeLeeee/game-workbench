import type { SpriteSheet } from './types'

export const ANIMATION_PRESETS = [
  { id: 'idle', label: '대기', frames: 6, ms: 160, loop: true, plan: '몸통의 작은 호흡과 장비의 후행 움직임. 발은 같은 자리에 두고 마지막에서 처음으로 자연스럽게 연결.' },
  { id: 'walk', label: '걷기', frames: 8, ms: 100, loop: true, plan: '제자리 보행. 접지 → 내려감 → 교차 → 올라감을 양발에 배분. 접지한 발의 미끄러짐과 몸통 떨림 확인.' },
  { id: 'attack', label: '공격', frames: 8, ms: 90, loop: false, plan: '예비 동작 → 타격 → 회수. 타격 직전은 짧게, 타격 자세는 읽히게 유지. 무기와 잡은 손을 연결하고 시작 자세로 회수.' },
  { id: 'dash', label: '돌진', frames: 6, ms: 70, loop: false, plan: '준비 → 강한 밀기 → 돌진 → 제동. 이동은 게임 코드가 담당하는 제자리 동작. 몸통 기울기와 힘의 방향을 읽히게.' },
  { id: 'die', label: '쓰러짐', frames: 8, ms: 130, loop: false, plan: '충격 → 균형 상실 → 쓰러짐 → 정지. 마지막 자세를 유지하며 처음으로 되돌아가지 않음.' },
  { id: 'hurt', label: '피격', frames: 4, ms: 100, loop: false, plan: '충격 → 움츠림 → 회복. 얼굴과 장비를 유지하고 짧고 분명한 실루엣 변화.' },
  { id: 'run', label: '달리기', frames: 8, ms: 80, loop: true, plan: '제자리 달리기. 접지와 공중 구간을 구분하고 팔·장비의 후행 움직임. 마지막에서 처음으로 연결.' }
] as const

export interface AnimationRequest {
  motion: string
  sourceMotion: string
  sourceFrame: number
  frameCount: number
  durationMs: number
  loop: boolean
  direction: string
  brief: string
  route: 'sheet' | 'gif' // Keep legacy GIF requests readable; new requests use sheet.
}

export interface AnimationSpec extends AnimationRequest {
  version: 1
  id: string
  asset: string
  createdAt: string
  parent: string | null
  source: { file: string; sha256: string; layout: string; palette: string[]; paletteSha256: string }
  frameWidth: number
  frameHeight: number
}

export interface AnimationView {
  spec: AnimationSpec
  dir: string
  state: 'requested' | 'working' | 'review' | 'failed' | 'published'
  label: string
  message: string
  stale: boolean
  reference: SpriteSheet
  sheet: SpriteSheet | null
  durations: number[]
  checks: string[]
  review: string
  canPublish: boolean
  commands: { codex: string; claude: string; prompt: string }
}

export type AnimationResult = { ok: true; id: string } | { ok: false; message: string }
