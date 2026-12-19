import { useCallback, useEffect, useRef, useState } from 'react'
import type { BugMemoDraft, BugMemoEntry } from '../../shared/bugMemos'
import { didRunPass, runBadge } from '../../shared/gymStatus'
import type { GymItemView } from '../../shared/types'
import { errorText } from '../input'
import { Badge, Button, Card, FloatingPanel } from '../ui'

export interface BugMemoSelection { entry: BugMemoEntry | null; dirty: boolean; needsInput: boolean }
export interface BugMemoStart { nonce: number; input: string | null }

/** Notes refer to saved inputs and runs; the Gym remains their only player and checker. */
export function BugMemoPanel({ gameId, view, start, onSelect, onReplay }: {
  gameId: string; view: GymItemView; start: BugMemoStart | null
  onSelect: (selection: BugMemoSelection) => void; onReplay: (input: string) => void
}) {
  const [entries, setEntries] = useState<BugMemoEntry[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [draft, setDraft] = useState<BugMemoDraft | null>(null)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const sequence = useRef(0)
  const editor = useRef(0)
  const load = useCallback(async (): Promise<void> => {
    const req = ++sequence.current
    try {
      const next = await window.wb.gymBugList(gameId)
      if (req === sequence.current) setEntries(next.filter((entry) => entry.memo?.item === view.name || !entry.memo))
    } catch (error) { if (req === sequence.current) setNotice(errorText(error)) }
  }, [gameId, view.name])
  useEffect(() => {
    void load()
    const off = window.wb.onChanged((event) => { if (event.gameId === gameId && event.scope === 'gym') void load() })
    const progress = window.wb.onGymProgress((event) => { if (event.gameId === gameId) void load() })
    return () => { ++sequence.current; ++editor.current; off(); progress() }
  }, [gameId, load])
  const begin = (input: string | null): void => {
    ++editor.current
    setSelected(null)
    setDraft({ item: view.name, input, expected: '', actual: '', state: 'open' })
    setNotice('')
  }
  useEffect(() => { if (start) begin(start.input) }, [start?.nonce])
  const entry = entries.find((row) => row.id === selected) ?? null
  const memo = entry?.memo
  const dirty = draft !== null && (!memo || draft.input !== memo.input || draft.expected !== memo.expected || draft.actual !== memo.actual)
  const needsInput = view.usesInput && draft !== null && !draft.input
  useEffect(() => { onSelect({ entry, dirty, needsInput }) }, [entry, dirty, needsInput, onSelect])
  const close = (): void => { ++editor.current; setSelected(null); setDraft(null) }
  const choose = (row: BugMemoEntry): void => {
    if (!row.memo) return
    ++editor.current
    setSelected(row.id)
    setDraft({ id: row.id, item: row.memo.item, input: row.memo.input, expected: row.memo.expected, actual: row.memo.actual, state: row.memo.state })
    setNotice('')
  }
  const save = async (state: BugMemoDraft['state']): Promise<void> => {
    if (!draft || busy) return
    const revision = editor.current
    setBusy(true)
    setNotice('')
    try {
      const result = await window.wb.gymBugSave(gameId, { ...draft, state })
      if (!result.ok) { setNotice(result.message); return }
      if (revision === editor.current) {
        setSelected(result.id)
        setDraft((current) => current && { ...current, id: result.id, state })
      }
      await load()
    } catch (error) { setNotice(errorText(error)) } finally { setBusy(false) }
  }
  // A null verifyBlock from main means the evidence is valid; only a missing entry blocks by default.
  const verifyBlock = dirty ? '저장 전' : entry ? entry.verifyBlock : '검사 다시 하기'
  const valid = Boolean(draft?.expected.trim() && draft.actual.trim())
  return <Card className="gym-bugs" aria-label="버그 메모">
    <div className="gym-card-head"><h2 className="h-card">버그 메모</h2><Button onClick={() => begin(null)}>버그 메모 추가</Button></div>
    {entries.length === 0 && <p className="caption">메모 없음</p>}
    {entries.map((row) => {
      if (!row.memo) return <p key={row.id} role="status" className="caption">메모 읽기 실패 · {row.problem ?? '파일 형식 오류'}{' '}
        <Button variant="text" onClick={() => void window.wb.revealInFinder(gameId, `gym/bugs/${row.id}.json`)}>폴더 열기</Button></p>
      const verified = row.memo.state === 'verified'
      const failed = verified && row.latestOutcome !== null && !didRunPass(row.latestOutcome)
      return <button key={row.id} type="button" className="gym-history-row gym-bug-row" aria-current={row.id === selected ? 'true' : undefined} onClick={() => choose(row)}>
        <span className="gym-history-detail">{row.memo.expected}</span>
        <Badge text={failed ? '다시 실패' : verified ? '고침 확인' : '안 고침'} tier={failed ? 'attention' : verified ? 'done' : 'review'} />
        {row.latestOutcome === 'pass_with_warnings' && <Badge {...runBadge(row.latestOutcome)} />}
        {row.id !== selected && row.problem && <span className="caption">{row.problem}</span>}
      </button>
    })}
    {/* The editor floats (2026-11-17) but stays inside this card, so its labels and the page's key rules still apply. */}
    {/* First placed over the stage, clear of the side panel whose foot asks the agent (Logic-Scene, V4). */}
    {draft && <FloatingPanel id="gym-bug-memo" title="버그 메모" onClose={close} size={{ width: 420, height: 460, x: Math.max(24, window.innerWidth - 380 - 420 - 24), y: Math.max(64, window.innerHeight - 484) }}>
      <div className="gym-bug-fields">
        <p className="caption">장면 · {view.displayName}</p>
        <label><span className="caption">입력 기록</span><select className="input" aria-label="입력 기록" value={draft.input ?? ''} onChange={(event) => setDraft({ ...draft, input: event.target.value || null })}>
          <option value="">{view.usesInput ? '입력 기록 고르기' : '입력 없는 장면'}</option>
          {draft.input && !view.savedInputs.some((input) => input.name === draft.input) && <option value={draft.input}>{draft.input} · 지워진 입력</option>}
          {view.savedInputs.map((input) => <option key={input.name} value={input.name}>{input.name}</option>)}
        </select></label>
        {needsInput && <p className="caption">입력 연결 필요</p>}
        <label><span className="caption">기대 결과</span><textarea className="input" aria-label="기대 결과" maxLength={500} rows={2} value={draft.expected} onChange={(event) => setDraft({ ...draft, expected: event.target.value })} /></label>
        <label><span className="caption">문제</span><textarea className="input" aria-label="문제" maxLength={500} rows={2} value={draft.actual} onChange={(event) => setDraft({ ...draft, actual: event.target.value })} /></label>
        <div className="gym-actions">
          <Button disabled={busy || !valid} onClick={() => void save(memo?.state ?? 'open')}>메모 저장</Button>
          {!needsInput && memo?.state === 'open' && <Button disabled={busy || Boolean(verifyBlock)} disabledReason={verifyBlock} onClick={() => void save('verified')}>고침 확인</Button>}
          {memo?.state === 'verified' && <Button disabled={busy} onClick={() => void save('open')}>안 고침으로 되돌리기</Button>}
          {draft.input && <Button disabled={dirty || Boolean(entry?.problem)} onClick={() => { if (draft.input) onReplay(draft.input) }}>입력 재생</Button>}
          <Button variant="text" onClick={close}>닫기</Button>
        </div>
        {!needsInput && memo?.state === 'open' && verifyBlock && verifyBlock !== entry?.problem && <p className="caption">{verifyBlock}</p>}
        {!needsInput && draft.input === memo?.input && entry?.problem && <p className="caption">{entry.problem}</p>}
        {notice && <p className="caption" role="status">{notice}</p>}
      </div>
    </FloatingPanel>}
    {notice && !draft && <p className="caption" role="status">{notice}</p>}
  </Card>
}
