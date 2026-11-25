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
  judgment: { state: JudgmentState; memoRef: RefObject<HTMLInputElement | null> }
  actions: {
    selectRun: (runId: string | null) => void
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
  const { state: judgment, memoRef } = judged
  const { selectRun, refresh, onNotice, onReplay, onBug } = actions
  const { name: opened, set: setOpened } = openedGroup
  const { session, savedInputs } = view

  if (!view.usesInput) {
    return (
      <Card aria-label="입력">
        <h2 className="h-card">입력</h2>
        <p className="gym-muted">입력 없이 시작 배치에서 그대로 돌립니다.</p>
        {session && <div aria-hidden="true" className="divider" />}
        {session && <JudgmentRow judgment={judgment} memoRef={memoRef} />}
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
    selectRun(null)
    refresh()
  }

  return (
    <Card aria-label="입력">
      <div className="gym-card-head" ref={cardRef}>
        <h2 className="h-card">입력</h2>
        {savedInputs.length > 0 && <span className="caption">R은 저장한 입력을 모두 돌립니다.</span>}
      </div>

      <div className="gym-block">
        <div className="gym-count">
          <span className="eyebrow">저장한 입력</span>
          <Chip count={savedInputs.length} />
        </div>
        {savedInputs.length === 0 && <p className="gym-muted">직접 해 본 시도를 저장하면 입력 표가 생깁니다.</p>}
        {savedInputs.map((row) => (
          <div key={row.name} className="gym-block">
            <div className="gym-input-row" aria-current={(opened ? opened === row.name : row.latestRunId !== null && row.latestRunId === view.result?.runId) ? 'true' : undefined}>
              <button
                type="button"
                className="gym-input-select"
                aria-expanded={opened === row.name}
                onClick={() => {
                  setOpened(opened === row.name ? null : row.name)
                  selectRun(row.latestRunId)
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
        {savedInputs.length > 0 && <p className="caption">다시 보기는 이 입력을 지금 코드로 Godot 창에서 재생합니다. 지우면 휴지통으로 옮깁니다.</p>}
        {opened && <InputTable key={opened} gameId={gameId} item={view.name} name={opened} onFork={(name) => {
          setOpened(name)
          selectRun(null)
          refresh()
        }} />}
      </div>

      <div aria-hidden="true" className="divider" />

      {!session && (
        <div className="gym-block">
          <div className="eyebrow">직접 해 본 시도</div>
          <p className="gym-muted">Godot 창에서 F5를 누를 때마다 시도 하나가 끝납니다. 창을 닫으면 시도가 여기에 나옵니다.</p>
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
                        variant={a.primary ? 'primary' : 'ghost'}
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

      {session && <div aria-hidden="true" className="divider" />}
      {session && <JudgmentRow judgment={judgment} memoRef={memoRef} />}
    </Card>
  )
}

// ───────────────────────── 결과 카드 ─────────────────────────
