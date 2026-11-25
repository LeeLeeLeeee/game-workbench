// 체형: a slider and a number per body measure; a slider shows a draft while it moves and keeps it when let go.
import { useState } from 'react'
import { bodySliders, scaleGroup, scaleHeight, type Skeleton } from '../../../../shared/maker/skeleton3d'
import { fail, type Result } from '../../../../shared/maker/result'
import { NumField } from '../SkeletonFields'
import { round1, type Apply } from './edits'

interface BodySlidersProps {
  /** The skeleton when the editor opened: slider ranges are 50–200% of its values (architecture §3-3). */
  opened: Skeleton
  present: Skeleton
  shown: Skeleton
  locked: boolean
  hidden: boolean
  apply: Apply
  preview: (result: Result<Skeleton>) => void
  commitDraft: () => void
}

export function BodySlidersTab({ opened: openedFrom, present, shown, locked, hidden, apply, preview, commitDraft }: BodySlidersProps) {
  const [opened] = useState(() => new Map(bodySliders(openedFrom).map((s) => [s.key, s.value])))

  /** px for a body slider → the factor against the kept skeleton. */
  const scaled = (key: string, px: number): Result<Skeleton> => {
    const now = bodySliders(present).find((s) => s.key === key)
    if (now === undefined || now.value <= 0) return fail([{ field: 'key', message: '잴 수 없는 체형 값입니다.' }])
    return key === 'height' ? scaleHeight(present, px / now.value) : scaleGroup(present, key, px / now.value)
  }

  return (
    <fieldset className="mk-fieldset mk-body-panel mk-tab-panel" disabled={locked} aria-label="체형" hidden={hidden}>
      {bodySliders(shown).map((s) => {
        // A slider that appears later (무기 붙이기) keeps the range it had when it appeared, not one that moves with it.
        if (!opened.has(s.key)) opened.set(s.key, s.value)
        // 굵기 is shown whole (both sides of the bone) as in 선택한 뼈; the slider measures half of it (radius).
        const k = s.key === 'flesh' || s.key === 'leg_flesh' ? 2 : 1
        const from = (opened.get(s.key) ?? s.value) * k
        const value = s.value * k
        return (
          <div key={s.key} className="mk-slider">
            <label htmlFor={`mk-body-${s.key}`}>{s.label}</label>
            <input
              id={`mk-body-${s.key}`}
              type="range"
              min={Math.min(Math.max(1, Math.round(from * 0.5)), Math.round(value))}
              max={Math.max(Math.round(from * 2), Math.round(value))}
              step={1}
              value={Math.round(value)}
              aria-valuetext={`${round1(value)}px`}
              onChange={(e) => preview(scaled(s.key, Number(e.target.value) / k))}
              onPointerUp={commitDraft}
              onKeyUp={commitDraft}
              onBlur={commitDraft}
            />
            <NumField label={`${s.label} px`} quiet value={round1(value)} step={1} onCommit={(n) => apply(scaled(s.key, n / k))} />
          </div>
        )
      })}
      <p className="caption">
        바꾸면 뼈대에 바로 적용됩니다. ‘키’는 전체를 같은 비율로 키우고, ‘몸 굵기’는 모든 뼈의 굵기를 함께 바꿉니다. 나머지는 그 부분 뼈의 길이만 바꿉니다. 이어진 뼈는 따라 움직이고 발은 바닥에 둡니다.
      </p>
    </fieldset>
  )
}
