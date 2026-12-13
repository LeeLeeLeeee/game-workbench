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
  const saveReason = disabled ? disabledReason : current ? `${current.version}판과 같아 저장할 것이 없습니다` : undefined
  const compareReason = comparing ? undefined : !newest ? '판으로 저장하면 견줄 수 있습니다'
    : !versions.latest ? `${newest.version}판을 읽을 수 없습니다` : current ? `지금 방이 ${current.version}판과 같습니다` : undefined
  return <section className="room-card room-saved" aria-label="저장한 방">
    <h2>저장한 방 <small>판마다 저장해 둔 이 방의 모습</small></h2>
    <div className="room-saved-work">
      <div>
        <strong>작업 파일</strong>
        <span title={`${work} · ${saveState}`}>{work} · {saveState}</span>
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
      {!newest && <li><span>저장한 판이 없습니다. 누르면 {versions.next}판으로 저장합니다.</span></li>}
      {newest && !versions.latest && <li><span>{newest.version}판의 방 모습을 읽을 수 없어 견주지 못합니다.</span></li>}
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
  const chip = working ? '여는 중' : tried ? tried.result === 'ok' ? '문제 없음' : '문제 있음' : check?.sceneOpenedAt ? '장면만 열었음' : '아직 안 봄'
  const headline = working ? `${working}`
    : !current ? `${versions.versions.length ? `고친 ${changes}건은` : '이 방은'} 아직 Godot에서 안 봤습니다 · 누르면 ${versions.next}판으로 저장하고 엽니다`
      : stale ? `저장한 방 ${current.version}판 · 재료나 애드온이 바뀌어 장면이 옛것입니다 · 다시 해 보세요`
      : tried ? `저장한 방 ${current.version}판 · 직접 해 봄 · ${triedText(check)}`
        : check?.sceneOpenedAt ? `저장한 방 ${current.version}판 · 장면만 열었음 · 직접 해 본 결과를 남겨 주세요`
          : `저장한 방 ${current.version}판 · 아직 Godot에서 안 봤습니다`
  const last = versions.versions.find((entry) => entry.check?.tried && entry.version !== current?.version)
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
      {!problem && !canMark && <p className="room-godot-line room-reason">장면을 열면 직접 해 본 결과를 여기서 남깁니다</p>}
      {canMark && memo === null && <p className="room-godot-line">
        <Button disabled={disabled} aria-pressed={tried?.result === 'ok'} onClick={() => onMark({ tried: 'ok' })}>문제 없음으로 남기기</Button>
        <Button disabled={disabled} aria-pressed={tried?.result === 'problem'} onClick={() => setMemo(tried?.result === 'problem' ? tried.note : '')}>문제 있음으로 남기기</Button>
      </p>}
      {canMark && memo !== null && <form className="room-godot-line" onSubmit={(event) => {
        event.preventDefault()
        if (!memo.trim()) return
        onMark({ tried: 'problem', note: memo })
        setMemo(null)
      }}>
        <input autoFocus aria-label="무엇이 문제였는지 한 줄 메모" placeholder="무엇이 문제였나요? 한 줄로" maxLength={ROOM_TRY_NOTE_MAX}
          value={memo} onChange={(event) => setMemo(event.target.value)} />
        <Button type="submit" disabled={disabled || !memo.trim()}>남기기</Button>
        <Button onClick={() => setMemo(null)}>취소</Button>
      </form>}
      <p className="room-godot-line room-reason">{last?.check?.tried
        ? `지난번 마지막으로 직접 해 본 판은 ${last.version}판 · ${roomVersionDate(last.check.tried.at)} · ${triedText(last.check)}입니다.`
        : tried ? '다른 판에는 직접 해 본 기록이 없습니다.' : '직접 해 본 기록이 아직 없습니다.'}</p>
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
    <p className="room-reason room-godot-description">판으로 저장하면 작업을 기록합니다. Godot에서 해 보면 그 판을 검사할 수 있고, 게임에 넣으면 게임이 그 판을 씁니다.</p>
  </section>
}
