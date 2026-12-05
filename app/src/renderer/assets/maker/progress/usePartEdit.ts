// 부위 review's pointer state and 부위 고치기 (끌어서 밀기, 2026-11-18): the part pinned by a click and the one under the
// pointer, cells handed to other parts while editing (with one undo step per drag), and applying them.
import { useLayoutEffect, useRef, useState } from 'react'
import type { MakerActionResult, PartMoveBasis, PartMoveChange, PartMoveMode } from '../../../../shared/contracts/maker'
import type { PartMove } from '../../../../shared/maker/files'
import type { Point } from '../../../../shared/maker/projection'
import { crumbOnTop, dropIslands, giveBack, pushBorder, towardsPart, type CrumbCluster, type SuspectCells } from './partReview'
import { errorText } from '../../../input'
import { partLabel } from '../helpers'
import type { PartEdit, PartReviewData, PartSelection, PartTool } from '../PartReview'

interface PartChanges {
  cells: Map<string, string>
  lasso: ReadonlyMap<string, string>
}

export interface PartDraft { basis: PartMoveBasis; changes: PartChanges; tool: PartTool }

interface PendingMoves { moves: PartMove[]; basis: PartMoveBasis; erase: boolean }

const emptyChanges = (): PartChanges => ({ cells: new Map(), lasso: new Map() })
const keepLasso = (changes: PartChanges, cells: Map<string, string>): PartChanges => ({
  cells, lasso: new Map([...changes.lasso].filter(([key, part]) => cells.get(key) === part))
})

interface PartEditArgs {
  gameId: string
  char: string
  partReview: PartReviewData | null
  /** 부위 is the stage on screen: the commands show only there. */
  onParts: boolean
  /** Editing shows the picture of parts (부위 색, or 원래 색 when that is on). */
  showParts: (keepLayers?: boolean) => void
  /** recutFrom: the attempt a re-cut (칸 적용, 가려진 부스러기 지우기) started from; its notice outlives the new attempt. */
  setNotice: (notice: string, recutFrom?: number) => void
  onChanged: () => void | Promise<void>
}

export function usePartEdit({ gameId, char, partReview, onParts, showParts, setNotice, onChanged }: PartEditArgs) {
  /** 부위: the part pinned by a click, and the one under the pointer (list or picture); the hovered one is lit first. */
  const [pinned, setPinned] = useState<string | null>(null)
  const [hovered, setHovered] = useState<string | null>(null)
  /** The suspect item under the pointer: the picture shows its cells with both parts. */
  const [hoverSuspect, setHoverSuspect] = useState<SuspectCells | null>(null)
  const [pickedCrumb, setPickedCrumb] = useState<CrumbCluster | null>(null)
  const [hoverCrumb, setHoverCrumb] = useState<CrumbCluster | null>(null)
  /** Cells handed to other parts ("x,y" → part) while 부위 고치기 is on, and each stroke's state before. */
  const [partEdit, setPartEdit] = useState<PartChanges | null>(null)
  const [editHistory, setEditHistory] = useState<PartChanges[]>([])
  const [tool, setTool] = useState<PartTool>('push')
  const [receiving, setReceiving] = useState('')
  const [selection, setSelection] = useState<PartSelection | null>(null)
  const [editBusy, setEditBusy] = useState(false)
  const [editNote, setEditNote] = useState('')
  const [actionNote, setActionNote] = useState('')
  const [retry, setRetry] = useState<{ gameId: string; char: string; attempt: number; message: string } | null>(null)
  const [basis, setBasis] = useState<PartMoveBasis | null>(null)
  const [movePreview, setMovePreview] = useState<(PendingMoves & { changes: PartMoveChange[] }) | null>(null)
  const moveRevision = useRef(0)
  const currentBasis = partReview?.basis
  const basisChanged = basis !== null && (partReview?.basis?.fingerprint !== basis.fingerprint || partReview.basis.attempt !== basis.attempt)
  const editProblem = basisChanged ? '부위 그림이 바뀌었습니다. 다시 읽고 고르세요' : partReview?.moveProblem

  const dismissPreview = (): void => {
    moveRevision.current++
    setMovePreview(null)
  }
  useLayoutEffect(() => {
    dismissPreview()
    return () => { moveRevision.current++ }
  }, [gameId, char, onParts, currentBasis?.attempt, currentBasis?.fingerprint, editProblem])

  // 부위 고치기 keeps the part being widened lit: hovering the list or the picture does not change it, and a click only picks another.
  const litPart = partEdit !== null ? pinned : hovered ?? pinned
  const pin = (name: string | null): void => {
    dismissPreview()
    setPinned((was) => partEdit !== null ? name ?? was : name === null || was === name ? null : name)
  }

  /** 부위 고치기 on, widening `name`. */
  const fixPart = (name: string | null, nextTool: PartTool = 'push'): void => {
    if (!onParts || !partReview?.basis || editProblem || editBusy) return
    setBasis(basis ?? partReview.basis)
    // The commands sit above the picture of parts (부위 색 or 원래 색), not above 합친 그림 or 확정한 원본.
    showParts()
    setPartEdit((was) => was ?? emptyChanges())
    setTool(nextTool)
    select(null)
    setEditNote('')
    setActionNote('')
    setHovered(null)
    setHoverSuspect(null)
    setPinned(name)
  }
  function select(next: PartSelection | null): void {
    dismissPreview()
    setSelection(next)
    setPickedCrumb(null)
    setHoverCrumb(null)
  }

  function pickCrumb(crumb: CrumbCluster, canEdit: boolean): void {
    if (!partReview?.checks.crumbs?.includes(crumb) || editBusy) return
    if (pickedCrumb === crumb) { select(null); return }
    const cells = crumb.cells.filter((point) => crumbOnTop(crumb, point, partReview.owner, partReview.rig.canvas[0]))
    showParts()
    if (canEdit && !editProblem && cells.length > 0) {
      fixPart(null, 'lasso')
      setSelection({ cells, skipped: crumb.cells.length - cells.length })
    } else {
      dismissPreview()
      setSelection(null)
    }
    setReceiving(crumb.hidden)
    setPickedCrumb(crumb)
    setHoverCrumb(null)
  }

  /** "○○ 부위로 고치기": the suspect cells go to the suggested part in 부위 고치기 (those cut off from it stay), applied by the user. */
  const suggest = (suspect: SuspectCells): void => {
    if (!onParts || !partReview?.basis || editProblem || editBusy) return
    setBasis(basis ?? partReview.basis)
    const [w, h] = partReview.rig.canvas
    const before = partEdit ?? emptyChanges()
    const placed = new Map(before.cells)
    for (const [x, y] of suspect.cells) {
      if (partReview.owner[y * w + x] === suspect.suggestedPart) placed.delete(`${x},${y}`)
      else placed.set(`${x},${y}`, suspect.suggestedPart)
    }
    const next = dropIslands(partReview.owner, w, h, placed, before.lasso)
    const kept = suspect.cells.filter(([x, y]) => (next.get(`${x},${y}`) ?? partReview.owner[y * w + x]) === suspect.suggestedPart).length
    setEditHistory((hist) => [...hist, before])
    showParts()
    setPartEdit(keepLasso(before, next))
    setTool('push')
    select(null)
    setEditNote(kept < suspect.cells.length ? `${suspect.cells.length - kept}칸은 ${partLabel(suspect.suggestedPart)}에 이어지지 않아 옮기지 않았습니다.` : '')
    setHovered(null)
    setHoverSuspect(null)
    setPinned(suspect.suggestedPart)
  }
  /** One drag over the picture: it pushes the widened part's border, or with Alt gives cells back (one undo step per drag). */
  const strokeParts = (cells: Point[], back: boolean, start: boolean): void => {
    if (partReview === null || editProblem || editBusy) return
    if (!back && pinned === null) { setEditNote('넓힐 부위를 목록에서 먼저 누르세요.'); return }
    dismissPreview()
    const [w, h] = partReview.rig.canvas
    if (start) {
      setEditHistory((hist) => [...hist, partEdit ?? emptyChanges()])
      setEditNote('')
    }
    setPartEdit((was) => {
      const before = was ?? emptyChanges()
      const next = back || pinned === null
        ? giveBack(partReview.owner, w, h, before.cells, cells, before.lasso)
        : pushBorder(partReview.owner, w, h, before.cells, pinned, cells, before.lasso)
      return keepLasso(before, next)
    })
  }
  const moveSelection = (target: string): void => {
    if (partEdit === null || selection === null || partReview === null || editProblem || editBusy) return
    const [w] = partReview.rig.canvas
    const cells = new Map(partEdit.cells)
    const lasso = new Map(partEdit.lasso)
    let moved = 0
    for (const [x, y] of selection.cells) {
      const key = `${x},${y}`
      const own = partReview.owner[y * w + x]
      if (!own || (cells.get(key) ?? own) === target) continue
      if (own === target) {
        cells.delete(key)
        lasso.delete(key)
      } else {
        cells.set(key, target)
        lasso.set(key, target)
      }
      moved++
    }
    if (moved === 0) return
    setEditHistory((hist) => [...hist, partEdit])
    setPartEdit({ cells, lasso })
    select(null)
    setEditNote(`${towardsPart(partLabel(target))} ${moved}칸 옮겼습니다. 적용하기를 누르면 부위를 다시 자릅니다.`)
  }
  /** The cells moved so far, by receiving part (what 적용하기 sends). */
  const partMoves = (cells: Map<string, string>): PartMove[] => {
    const byPart = new Map<string, Point[]>()
    for (const [key, name] of cells) byPart.set(name, [...(byPart.get(name) ?? []), key.split(',').map(Number) as Point])
    return [...byPart].map(([part, moved]) => ({ part, cells: moved }))
  }
  const reportRefusal = (result: Extract<MakerActionResult, { ok: false }>, attempt: number, setNote: (note: string) => void): void => {
    const message = result.problems.map((p) => p.message).join(' ')
    if (result.problems.some((p) => p.field === 'parts-retry')) {
      setNote('')
      setRetry({ gameId, char, attempt, message })
      return
    }
    setNote(message)
  }
  const runMoves = async (pending: PendingMoves, mode: PartMoveMode): Promise<void> => {
    if (!onParts || editBusy || editProblem || !currentBasis || currentBasis.fingerprint !== pending.basis.fingerprint ||
      currentBasis.attempt !== pending.basis.attempt) return
    const revision = ++moveRevision.current
    const setNote = pending.erase ? setActionNote : setEditNote
    const waiting = pending.erase ? '가려진 부스러기를 지우고 다시 검사하는 중입니다…' : '부위를 다시 자르는 중입니다…'
    const send = (kind: PartMoveMode) => window.wb.makerApplyPartMoves(gameId, char, pending.moves, pending.basis, kind)
    setEditBusy(true)
    setNote(mode === 'preview' ? '함께 정리할 칸을 확인하고 있습니다…' : waiting)
    try {
      let applyMode: PartMoveMode = mode
      if (mode === 'preview') {
        const plan = await send('preview')
        if (revision !== moveRevision.current) { setNote(''); return }
        if (!plan.ok) { reportRefusal(plan, pending.basis.attempt, setNote); return }
        if (plan.changes?.length) {
          showParts(true)
          setMovePreview({ ...pending, changes: plan.changes })
          setNote('')
          return
        }
        applyMode = 'selected'
        setNote(waiting)
      }
      const result = await send(applyMode)
      if (!result.ok) { reportRefusal(result, pending.basis.attempt, setNote); return }
      stop()
      setActionNote('')
      const done = pending.erase ? `가려진 부스러기 ${pending.moves[0].cells.length}칸을 지웠습니다.` : '옮긴 칸을 적용하고 부위를 다시 잘랐습니다.'
      setNotice(result.notice ?? done, pending.basis.attempt)
      await onChanged()
    } catch (error) {
      setNote(mode === 'preview' && revision !== moveRevision.current ? '' : errorText(error))
    } finally {
      setEditBusy(false)
    }
  }
  const applyPartEdit = (): void => {
    if (partEdit === null || partEdit.cells.size === 0 || editBusy) return
    if (!basis || editProblem) { setEditNote(editProblem ?? '부위 지도를 다시 확인하세요.'); return }
    dismissPreview()
    void runMoves({ moves: partMoves(partEdit.cells), basis, erase: false }, 'preview')
  }
  function stop(): void {
    setPartEdit(null)
    setEditHistory([])
    select(null)
    setBasis(null)
    setEditNote('')
  }
  async function directAction(attempt: number, waiting: string, done: string, apply: () => Promise<MakerActionResult>): Promise<void> {
    if (!onParts || editBusy || partEdit?.cells.size) return
    setEditBusy(true)
    setActionNote(waiting)
    try {
      const result = await apply()
      if (!result.ok) { reportRefusal(result, attempt, setActionNote); return }
      stop()
      setActionNote('')
      setNotice(result.notice ?? done)
      await onChanged()
    } catch (error) {
      setActionNote(errorText(error))
    } finally {
      setEditBusy(false)
    }
  }
  const prepare = currentBasis && partReview?.canPrepare ? () => void directAction(currentBasis.attempt, '부위 그림을 대조하는 중입니다…',
    '이 시도를 고칠 수 있게 준비했습니다.', () => window.wb.makerPreparePartReview(gameId, char, currentBasis)) : null
  const covered = pickedCrumb && partReview?.checks.crumbs?.includes(pickedCrumb)
    ? pickedCrumb.cells.filter(([x, y]) => partReview.owner[y * partReview.rig.canvas[0] + x] === pickedCrumb.hidden) : []
  const eraseHidden = currentBasis && pickedCrumb && covered.length && !editProblem && !partEdit?.cells.size
    ? () => {
      dismissPreview()
      void runMoves({ moves: [{ part: pickedCrumb.hidden, cells: covered, eraseHidden: true }], basis: currentBasis, erase: true }, 'preview')
    }
    : null

  const editing: PartEdit | null = onParts && partEdit !== null ? {
    cells: partEdit.cells, target: pinned, canUndo: editHistory.length > 0, busy: editBusy,
    problem: editProblem ?? null, note: editNote, tool, selection, receiving,
    onTool: (next) => { setTool(next); select(null) },
    onSelect: select,
    onReceive: (next) => { dismissPreview(); setReceiving(next) },
    onMoveSelection: moveSelection,
    onUndo: () => {
      dismissPreview()
      setPartEdit(editHistory.at(-1) ?? emptyChanges())
      setEditHistory((hist) => hist.slice(0, -1))
      setEditNote('')
    },
    onClear: () => { setEditHistory((hist) => [...hist, partEdit]); setPartEdit(emptyChanges()); select(null); setEditNote('') },
    onApply: applyPartEdit,
    onStop: stop,
    onStroke: strokeParts
  } : null

  return {
    pinned,
    actionNote,
    retry: retry?.gameId === gameId && retry.char === char ? retry : null,
    editBusy,
    prepare,
    eraseHidden,
    dismissPreview,
    preview: onParts && !editProblem && movePreview?.basis.fingerprint === currentBasis?.fingerprint
      && movePreview?.basis.attempt === currentBasis?.attempt ? movePreview : null,
    confirmMoves: (mode: 'selected' | 'together'): void => {
      if (movePreview !== null) void runMoves(movePreview, mode)
    },
    litPart,
    hoverSuspect,
    pickedCrumb: pickedCrumb && partReview?.checks.crumbs?.includes(pickedCrumb) ? pickedCrumb : null,
    hoverCrumb: hoverCrumb && partReview?.checks.crumbs?.includes(hoverCrumb) ? hoverCrumb : null,
    setHoverCrumb,
    pickCrumb,
    setHovered,
    setHoverSuspect,
    pin,
    fixPart,
    suggest,
    /** 부위 고치기 while it is on and 부위 is on screen. */
    editing,
    /** Another stage, or a new decision: nothing pinned, hovered or being edited. */
    reset: (): void => {
      setPinned(null)
      setHovered(null)
      setHoverSuspect(null)
      setBasis(null)
      setPartEdit(null)
      select(null)
      setEditHistory([])
      setEditNote('')
      setActionNote('')
    },
    /** Another stage picked: editing stops (the pin stays). */
    stop,
    /** Cells moved but not applied yet, to keep while another stage tab is open. */
    unsent: (): PartDraft | null => basis && partEdit?.cells.size ? { basis, changes: partEdit, tool } : null,
    /** Back on 부위 with the same attempt: 부위 고치기 opens again with the kept cells (the pin stayed). */
    resume: (draft: PartDraft): void => {
      setBasis(draft.basis)
      setPartEdit(draft.changes)
      setTool(draft.tool)
      setEditHistory([])
      setEditNote('')
    }
  }
}
