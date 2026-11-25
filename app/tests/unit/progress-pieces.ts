// WP-3.2d split Progress into hook-free pieces (progress/*). The harnesses call Progress() and walk the elements it
// returns; these pieces are expanded in place so the walk still sees their buttons and text.
import type { ReactElement } from 'react'
import { CandidateReview } from '../../src/renderer/assets/maker/progress/CandidateReview'
import { JointsReview } from '../../src/renderer/assets/maker/progress/JointsReview'
import { PartsReview } from '../../src/renderer/assets/maker/progress/PartsReview'
import { RedoRequest } from '../../src/renderer/assets/maker/progress/RedoRequest'
import { StageNotes } from '../../src/renderer/assets/maker/progress/StageNotes'
import { ResultViews, StagePills } from '../../src/renderer/assets/maker/progress/StagePills'
import { StepDetails } from '../../src/renderer/assets/maker/progress/StepDetails'

const PIECES: ReadonlySet<unknown> = new Set([CandidateReview, JointsReview, PartsReview, RedoRequest, StageNotes, ResultViews, StagePills, StepDetails])

/** What an element shows: a piece's own output, else its children. */
export function inner(el: ReactElement<Record<string, unknown>>): unknown {
  if (!PIECES.has(el.type)) return el.props.children
  // The pieces take their props and use no hooks (checked by this list).
  return (el.type as (props: Record<string, unknown>) => unknown)(el.props)
}
