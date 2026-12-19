import { useState, type ReactNode } from 'react'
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

/** 「저장한 방」: the working file, the numbered versions, and the comparison with the newest one. */
export function RoomSavedPanel({ versions, current, changes, saveState, disabled, disabledReason, comparing, onSave, onCompare }: {
  versions: RoomVersions
  /** The version the working room still is, if any. */
  current: RoomVersionEntry | undefined
  changes: number
  saveState: string
  disabled: boolean
  /** Why editing is held right now (saving, a conflict to settle), shown beside the buttons it turns off. */
  disabledReason?: string
  comparing: boolean
  onSave: () => void
  onCompare: () => void
}) {
  const newest = versions.versions.at(0)
  const work = current ? `${current.version}판과 같음` : newest ? `${newest.version}판 뒤로 ${changes}건 고침` : '아직 판으로 저장하지 않음'
  const saveReason = disabled ? disabledReason : current ? '저장할 변경 없음' : undefined
  const compareReason = comparing || !newest ? undefined
    : !versions.latest ? `${newest.version}판 읽기 실패` : current ? `${current.version}판과 같음` : undefined
  return <section className="room-card room-saved" aria-label="저장한 방">
    <h2>저장한 방</h2>
    <div className="room-saved-work">
      <div>
        {/* W96 clip: the save state sits on the title line, so each line stays one line in the fixed card. */}
        <span><strong>작업 파일</strong> · {saveState}</span>
        <span title={work}>{work}</span>
        {saveReason && <span className="room-reason" title={saveReason}>{saveReason}</span>}
      </div>
      <Button disabled={disabled || !!current} onClick={onSave}>판으로 저장</Button>
    </div>
    <ul className="room-saved-list" role="list">
      {versions.versions.map((entry) => <li key={entry.version}>
        <div>
          <strong>{entry.version}판</strong> <span>{roomVersionDate(entry.savedAt)}</span>
          {versions.inGame === entry.version && <span className="room-chip">게임에 들어 있음</span>}
        </div>
        <span className="room-saved-check" title={roomCheckSummary(entry.check)}>{roomCheckSummary(entry.check)}</span>
      </li>)}
      {!newest && <li><span>저장한 판 없음</span></li>}
    </ul>
    <div className="room-saved-row">
      <Button disabled={!newest || !versions.latest || (!!current && !comparing)} aria-pressed={comparing} onClick={onCompare}>
        {comparing ? '견주기 닫기' : newest ? `${newest.version}판과 견주기` : '판과 견주기'}
      </Button>
      {compareReason && <span className="room-reason" title={compareReason}>{compareReason}</span>}
    </div>
  </section>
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
export function RoomGodotRow({ versions, current, changes, stale, working, disabled, disabledReason, problem, alerts, playerStartAlert, publish, approvalPending, publishNote, startRoom, onTry, onMark }: {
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
  playerStartAlert?: ReactNode
  publish?: RoomPublishAction
  approvalPending: boolean
  /** Shown in place of the button when no version waits to go in. */
  publishNote: string
  /** W60d: 「게임 시작 방으로 정하기」 and its note, beside putting the room in the game. */
  startRoom?: ReactNode
  onTry: () => void
  onMark: (mark: RoomCheckMark) => void
}) {
  const [memo, setMemo] = useState<string | null>(null)
  const check = current?.check
  const tried = check?.tried
  const chip = working ? '여는 중' : tried ? tried.result === 'ok' ? '문제 없음' : '문제 있음' : check?.sceneOpenedAt ? '장면만 열었음' : '확인 전'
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
    <div className="room-godot-title">
      <h2>Godot에서 해 보기</h2>
      <span className="room-chip" data-warn={tried?.result === 'problem' || undefined}>{chip}</span>
    </div>
    <div className="room-godot-status">
      <p className="room-godot-headline" role="status" title={headline}>{headline}</p>
      <div className="room-godot-line">{alerts}</div>
      {playerStartAlert}
      {problem && <p className="room-godot-line" role="alert"><span className="room-chip" data-warn>문제</span> {problem}</p>}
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
      <Button variant={!approvalPending && !publishFirst ? 'primary' : undefined} disabled={disabled || !!working} onClick={onTry}>
        Godot에서 해 보기
      </Button>
      {publish ? <>
        <Button variant={!approvalPending && publishFirst ? 'primary' : undefined} disabled={disabled || !!working || publish.disabled}
          aria-describedby={publish.describedBy} onClick={publish.onClick}>{publish.label}</Button>
        {(publish.reason || (disabled && disabledReason)) && <p className="room-reason">{publish.reason || disabledReason}</p>}
      </> : <p className="room-reason">{disabled && disabledReason ? disabledReason : publishNote}</p>}
      {startRoom}
    </div>
  </section>
}
