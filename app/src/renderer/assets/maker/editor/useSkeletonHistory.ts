// 뼈대 편집's 되돌리기/다시, its saves and 뼈대 고치기: every kept edit goes on the history and is saved
// (makerSaveSetup) in a line DetailSettings waits on; while locked, edits stay on this screen until sent with their
// redo (makerChangeSkeleton). Drags and sliders show a draft first.
import { useEffect, useRef, useState, type MutableRefObject } from 'react'
import type { Result } from '../../../../shared/maker/result'
import type { PosePreset, Skeleton } from '../../../../shared/maker/skeleton3d'
import { skeletonChangeRefusal } from '../../../../shared/maker/job'
import type { CharacterMakerView } from '../../../../shared/types'
import { errorText } from '../../../input'
import { useSessionSlot } from '../../../wb/SessionMemoryContext'
import { STEP_JOIN_MS, followSaved, joinHistory, partLabel, pushHistory, redoHistory, startHistory, undoHistory, type History } from '../helpers'

/** A pose preset's name on this screen; the request keeps POSE_PRESETS' own (조립 자세) for the picture AI and the agent. */
export const POSE_SHOWN: Partial<Record<PosePreset, string>> = { assembly: '팔다리 벌린 자세' }
/** A refusal as this screen says it: bone names in Korean (as the 뼈 목록), pose names as the menu. */
export const said = (r: { problems: { message: string }[] }): string =>
  r.problems
    .map((p) => p.message.replace(/\b[a-z][a-z0-9_]*\b/g, (word) => partLabel(word)).replace('조립 자세', POSE_SHOWN.assembly ?? '조립 자세'))
    .join(' ')
/** One skeleton as another (spec.json is read again as a new object). */
const sameSkeleton = (a: Skeleton, b: Skeleton): boolean => JSON.stringify(a) === JSON.stringify(b)


interface HistoryArgs {
  gameId: string
  view: CharacterMakerView
  /** Saved: re-read the view; resolves once the new view is in. */
  onSaved: () => Promise<void>
  /** The save line, held by DetailSettings so 만들기 시작 waits for it too; resolves to whether the last save went through. */
  saving: MutableRefObject<Promise<boolean>>
  /** A new number above 0: 뼈대 고치기 starts at once, when it can (DetailSettings' change). */
  changeAsk: number
}

export function useSkeletonHistory({ gameId, view, onSaved, saving, changeAsk }: HistoryArgs) {
  /**
   * 뼈대 고치기 not sent yet, by game and asset: kept when the editor goes away (창 X, Esc, 자세히 정하기 접기), so opening
   * it again goes on from there (2026-11-22). Gone once it is sent or 고친 것 버리기 is pressed.
   */
  const changesKept = useSessionSlot('skeleton-changes', () => new Map<string, { history: History<Skeleton>; reason: string }>())
  const keptKey = `${gameId}/${view.char}`
  const [restored] = useState(() => (view.locked ? (changesKept.get(keptKey) ?? null) : null))
  const [history, setHistory] = useState<History<Skeleton>>(() => restored?.history ?? startHistory(view.spec.skeleton))
  const [draft, setDraft] = useState<Skeleton | null>(null)
  const draftRef = useRef<Skeleton | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [presetMessage, setPresetMessage] = useState<string | null>(null)
  /** 뼈대 고치기 after the start: edits stay on this screen until 저장하고 디자인부터 다시 (asking = the confirm shown). */
  const [changing, setChanging] = useState(restored !== null)
  const [asking, setAsking] = useState(false)
  const [changeReason, setChangeReason] = useState(restored?.reason ?? '')
  /** 고친 것 버리기 was pressed: 되돌리기 takes the change back up. */
  const [discarded, setDiscarded] = useState(false)
  const [sending, setSending] = useState(false)
  /** Saves sent and not answered yet. */
  const pending = useRef(0)
  /** What this screen last saved and saw go through (it opens on what is saved). */
  const lastSaved = useRef<Skeleton | null>(view.spec.skeleton)
  /** 저장 중 / 저장됨 beside 닫기 (null = nothing changed on this screen yet, or the last save was refused). */
  const [saveState, setSaveState] = useState<'saving' | 'saved' | null>(null)
  /** The last kept step's joint and when (keep joins the next one of the same joint); the joint a 3D drag is moving. */
  const lastStep = useRef<{ group: string; at: number } | null>(null)
  const movingRef = useRef<string | null>(null)

  const present = history.present
  const locked = view.locked && !changing
  const changeRefusal = view.locked ? skeletonChangeRefusal(view.job) : null
  const canUndo = history.past.length > 0 && (!locked || discarded)
  const canRedo = history.future.length > 0 && !locked

  // spec.json is the source once nothing is in flight (followSaved): a change from outside after this screen's last save
  // (새 에셋's 발을 바닥에 붙이기) is read in as one 되돌리기 step, so the next edit never saves the old skeleton over it;
  // a refused save starts over from what is saved.
  useEffect(() => {
    const busy = pending.current > 0 || draft !== null || changing
    const next = followSaved(history, view.spec.skeleton, busy, view.locked ? null : lastSaved.current, sameSkeleton)
    if (next === null) return
    const outside = next.past.length > history.past.length
    lastSaved.current = view.spec.skeleton
    setHistory(next)
    if (outside) setNote('뼈대가 다른 화면에서 바뀌어 다시 읽었습니다. 되돌리기를 누르면 바뀌기 전으로 돌아갑니다.')
  }, [view.spec.skeleton, view.locked, history, draft, changing])

  // Opened from 에셋 페이지's 뼈대 고치기: straight into it, once per press.
  const askedChange = useRef(0)
  useEffect(() => {
    if (changeAsk <= 0 || changeAsk === askedChange.current) return
    askedChange.current = changeAsk
    if (view.locked && changeRefusal === null) setChanging(true)
  }, [changeAsk, view.locked, changeRefusal])

  useEffect(() => {
    if (changing) changesKept.set(keptKey, { history, reason: changeReason })
    else changesKept.delete(keptKey)
  }, [changing, history, changeReason, keptKey, changesKept])

  const save = (sk: Skeleton): void => {
    if (view.locked) return // 뼈대 고치기: kept on this screen until it is sent with its redo (sendChange)
    pending.current++
    setSaveState('saving')
    saving.current = saving.current.then(async () => {
      let ok = false
      try {
        const result = await window.wb.makerSaveSetup(gameId, view.char, { kind: 'character', skeleton: sk })
        ok = result.ok
        if (ok) lastSaved.current = sk
        if (!result.ok) setNote(said(result))
      } catch (e) {
        setNote(errorText(e))
      }
      // Counted down before the re-read, so the effect above compares the view it brings.
      pending.current--
      if (pending.current === 0) setSaveState(ok ? 'saved' : null)
      await onSaved()
      return ok
    })
  }

  /**
   * `group` names the joint an edit moved: the next edit of the same one soon after (화살표 키 or the ↑/↓ of a number)
   * joins this step, so 30 presses are one 되돌리기, not 30.
   */
  const keep = (sk: Skeleton, message: string | null, group: string | null = null): void => {
    const now = Date.now()
    const last = lastStep.current
    const join = group !== null && last !== null && last.group === group && now - last.at < STEP_JOIN_MS
    lastStep.current = group === null ? null : { group, at: now }
    setHistory((h) => (join ? joinHistory(h, sk) : pushHistory(h, sk)))
    draftRef.current = null
    setDraft(null)
    setNote(message)
    setPresetMessage(null)
    save(sk)
  }

  /** A finished edit: kept (history + save), or its problems shown. */
  const apply = (result: Result<Skeleton>, message: string | null = null, group: string | null = null): boolean => {
    if (!result.ok) {
      setNote(said(result))
      return false
    }
    keep(result.value, message, group)
    return true
  }

  /** While dragging: shown, not kept. A refused step keeps the last good draft. */
  const preview = (result: Result<Skeleton>): void => {
    if (!result.ok) return
    draftRef.current = result.value
    setDraft(result.value)
  }

  const commitDraft = (): void => {
    if (draftRef.current !== null) keep(draftRef.current, null, movingRef.current)
  }

  const undo = (): void => {
    lastStep.current = null
    if (locked) {
      // Only after 고친 것 버리기: the change comes back up.
      setChanging(true)
      setDiscarded(false)
    }
    const h = undoHistory(history)
    setHistory(h)
    setNote('한 단계 되돌렸습니다.')
    save(h.present)
  }

  const redo = (): void => {
    lastStep.current = null
    const h = redoHistory(history)
    setHistory(h)
    setNote('다시 적용했습니다.')
    save(h.present)
  }

  /** 고친 것 버리기: back to the saved skeleton, as one more step, so 되돌리기 brings the change back. */
  const discardChange = (): void => {
    setChanging(false)
    setAsking(false)
    setDiscarded(true)
    setHistory((h) => pushHistory(h, view.spec.skeleton))
    draftRef.current = null
    setDraft(null)
    setNote('고친 것을 버렸습니다. 되돌리기를 누르면 고치던 뼈대로 돌아갑니다.')
  }

  const sendChange = async (): Promise<void> => {
    setSending(true)
    try {
      const result = await window.wb.makerChangeSkeleton(gameId, view.char, present, changeReason)
      if (!result.ok) {
        setNote(said(result))
        return
      }
      setChanging(false)
      setAsking(false)
      setChangeReason('')
      setDiscarded(false)
      setHistory(startHistory(present))
      setNote(null)
      await onSaved()
    } catch (e) {
      setNote(errorText(e))
    } finally {
      setSending(false)
    }
  }

  return {
    present,
    /** What the screen shows: the draft while dragging, else the kept skeleton. */
    shown: draft ?? present,
    drafting: draft !== null,
    locked,
    changeRefusal,
    canUndo,
    canRedo,
    note,
    setNote,
    presetMessage,
    setPresetMessage,
    saveState,
    change: { changing, asking, reason: changeReason, sending, start: () => setChanging(true), ask: setAsking, setReason: setChangeReason, discard: discardChange, send: sendChange },
    /** The joint a 3D drag is moving: its steps join one 되돌리기 when let go. */
    movingRef,
    keep,
    apply,
    preview,
    commitDraft,
    undo,
    redo
  }
}

export type SkeletonHistory = ReturnType<typeof useSkeletonHistory>
