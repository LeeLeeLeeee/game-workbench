// One 자동 검사 row of a registered asset.
import type { ReactNode } from 'react'
import type { AutoCheck } from '../../../shared/types'
import { Badge, Button } from '../../ui'

/** A check detail with frame ranges (`1–8`) kept on one line. */
function keepRanges(detail: string): ReactNode[] {
  return detail.split(/(\d+–\d+)/).map((part, i) => (i % 2 === 1 ? <span key={i} className="nowrap">{part}</span> : part))
}

/**
 * One 자동 검사 row. Failing palette / transparency rows and failing or 다시 확인 노멀맵 rows toggle the pixel outline;
 * 기준 없음 rows offer 기준 정하기.
 */
export function CheckRow(props: { check: AutoCheck; normalIssues: number; pressed: boolean; onToggle: () => void; onOpenSettings: () => void }) {
  const { check } = props
  const cells = (
    <>
      <span className="check-label">{check.label}</span>
      <Badge {...check.badge} />
      <span className="check-detail">{keepRanges(check.detail)}</span>
    </>
  )
  if (check.status === 'no_baseline') {
    return (
      <div className="check-row">
        <span className="check-label">{check.label}</span>
        <Badge {...check.badge} />
        <span className="check-detail with-action">
          {check.detail}
          {check.id === 'palette' && <Button variant="text" onClick={props.onOpenSettings}>
            게임 팔레트 정하기
          </Button>}
        </span>
      </div>
    )
  }
  // A 노멀맵 row with nothing to outline (크기 다름, unreadable file) is not a toggle.
  const outlinable =
    check.id === 'normal'
      ? check.status !== 'pass' && props.normalIssues > 0
      : check.status === 'fail' && (check.id === 'palette' || check.id === 'transparency')
  if (!outlinable) return <div className="check-row">{cells}</div>
  return (
    <button type="button" className="check-row" aria-pressed={props.pressed} onClick={props.onToggle}>
      {cells}
    </button>
  )
}
