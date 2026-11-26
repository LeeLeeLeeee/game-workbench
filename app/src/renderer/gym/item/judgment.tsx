// 판단 (선택): the session's 좋음 / 수정 필요 and memo, drafted locally and saved in order.
import { useRef, useState, type RefObject } from 'react'
import type { PlaySessionView, Verdict } from '../../../shared/types'
import { blurOnEscape, errorText } from '../../input'
import { Button, Keycap } from '../../ui'

export interface JudgmentState {
  verdict: Verdict | null
  memo: string
  toggle: (verdict: Verdict) => void
  setMemo: (memo: string) => void
}

/** Local draft of the session judgment (so refetches never clobber typing); every change saves at once, in order. */
export function useJudgment(gameId: string, item: string, session: PlaySessionView | null, refresh: () => void, onNotice: (message: string | null) => void): JudgmentState {
  const key = session ? `${item}/${session.session}` : null
  const [draft, setDraft] = useState<{ key: string | null; verdict: Verdict | null; memo: string } | null>(null)
  const chain = useRef<Promise<void>>(Promise.resolve())
  const current = draft && draft.key === key ? draft : { key, verdict: session?.judgment.verdict ?? null, memo: session?.judgment.memo ?? '' }

  const write = (verdict: Verdict | null, memo: string): void => {
    if (!session) return
    setDraft({ key, verdict, memo })
    const sessionId = session.session
    chain.current = chain.current
      .then(() => window.wb.setGymJudgment(gameId, item, sessionId, verdict, memo))
      .then((result) => onNotice(result.ok ? null : result.message), (error: unknown) => onNotice(errorText(error)))
      .then(refresh)
  }

  return {
    verdict: current.verdict,
    memo: current.memo,
    toggle: (verdict) => write(current.verdict === verdict ? null : verdict, current.memo),
    setMemo: (memo) => write(current.verdict, memo)
  }
}

/** 판단 (선택): 좋음 G, 수정 필요 F and the memo M; `compact` is the 읽는 줄's one line (Logic-Scene, V4). */
export function JudgmentRow({ judgment, memoRef, compact = false }: { judgment: JudgmentState; memoRef: RefObject<HTMLInputElement | null>; compact?: boolean }) {
  if (compact) return <div className="gym-judge gym-judge-line">
    <span className="caption">판단 (선택)</span>
    <div role="group" aria-label="판단" className="gym-judge-buttons">
      <Button keycap="G" pressed={judgment.verdict === 'good'} onClick={() => judgment.toggle('good')}>좋음</Button>
      <Button keycap="F" pressed={judgment.verdict === 'fix'} onClick={() => judgment.toggle('fix')}>수정 필요</Button>
    </div>
    <div className="gym-memo">
      <label htmlFor="gym-memo"><Keycap>M</Keycap><span className="sr-only">메모</span></label>
      <input id="gym-memo" ref={memoRef} type="text" className="input" placeholder="메모" value={judgment.memo}
        onChange={(e) => judgment.setMemo(e.target.value)} onKeyDown={blurOnEscape} />
    </div>
  </div>
  return (
    <div className="gym-block">
      <div className="gym-judge">
        <span className="caption">판단 (선택)</span>
        <div role="group" aria-label="판단" className="gym-judge-buttons">
          <Button keycap="G" pressed={judgment.verdict === 'good'} onClick={() => judgment.toggle('good')}>
            좋음
          </Button>
          <Button keycap="F" pressed={judgment.verdict === 'fix'} onClick={() => judgment.toggle('fix')}>
            수정 필요
          </Button>
        </div>
        <div className="gym-memo">
          <label htmlFor="gym-memo">
            <Keycap>M</Keycap>메모
          </label>
          <input
            id="gym-memo"
            ref={memoRef}
            type="text"
            className="input"
            value={judgment.memo}
            onChange={(e) => judgment.setMemo(e.target.value)}
            onKeyDown={blurOnEscape}
          />
        </div>
      </div>
      <p className="caption">입력하면 바로 저장합니다.</p>
    </div>
  )
}
