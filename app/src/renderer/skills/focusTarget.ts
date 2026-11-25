// 타임라인의 기본 연출 줄을 누르면 오른쪽 그 값 칸으로 옮겨 포커스한다 (WP-3.2: DOM을 찾아 누르는 대신, 칸을 가진
// 컴포넌트가 이 요청을 받아 자기 칸을 연다).
import { useEffect } from 'react'
import type { DefaultField } from './SkillTrack'

/** Where to move: the field a lane stands for; a new nonce asks again for the same field. */
export interface FocusTarget {
  field: DefaultField
  nonce: number
}

/** Scrolls to and focuses `element()` when `target` asks for a field `matches` (on mount too: the 모든 값 panel opens with it). */
export function useFocusTarget(target: FocusTarget | null | undefined, matches: (field: DefaultField) => boolean, element: () => HTMLElement | null | undefined): void {
  useEffect(() => {
    if (!target || !matches(target.field)) return
    const node = element()
    if (!node) return
    node.scrollIntoView({ block: 'nearest' })
    node.focus()
  }, [target?.nonce]) // a new nonce is a new request
}
