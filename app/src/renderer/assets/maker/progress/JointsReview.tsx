// 관절 review: the joints over the confirmed picture (draggable while the step can be fixed), or the picture alone.
import type { FixEdits } from '../../../../shared/maker/files'
import type { MakerView } from '../../../../shared/types'
import { Button } from '../../../ui'
import { ReviewCanvas } from '../ReviewCanvas'
import type { Backdrop } from './MakerImage'

interface JointsProps {
  gameId: string
  view: MakerView
  /** reviewEditKey of the step: a new key starts the canvas over. */
  version: string
  waitingId: string
  jointView: 'joints' | 'base'
  onJointView: (view: 'joints' | 'base') => void
  editable: boolean
  backdrop: Backdrop
  /** Unsent joint edits kept while another stage tab was open: the canvas opens with them. */
  edits: FixEdits | null
  onChange: (fix: FixEdits | null) => void
}

export function JointsReview({ gameId, view, version, waitingId, jointView, onJointView, editable, backdrop, edits, onChange }: JointsProps) {
  if (view.skeleton === null) return null
  return (
    <>
      <div role="group" aria-label="관절 보기" className="light-views">
        <Button variant="segment" pressed={jointView === 'joints'} onClick={() => onJointView('joints')}>관절</Button>
        <Button variant="segment" pressed={jointView === 'base'} onClick={() => onJointView('base')}>픽셀 그림</Button>
      </div>
      <div className="mk-joints-canvas"><ReviewCanvas key={`${view.char}-${version}-${waitingId}`} gameId={gameId} char={view.char} skeleton={view.skeleton} version={version} showJoints={jointView === 'joints'} editable={jointView === 'joints' && editable} backdrop={backdrop} initial={edits} onChange={onChange} /></div>
    </>
  )
}
