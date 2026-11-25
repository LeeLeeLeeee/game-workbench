// 자세히: the stage's steps side by side in a wide floating panel: pictures, checks, files, rotation notes, and
// 이 단계부터 다시 요청.
import type { JobStep } from '../../../../shared/maker/job'
import type { ReadyAssetKind } from '../../../../shared/maker/kinds'
import type { JointCheck } from './partReview'
import type { StepId } from '../../../../shared/maker/steps'
import type { MakerView } from '../../../../shared/types'
import { Badge, Button, FloatingPanel, Icon } from '../../../ui'
import { checkLabel, checkNote, splitOutputs, stageImages } from '../helpers'
import { PartRotationNotes, type PartReviewData } from '../PartReview'
import type { ImageFn } from './MakerImage'
import { STEP_NOTES } from './stepNotes'

export function CheckList({ step, kind }: { step: JobStep; kind: ReadyAssetKind }) {
  if (step.checks.length === 0) return <p className="caption">이 단계는 자동 검사가 없습니다.</p>
  return (
    <ul className="mk-checks">
      {step.checks.map((c) => (
        <li key={c.id}>
          <Badge text={c.severity === 'warning' ? '주의' : c.ok ? '통과' : '안 맞음'} tier={c.ok && c.severity !== 'warning' ? 'done' : 'attention'} />
          <span className="check-label" title={checkNote(c.id)}>{checkLabel(c.id, kind)}</span>
          <span className="check-detail">{c.detail}</span>
        </li>
      ))}
    </ul>
  )
}

/** 01 (after the pick) to 04: the step before's image next to this step's (in one row, each fitted to its share), or what the step will do. */
export function StepImages({ step, steps, image }: { step: JobStep; steps: readonly JobStep[]; image: ImageFn }) {
  const shown = stageImages(steps, step.id)
  if (shown.length === 0) {
    return (
      <div className="mk-empty">
        <p>아직 결과가 없습니다</p>
        <p className="caption">{STEP_NOTES[step.id]}</p>
      </div>
    )
  }
  return <div className="mk-compare">{shown.map((o) => image(o.file, o.own ? `${step.label} · ${o.label}` : o.label, 480, o.own, 200))}</div>
}

interface DetailsProps {
  gameId: string
  view: MakerView
  /** The stage on screen: its label and its steps (complete: only the last one). */
  label: string
  steps: JobStep[]
  image: ImageFn
  /** 부위's rotation notes (자세히 holds them since 2026-11-18). */
  parts: { data: PartReviewData | null; folder: string; joint: JointCheck | null; onJoint: (joint: JointCheck | null) => void }
  /** 이 단계부터 다시 요청 is offered (not on 게임에 들어감). */
  canRedo: boolean
  frozen: boolean
  onRedoFrom: (step: StepId) => void
  onClose: () => void
  /** In the review screen's side panel (Todo-Parts.dc.html: 부위 자세히 folds there), not a floating panel. */
  inline?: boolean
}

/**
 * 자세히 (2026-11-17): the stage's steps in a wide floating panel (pictures side by side, checks in columns), not a fold
 * that stacked them down the narrow column. It opens for the stage on screen only.
 */
export function StepDetails({ gameId, view, label, steps, image, parts, canRedo, frozen, onRedoFrom, onClose, inline = false }: DetailsProps) {
  const { job } = view
  const body = (
      <section aria-label={`${label} 자세히`} className={inline ? 'mk-step-details mk-step-details-inline' : 'mk-step-details'}>
        {(view.fileProblem ?? job.broken) && <p className="mk-message">{view.fileProblem ?? job.broken}</p>}
        {steps.map((s) => (
          <section key={s.id} aria-label={`${s.label} 상세`} className="mk-step-detail">
            <div className="mk-step-head">
              <h3 className="h-card">{s.label}</h3>
              <span className="caption">{job.kind === 'map' && s.id === '02-pixel' ? '한 칸을 한 픽셀로 줄여 팔레트 색에 맞춥니다. 외곽선 손질은 하지 않습니다.' : STEP_NOTES[s.id]}{s.attempt > 0 && ` · ${s.attempt}번째 시도`}</span>
            </div>
            {s.message && <p className="mk-message">{s.message}</p>}
            {s.id !== '06-parts' && <StepImages step={s} steps={job.steps} image={image} />}
            <CheckList step={s} kind={job.kind} />
            <section aria-label="만든 파일" className="mk-files">
              {s.outputs.map((o) => (
                <div key={o.file} className="mk-file">
                  <span>{o.label}</span><span className="caption mono">{o.file}</span>
                  <Button variant="icon" aria-label="파일 위치 열기" title="파일 위치 열기" icon={<Icon name="folder" size={14} />} onClick={() => void window.wb.revealInFinder(gameId, `${view.dir}/${o.file}`)} />
                </div>
              ))}
            </section>
            {s.id === '06-parts' && parts.data && <PartRotationNotes data={parts.data} stand={splitOutputs(s.outputs).review.find((r) => /stand/i.test(r.file))?.file ?? null}
              joint={parts.joint} onJoint={parts.onJoint} image={image} folder={parts.folder} />}
            {/* The request opens in the column under the panel: the panel steps aside for it. */}
            {s.canRedo && canRedo && (
              <div><Button disabled={frozen} onClick={() => onRedoFrom(s.id)}>이 단계부터 다시 요청</Button></div>
            )}
          </section>
        ))}
      </section>
  )
  if (inline) return body
  return (
    <FloatingPanel id="maker-step-details" title={`${label} 자세히`} onClose={onClose} size={{ width: 900, height: 600 }}>
      {body}
    </FloatingPanel>
  )
}
