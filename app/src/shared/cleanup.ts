/**
 * 정리 (2026-11-24): folders the agents' work left that nothing reads again, for the user to look over and send to the
 * trash. Requests and steps an agent is working on are not listed.
 */
export type CleanupGroup = 'animation' | 'attempt' | 'checking' | 'bridge'

export interface CleanupItem {
  /** The folder relative to the game, or `bridge:<job>,<job>…` for the finished Aseprite jobs shown together. */
  id: string
  group: CleanupGroup
  title: string
  /** Why nothing reads it again, or what it is still good for when not suggested. */
  reason: string
  bytes: number
  files: number
  /** Ticked when the page opens: nothing reads it again. */
  suggested: boolean
  /** When it was made (ISO), null for the bridge jobs together. */
  at: string | null
  /** The folder to show in Finder, relative to the game. */
  reveal: string
}

export interface CleanupView { items: CleanupItem[] }

/** What the page sends to the trash: an item and the kind it was listed in when ticked (T7 re-review P2-1). */
export interface CleanupPick { id: string; group: CleanupGroup }

export type CleanupResult = { ok: true; trashed: number; bytes: number; skipped: number } | { ok: false; message: string }

export const CLEANUP_GROUPS: readonly { id: CleanupGroup; label: string; note: string }[] = [
  { id: 'animation', label: '애니메이션 요청', note: '같은 동작을 이미 게임에 넣었거나, 다시 요청해서 새 요청으로 바뀐 요청입니다. 동작을 게임에 넣으면 같은 동작의 다른 요청은 앱이 바로 휴지통으로 옮깁니다.' },
  { id: 'attempt', label: '에셋 만들기 지난 시도', note: '확정한 단계를 다시 요청할 때 옮겨 둔 지난 시도입니다. 다시 쓰이지 않아 미리 골라 두었습니다.' },
  { id: 'checking', label: '확인 중인 단계의 지난 시도', note: '아직 확정하지 않은 단계의 지난 시도입니다. 지금 것과 비교하는 근거라 미리 고르지 않습니다.' },
  { id: 'bridge', label: 'Aseprite 연결 작업', note: '에이전트가 Aseprite 저장을 부탁할 때 생긴 폴더입니다. 앱이 성공한 것은 10분, 실패한 것은 7일 뒤 스스로 지웁니다.' }
]

const BRIDGE_PREFIX = 'bridge:'
/** The finished Aseprite jobs shown together: their id names each job folder, so a later one is not taken with them. */
export const bridgeId = (jobs: readonly string[]): string => BRIDGE_PREFIX + [...jobs].sort().join(',')
/** The job folders a bridge id names (none for another item). */
export const bridgeFolders = (id: string): string[] => id.startsWith(BRIDGE_PREFIX) ? id.slice(BRIDGE_PREFIX.length).split(',').filter(Boolean) : []

/** The day of an ISO time in the user's own time zone (G-081: not the UTC day). */
export function localDay(iso: string): string {
  const at = new Date(iso)
  if (Number.isNaN(at.getTime())) return ''
  const two = (n: number): string => String(n).padStart(2, '0')
  return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)}KB`
  return `${(bytes / 1024 / 1024).toFixed(1)}MB`
}
