// 뼈 목록: every bone under its parent; a press picks it, and in 뼈 놓기 dragging a row onto another hangs it there.
import { useEffect, useRef, useState, type MutableRefObject } from 'react'
import type { Bone } from '../../../../shared/maker/skeleton3d'
import { cssColour } from '../boneColours'
import { partLabel, treeRows, type EditMode } from '../helpers'
import { dropRefusal } from '../parentDrop'
import { named } from './edits'

interface BoneTreeProps {
  /** The bones shown, and the kept ones a drop is checked against. */
  bones: readonly Bone[]
  kept: readonly Bone[]
  picked: string
  colours: ReadonlyMap<string, number>
  mode: EditMode
  locked: boolean
  /** 부모 바꾸기 is on: the next press names the new parent. */
  pickingParent: boolean
  onChoose: (name: string) => void
  /** A row dropped on another it may hang from. */
  onDrop: (moving: string, target: string) => void
  /** Each row's button by bone name (the editor focuses one after a delete). */
  rows: MutableRefObject<Map<string, HTMLButtonElement>>
}

export function BoneTree({ bones, kept, picked, colours, mode, locked, pickingParent, onChoose, onDrop, rows }: BoneTreeProps) {
  const treeRef = useRef<HTMLUListElement>(null)
  /** The bone being dragged and the row it is over (null = none). */
  const [dragging, setDragging] = useState<string | null>(null)
  const [dragOver, setDragOver] = useState<string | null>(null)

  // A bone picked in 3D: the list scrolls to its row, inside the list only (the page and the panel stay put).
  useEffect(() => {
    const list = treeRef.current
    const row = rows.current.get(picked)
    if (list === null || row === undefined) return
    const r = row.getBoundingClientRect()
    const l = list.getBoundingClientRect()
    if (r.top < l.top) list.scrollTop -= l.top - r.top
    else if (r.bottom > l.bottom) list.scrollTop += r.bottom - l.bottom
  }, [picked])

  /** Dragging a row is a 구조 edit: not in 자세, not while locked; the top bone stays where it is. */
  const canDrag = (b: Bone): boolean => mode === 'build' && !locked && b.parent !== null
  const stopDrag = (): void => {
    setDragging(null)
    setDragOver(null)
  }
  /** A row while dragging: the dragged one (self), one it can be dropped on (ok; over = under the pointer), or one it cannot (no). */
  const dropMark = (target: string): 'self' | 'ok' | 'over' | 'no' | undefined => {
    if (dragging === null) return undefined
    if (target === dragging) return 'self'
    if (dropRefusal(kept, dragging, target) !== null) return 'no'
    return target === dragOver ? 'over' : 'ok'
  }
  const dropOn = (target: string): void => {
    const moving = dragging
    stopDrag()
    if (moving === null || dropRefusal(kept, moving, target) !== null) return
    onDrop(moving, target)
  }
  /** The one line above the list (its height is fixed, so the rows never move while dragging). */
  const hint = ((): string => {
    if (pickingParent) return '새 부모로 쓸 뼈를 화면이나 뼈 목록에서 누르세요.'
    if (mode !== 'build') return '부모는 ‘뼈 놓기’에서 바꿉니다.'
    if (locked) return '잠겨 있어 부모를 바꿀 수 없습니다.'
    if (dragging === null) return '뼈를 끌어 다른 뼈 위에 놓으면 그 뼈에 매달립니다(부모가 바뀝니다).'
    if (dragOver === null) return `‘${named(dragging)}’을(를) 새 부모가 될 뼈 위에 놓으세요. 흐린 줄에는 놓을 수 없습니다.`
    return dropRefusal(kept, dragging, dragOver) ?? `놓으면 ‘${named(dragging)}’이 ‘${named(dragOver)}’에 매달립니다.`
  })()

  return (
    <section aria-labelledby="mk-tree-h" className="mk-group-box mk-tree-box">
      <div className="mk-section-head">
        <h2 id="mk-tree-h" className="eyebrow">
          뼈 목록
        </h2>
        <span className="caption">{bones.length}개</span>
      </div>
      <p className="caption mk-lines-2" aria-live="polite">
        {hint}
      </p>
      <ul
        ref={treeRef}
        className="mk-tree"
        onDragLeave={(e) => {
          if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) setDragOver(null)
        }}
      >
        {treeRows(bones).map(({ bone: b, depth }) => (
          <li key={b.name}>
            <button
              ref={(el) => {
                if (el === null) rows.current.delete(b.name)
                else rows.current.set(b.name, el)
              }}
              type="button"
              className="mk-tree-row"
              title={b.name}
              aria-label={named(b.name)}
              aria-pressed={b.name === picked}
              data-drop={dropMark(b.name)}
              style={{ paddingLeft: 10 + Math.min(depth, 8) * 12 }}
              onClick={() => onChoose(b.name)}
              draggable={canDrag(b)}
              onDragStart={(e) => {
                e.dataTransfer.setData('text/plain', b.name)
                e.dataTransfer.effectAllowed = 'move'
                setDragging(b.name)
              }}
              onDragEnd={stopDrag}
              onDragOver={(e) => {
                if (dragging === null) return
                if (dragOver !== b.name) setDragOver(b.name)
                if (dropRefusal(kept, dragging, b.name) !== null) return
                e.preventDefault()
                e.dataTransfer.dropEffect = 'move'
              }}
              onDrop={(e) => {
                e.preventDefault()
                dropOn(b.name)
              }}
            >
              <span aria-hidden="true" className="mk-bone-swatch" style={{ background: cssColour(colours.get(b.name) ?? 0x888888) }} />
              <span className="mk-tree-name">{partLabel(b.name)}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
