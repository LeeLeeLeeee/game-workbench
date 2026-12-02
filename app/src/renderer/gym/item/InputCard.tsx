// 입력 카드: the session's saved inputs, replay and bug memo starts, and the judgment row.
import type { RefObject } from 'react'
import type { GymItemView } from '../../../shared/types'
import { errorText } from '../../input'
import { Badge, Button, Card, Chip, Icon } from '../../ui'
import { InputTable } from '../InputTable'
import { JudgmentRow, type JudgmentState } from './judgment'

interface InputCardProps {
  gameId: string
  view: GymItemView
  /** 저장: the attempt being saved (null: none), and saving one. */
  saving: { attempt: number | null; onSave: (session: string, attempt: number) => void }
  /** The 판단 row inside the card; 로직 검사's frame (Logic-Scene, V4) has it in its 읽는 줄 instead. */
  judgment?: { state: JudgmentState; memoRef: RefObject<HTMLInputElement | null> }
  actions: {
    selectInput: (name: string) => void
    clearResult: () => void
    refresh: () => void
    onNotice: (message: string | null) => void
    onReplay: (inputName: string) => void
    onBug: (inputName: string) => void
  }
  /** The saved input shown open (null: none). */
  opened: { name: string | null; set: (name: string | null) => void }
  cardRef: RefObject<HTMLDivElement | null>
}

export function InputCard({ gameId, view, saving: savingGroup, judgment: judged, actions, opened: openedGroup, cardRef }: InputCardProps) {
  const { attempt: saving, onSave } = savingGroup
  const judgmentRow = judged ? <JudgmentRow judgment={judged.state} memoRef={judged.memoRef} /> : null
  const { selectInput, clearResult, refresh, onNotice, onReplay, onBug } = actions
  const { name: opened, set: setOpened } = openedGroup
  const { session, savedInputs } = view

  if (!view.usesInput) {
    return (
      <Card aria-label="입력">
        <h2 className="h-card">입력</h2>
        <p className="gym-muted">입력 없이 시작 배치에서 그대로 돌림</p>
        {session && judgmentRow && <div aria-hidden="true" className="divider" />}
        {session && judgmentRow}
      </Card>
    )
  }

  const remove = async (name: string): Promise<void> => {
    onNotice(null)
    try {
      const result = await window.wb.gymDeleteInput(gameId, view.name, name)
      if (!result.ok) {
        onNotice(result.message)
        return
      }
    } catch (error) {
      onNotice(errorText(error))
      return
    }
    if (name === opened) setOpened(null)
    clearResult()
    refresh()
  }

  return (
    <Card aria-label="입력">
      <div className="gym-card-head" ref={cardRef}>
        <h2 className="h-card">입력</h2>
      </div>

      <div className="gym-block">
        <div className="gym-count">
          <span className="eyebrow">저장한 입력</span>
          <Chip count={savedInputs.length} />
        </div>
        {savedInputs.length === 0 && <p className="gym-muted">없음</p>}
        {savedInputs.map((row) => (
          <div key={row.name} className="gym-block">
            <div className="gym-input-row" aria-current={(opened ? opened === row.name : row.latestRunId !== null && row.latestRunId === view.result?.runId) ? 'true' : undefined}>
              <button
                type="button"
                className="gym-input-select"
                aria-expanded={opened === row.name}
                onClick={() => {
                  setOpened(opened === row.name ? null : row.name)
                  if (opened !== row.name) selectInput(row.name)
                }}
              >
                <span className="gym-input-name">{row.name}</span>
                <span className="caption">{row.meta}</span>
                {row.repro === 'reproduced' && (
                  <span className="caption gym-repro">
                    <Icon name="check" size={14} />
                    재현됨
                  </span>
                )}
                {row.reproBadge && <Badge {...row.reproBadge} />}
                {row.mapBadge && <Badge {...row.mapBadge} />}
                {row.result && (
                  <span className="badge-group">
                    <Badge {...row.result} />
                    {row.resultDetail && <span className="caption">{row.resultDetail}</span>}
                  </span>
                )}
              </button>
              <span className="gym-row-actions">
                <Button onClick={() => onBug(row.name)}>버그 메모</Button>
                <Button icon={<Icon name="rewind" />} onClick={() => onReplay(row.name)}>
                  다시 보기
                </Button>
                <Button variant="icon" aria-label={`${row.name} 지우기`} icon={<Icon name="trash" size={18} />} onClick={() => void remove(row.name)} />
              </span>
            </div>
            {row.note && <p className="caption">{row.note}</p>}
          </div>
        ))}
        {opened && <InputTable key={opened} gameId={gameId} item={view.name} name={opened} onFork={(name) => {
          setOpened(name)
          selectInput(name)
          refresh()
        }} />}
      </div>

      <div aria-hidden="true" className="divider" />

      {!session && (
        <div className="gym-block">
          <div className="eyebrow">직접 해 본 시도</div>
          <p className="gym-muted">없음</p>
        </div>
      )}
      {session && (
        <div className="gym-block">
          <div className="eyebrow">{session.title}</div>
          <table className="gym-table">
            <thead>
              <tr>
                <th scope="col" style={{ width: 72 }}>
                  시도
                </th>
                <th scope="col" style={{ width: 96 }}>
                  길이
                </th>
                {session.hasJudge && <th scope="col">판정</th>}
                <th scope="col">저장</th>
              </tr>
            </thead>
            <tbody>
              {session.attempts.map((a) => (
                <tr key={a.n}>
                  <td>{a.n}</td>
                  <td style={{ color: 'var(--pearl)' }}>{a.length}</td>
                  {session.hasJudge && (
                    <td>
                      {a.judgeBadge && <Badge {...a.judgeBadge} />}
                      {!a.judgeBadge && a.judgeText && <span className="caption">{a.judgeText}</span>}
                    </td>
                  )}
                  <td>
                    {a.savedAs && (
                      <span className="caption">
                        저장함 → <span className="mono">{a.savedAs}</span>
                      </span>
                    )}
                    {!a.savedAs && (
                      <Button
                        // The 화면 머리 has the white 시도 N 저장 (Logic-Scene, V4); the row's stays outlined.
                        variant="ghost"
                        aria-label={`시도 ${a.n} 저장`}
                        disabled={saving !== null}
                        onClick={() => onSave(session.session, a.n)}
                      >
                        저장
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {session && judgmentRow && <div aria-hidden="true" className="divider" />}
      {session && judgmentRow}
    </Card>
  )
}

// ───────────────────────── 결과 카드 ─────────────────────────
