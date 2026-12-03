// 디자인 고르기: every candidate side by side, each with its own pick (a click or its number).
import type { JobStep } from '../../../../shared/maker/job'
import type { MakerView } from '../../../../shared/types'
import { Badge, Button } from '../../../ui'
import { CandidateNote, checkIssues } from '../ReviewNotes'
import type { ImageDoodle, ImageFn } from './MakerImage'

interface CandidateProps {
  view: MakerView
  pickStep: JobStep
  candidateView: 'silhouette' | 'original'
  /** Offered again after a failed 픽셀 그림; the last pick is marked. */
  repick: { on: boolean; lastChoice: string | null }
  frozen: boolean
  image: ImageFn
  roomDoodle?: ImageDoodle
  onPick: (file: string) => void
  onMarkup?: (file: string) => void
  onCompareMarkup?: (file: string) => void
  /** Tries a check kept off the list (U2 review P2-1): after the candidates, with 검사에 떨어짐 and no pick. */
  rejected?: readonly string[]
}

export function CandidateReview({ view, pickStep, candidateView, repick, frozen, image, roomDoodle, onPick, onMarkup, onCompareMarkup, rejected = [] }: CandidateProps) {
  const count = pickStep.candidates.length + rejected.length
  return (
    // Side by side however narrow the window (Todo-Review-1100): stacked, three candidates left no room for their pictures.
    <div className="mk-candidates" data-layout="decision" data-count={count} data-view={candidateView}
      style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}>
      {/* Picked (the agent has not taken it up yet): no pick buttons, only 고름 on the chosen one. */}
      {pickStep.candidates.map((file, i) => {
        const preview = view.previews[file] ?? null
        const number = i + 1
        const particle = [0, 3, 6].includes(number % 10) ? '으로' : '로'
        const proceed = `후보 ${number}${particle} ${repick.on ? '다시 ' : ''}진행`
        return <div key={file} className="mk-candidate">
          {image(file, `후보 ${i + 1}`, 640, false, undefined, pickStep.state === 'failed', roomDoodle)}
          <CandidateNote preview={preview} oneLine kind={view.job.kind} />
          <WallOutline file={preview?.wallOutline?.file} image={image} />
          {view.job.kind === 'wall' && preview?.ok === false && pickStep.canPick && <p className="mk-preview-problem">
            이 후보는 픽셀 변환(02)에서 실패합니다. {preview.wallOutline?.repairable
              ? '변환 뒤 표시된 조각을 손질할 수 있습니다.' : '다른 후보를 고르거나 디자인을 다시 요청하세요.'}
          </p>}
          {pickStep.state !== 'failed' && (pickStep.waiting?.kind === 'pick'
            ? pickStep.waiting.choice === file && <Badge text="고름" tier="done" />
            // A candidate is picked with one click or its number; the white button is the screen's own (Rules.dc.html).
            : <Button keycapAfter={String(number)} aria-label={`${proceed} (${number})`} disabled={frozen || !pickStep.canPick} onClick={() => onPick(file)}>
              {proceed}</Button>)}
          {onMarkup && <Button aria-label={`후보 ${i + 1} 고칠 곳 표시`} onClick={() => onMarkup(file)}>고칠 곳 표시</Button>}
          {onCompareMarkup && <Button aria-label={`후보 ${i + 1} 결과 위에 표시`} onClick={() => onCompareMarkup(file)}>결과 위에 표시</Button>}
          {repick.on && pickStep.waiting === null && file === repick.lastChoice && <span className="caption">지난번에 고른 후보</span>}
        </div>
      })}
      {rejected.map((file, i) => rejectedTry(view, file, i, image, roomDoodle))}
      {pickStep.state === 'failed' && <p className="caption">실패한 후보입니다. 문제 위치와 검사 결과를 확인한 뒤 다시 요청하세요.</p>}
      {repick.on && pickStep.waiting === null && <p className="caption">이 디자인을 픽셀 그림으로 옮기지 못했습니다. 다른 후보를 고르면 픽셀 변환부터 다시 합니다. 지난 시도는 보관됩니다.</p>}
    </div>
  )
}

/**
 * A failed 디자인's pictures the agent kept off the candidates (G-069): each with 검사에 떨어짐 and its dry run's reason in
 * words, so the stage shows what was drawn instead of 아직 결과가 없습니다. Nothing to pick; 디자인 다시 요청 is the way on.
 */
export function RejectedDesigns({ view, files, image, roomDoodle }: { view: MakerView; files: readonly string[]; image: ImageFn; roomDoodle?: ImageDoodle }) {
  return (
    <div className="mk-candidates" data-layout="decision" data-count={files.length} style={{ gridTemplateColumns: `repeat(${files.length}, minmax(0, 1fr))` }}>
      {files.map((file, i) => rejectedTry(view, file, i, image, roomDoodle))}
      <p className="caption">검사에 떨어져 후보로 올라오지 않은 그림입니다. 이유를 보고 디자인을 다시 요청하세요.</p>
    </div>
  )
}

/**
 * One try a check kept off the candidates: its picture, 검사에 떨어짐 and why; nothing to pick. Why is its dry run's note,
 * and the failed checks 01-design/checks.json holds for it that the note does not already say (U2 last check).
 */
function rejectedTry(view: MakerView, file: string, i: number, image: ImageFn, roomDoodle?: ImageDoodle) {
  const preview = view.previews[file] ?? null
  const said = (id: string, detail: string): boolean => (preview?.checks ?? []).some((c) => !c.ok && c.id === id) || (preview?.problems ?? []).includes(detail)
  const more = (view.rejectedChecks?.[file] ?? []).filter((c) => !said(c.id, c.detail))
  return <div key={file} className="mk-candidate">
    {/* No alpha marks: a drawing model's semi-transparent edges cover the whole picture; the reason is the dry run's. */}
    {image(file, `떨어진 후보 ${i + 1}`, 640, false, undefined, false, roomDoodle?.doodle.view === 'quarter' ? roomDoodle : undefined)}
    <p className="mk-rejected-word">검사에 떨어짐</p>
    {preview && <CandidateNote preview={preview} oneLine kind={view.job.kind} />}
    <WallOutline file={preview?.wallOutline?.file} image={image} />
    {more.map((c) => <p key={c.id} className="mk-preview-problem">{c.detail}</p>)}
    {checkIssues(more, view.job.kind)}
    {preview === null && more.length === 0 && <p className="caption">검사 기록을 읽을 수 없습니다.</p>}
  </div>
}

function WallOutline({ file, image }: { file?: string; image: ImageFn }) {
  return file ? <details className="mk-wall-outline">
    <summary>윤곽이 다른 칸 보기</summary>
    {image(file, '분홍색으로 표시한 윤곽 차이', 360, false, 220, false)}
  </details> : null
}
