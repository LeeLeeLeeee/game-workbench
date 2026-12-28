import { useState, type ReactNode } from 'react'
import type { RoomActorImage } from '../../../shared/maker/room'
import type { RoomPlayCheck } from '../../../shared/maker/roomChecks'
import { ROOM_TRY_NOTE_MAX, type RoomCheckMark, type RoomVersionEntry, type RoomVersions } from '../../../shared/maker/roomVersions'
import { Button } from '../../ui'

export function roomVersionDate(iso: string, now = new Date()): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  if (date.toDateString() !== now.toDateString()) return `${date.getMonth() + 1}월 ${date.getDate()}일`
  return `오늘 ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

const triedText = (check: RoomPlayCheck | undefined): string =>
  !check?.tried ? '' : check.tried.result === 'ok' ? '문제 없음' : `문제 있음${check.tried.note ? ` · ${check.tried.note}` : ''}`

/** 「장면 열었음 · 직접 해 봄 · 문제 없음」: the two records of one version, kept apart. */
export function roomCheckSummary(check: RoomPlayCheck | undefined): string {
  const opened = check?.sceneOpenedAt ? '장면 열었음' : '장면 안 열어 봄'
  return `${opened} · ${check?.tried ? `직접 해 봄 · ${triedText(check)}` : '직접 해 본 기록 없음'}`
}

export function RoomSavedPanel({ versions }: { versions: RoomVersions }) {
  return <section className="room-card room-saved" aria-label="저장한 방">
    <h2>저장한 방</h2>
    <ul className="room-saved-list" role="list">
      {versions.versions.map((entry) => <li key={entry.version}>
        <div>
          <strong>{entry.version}판</strong> <span>{roomVersionDate(entry.savedAt)}</span>
          {versions.inGame === entry.version && <span className="room-chip">게임에 들어 있음</span>}
        </div>
        <span className="room-saved-check" title={roomCheckSummary(entry.check)}>{roomCheckSummary(entry.check)}</span>
      </li>)}
      {!versions.versions.length && <li><span>저장한 판 없음</span></li>}
    </ul>
  </section>
}

export function newlyImportedActor(actor: RoomActorImage | undefined, savedAt?: string, acknowledgedAt?: string) {
  const source = actor?.aixel
  return source && source.importedAt !== acknowledgedAt && savedAt && Date.parse(source.importedAt) > Date.parse(savedAt) ? source : undefined
}

/** One key for each character the import notice names. */
export function newImportKeys(actors: Record<string, RoomActorImage>, placed: readonly string[], savedAt: string | undefined, acknowledged: Record<string, string>) {
  return [...new Set(placed)].flatMap(name => {
    const source = newlyImportedActor(Object.hasOwn(actors, name) ? actors[name] : undefined, savedAt, acknowledged[name])
    return source ? [`${name} ${source.importedAt}`] : []
  })
}

export function RoomImportNotices({ actors, placed, savedAt, acknowledged, onAcknowledge }: {
  actors: Record<string, RoomActorImage>; placed: readonly string[]; savedAt?: string
  acknowledged: Record<string, string>; onAcknowledge: (asset: string, importedAt: string) => void
}) {
  const lines = [...new Set(placed)].flatMap(name => {
    const actor = Object.hasOwn(actors, name) ? actors[name] : undefined
    const source = newlyImportedActor(actor, savedAt, acknowledged[name])
    return source ? [<div key={name}>
      <span>{actor?.displayName || name} 새로 가져옴 · aixel {source.exportVersion}번째 묶음 · {source.gameConnection}</span>{' '}
      <button type="button" onClick={() => onAcknowledge(name, source.importedAt)}>확인</button>
    </div>] : []
  })
  if (lines.length < 2) return lines[0] ?? null
  return <details><summary>캐릭터 {lines.length}개 새로 가져옴</summary>{lines}</details>
}

export interface RoomPublishAction {
  label: string
  disabled: boolean
  /** Why the button is off, shown beside it. */
  reason?: string
  /** Ids of the notes that explain the button, for screen readers. */
  describedBy?: string
  onClick: () => void
}

/** The 「Godot에서 해 보기」 row under the room. */
export function RoomGodotRow({ versions, current, changes, stale, working, disabled, disabledReason, problem, alerts, alertKeys, playerStartAlert, publish, approvalPending, publishNote, startRoom, onMark }: {
  versions: RoomVersions
  current: RoomVersionEntry | undefined
  changes: number
  /** The current version's scene was made from other materials or another add-on. */
  stale?: boolean
  /** 「장면 만드는 중」, 「Godot을 여는 중…」, or empty. */
  working: string
  disabled: boolean
  /** Why the buttons are off while `disabled`. */
  disabledReason?: string
  problem?: string
  alerts: ReactNode
  /** One for each alert in the row, so a narrow window can say how many came since it was last opened. */
  alertKeys: readonly string[]
  playerStartAlert?: ReactNode
  publish?: RoomPublishAction
  approvalPending: boolean
  /** Shown in place of the button when no version waits to go in. */
  publishNote: string
  /** 「게임 시작 방으로 정하기」 and its note, beside putting the room in the game. */
  startRoom?: ReactNode
  onMark: (mark: RoomCheckMark) => void
}) {
  const [showAlerts, setShowAlerts] = useState(false)
  const [seen, setSeen] = useState<readonly string[]>([])
  const nowSeen = showAlerts ? alertKeys : seen.filter((key) => alertKeys.includes(key)) // One that comes back is new again.
  if (nowSeen.length !== seen.length || nowSeen.some((key, i) => key !== seen[i])) setSeen(nowSeen)
  const unseen = alertKeys.length - nowSeen.length
  const [memo, setMemo] = useState<string | null>(null)
  const check = current?.check
  const tried = check?.tried
  // Trying an unsaved room saves it as the next version first: the one consequence the button name does not say.
  const headline = working ? `${working}`
    : !current ? `확인 전${versions.versions.length ? ` · 변경 ${changes}건` : ''} · 열면 ${versions.next}판으로 저장`
      : stale ? `저장한 방 ${current.version}판 · 재료나 애드온이 바뀜 · 다시 해 보기`
      : tried ? `저장한 방 ${current.version}판 · 직접 해 봄 · ${triedText(check)}`
        : check?.sceneOpenedAt ? `저장한 방 ${current.version}판 · 장면만 열었음 · 결과 남기기 전`
          : `저장한 방 ${current.version}판 · 확인 전`
  const publishFirst = tried?.result === 'ok' && publish && !publish.disabled
  const canMark = !!current && !!check?.sceneOpenedAt && !working
  return <section className="room-godot" aria-label="Godot에서 해 보기">
    <div className="room-godot-status">
      <p className="room-godot-headline" role="status" title={headline}>{headline}</p>
      <Button className="room-godot-toggle" aria-expanded={showAlerts} onClick={() => setShowAlerts(!showAlerts)}>
        {showAlerts ? '알림 닫기' : unseen ? `새 알림 ${unseen}` : '알림 보기'}
      </Button>
      <div className="room-godot-notes" data-open={showAlerts || undefined}>
        <div className="room-godot-line">{alerts}</div>
        {playerStartAlert}
        {problem && <p className="room-godot-line" role="alert"><span className="room-chip" data-warn>문제</span> {problem}</p>}
      </div>
      {canMark && memo === null && <p className="room-godot-line">
        <Button disabled={disabled} aria-pressed={tried?.result === 'ok'} onClick={() => onMark({ tried: 'ok' })}>문제 없음</Button>
        <Button disabled={disabled} aria-pressed={tried?.result === 'problem'} onClick={() => setMemo(tried?.result === 'problem' ? tried.note : '')}>문제 있음</Button>
      </p>}
      {canMark && memo !== null && <form className="room-godot-line" onSubmit={(event) => {
        event.preventDefault()
        if (!memo.trim()) return
        onMark({ tried: 'problem', note: memo })
        setMemo(null)
      }}>
        <input autoFocus aria-label="문제 메모" maxLength={ROOM_TRY_NOTE_MAX}
          value={memo} onChange={(event) => setMemo(event.target.value)} />
        <Button type="submit" disabled={disabled || !memo.trim()}>남기기</Button>
        <Button onClick={() => setMemo(null)}>취소</Button>
      </form>}
    </div>
    <div className="room-godot-actions">
      {publish ? <>
        <Button variant={!approvalPending && publishFirst ? 'primary' : undefined} disabled={disabled || !!working || publish.disabled}
          aria-describedby={publish.describedBy} onClick={publish.onClick}>{publish.label}</Button>
        {(publish.reason || (disabled && disabledReason)) && <p className="room-reason" title={publish.reason || disabledReason}>{publish.reason || disabledReason}</p>}
      </> : <p className="room-reason">{disabled && disabledReason ? disabledReason : publishNote}</p>}
      {startRoom}
    </div>
  </section>
}
