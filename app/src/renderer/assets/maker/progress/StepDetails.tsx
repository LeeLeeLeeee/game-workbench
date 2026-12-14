// 자세히: the stage's steps in the side panel: pictures, checks, files, rotation notes, and 이 단계부터 다시 요청.
import type { JobStep } from '../../../../shared/maker/job'
import type { ReadyAssetKind } from '../../../../shared/maker/kinds'
import { stepName, type StepId } from '../../../../shared/maker/steps'
import { directionView, type DrawDirection } from '../../../../shared/maker/directions'
import type { MakerView } from '../../../../shared/types'
import { Badge, Button, Icon } from '../../../ui'
import { checkDetail, checkLabel, checkNote, stageImages } from '../helpers'
import type { ImageFn } from './MakerImage'
import { candidateName, rejectedCandidateName } from './CandidateReview'

export function CheckList({ step, kind, view }: {
  step: JobStep
  kind: ReadyAssetKind
  view?: Pick<MakerView, 'designSources' | 'previews' | 'rejected' | 'rejectedChecks'>
}) {
  const candidateNames = new Map(step.candidates.map((file, i) => [file, candidateName(view ?? {}, file, i + 1)]))
  if (step.id === '01-design' && view) {
    view.rejected?.forEach((file, i) => {
      if (!candidateNames.has(file)) candidateNames.set(file, rejectedCandidateName(view, file, i + 1, step.candidates.length))
    })
  }
  if (step.id === '01-design' && step.state === 'done') {
    // Confirming the design removes the excluded candidates from the list, while their checks stay.
    let excluded = view?.rejected?.length ?? 0
    for (const { candidate } of step.checks) {
      if (candidate && !candidateNames.has(candidate)) candidateNames.set(candidate, `제외된 후보 ${++excluded}`)
    }
  }
  if (step.checks.length === 0) return <p className="caption">{step.id === '06-parts' && step.state === 'failed'
    ? '검사 결과 없음' : '자동 검사 없음'}</p>
  return (
    <ul className="mk-checks">
      {/* 01 checks each candidate (U-format `candidate`): its name tells the rows apart (U2 review P3-1). */}
      {step.checks.map((c) => {
        const direction = step.id === '07-directions' && c.candidate?.match(/^07-directions\/(e|s|n|ne)\.png$/)?.[1]
        const label = direction ? directionView(direction as DrawDirection).label : c.candidate && candidateNames.get(c.candidate)
        return <li key={`${c.candidate ?? ''}/${c.id}`}>
          <Badge text={c.severity === 'warning' || (kind === 'map' && step.id === '01-design' && !c.ok) ? '주의' : c.ok ? '통과' : '안 맞음'} tier={c.ok && c.severity !== 'warning' ? 'done' : 'attention'} />
          <span className="check-label" title={checkNote(c.id)}>{checkLabel(c.id, kind)}{c.candidate && ` · ${label ?? '후보 번호 없음'}`}</span>
          <span className="check-detail">{checkDetail(c)}</span>
        </li>
      })}
    </ul>
  )
}

/** 01 (after the pick) to 04: the step before's image next to this step's (in one row, each fitted to its share), or what the step will do. */
export function StepImages({ step, steps, image }: { step: JobStep; steps: readonly JobStep[]; image: ImageFn }) {
  const shown = stageImages(steps, step.id).filter(output => step.id !== '05-material' || !output.file.startsWith('05-material/review/'))
  if (shown.length === 0) return <div className="mk-empty">결과 없음</div>
  return <div className="mk-compare">{shown.map((o) => image(o.file, o.own ? `${stepName(step.label)} · ${o.label}` : stepName(o.label), 480, o.own, 200))}</div>
}

export function MaterialReviewImages({ count, image }: { count: number; image: ImageFn }) {
  return <div className="mk-compare" aria-label="재질 검토 그림">
    {Array.from({ length: count }, (_, index) => image(
      `05-material/review/tiled-${index ? `${index + 1}-` : ''}3x3-4x.png`,
      index ? `변형 ${index + 1} · 이어 붙인 재질` : '기본 · 이어 붙인 재질', 480, false, 200))}
  </div>
}

interface DetailsProps {
  gameId: string
  view: MakerView
  /** The stage on screen: its label and its steps (complete: only the last one). */
  label: string
  steps: JobStep[]
  image: ImageFn
  /** 이 단계부터 다시 요청 is offered (not on 게임에 들어감). */
  canRedo: boolean
  frozen: boolean
  onRedoFrom: (step: StepId) => void
  /** The step whose checks the side already shows under 자동 검사: not listed a second time here. */
  checksShown?: StepId | null
}

export function StepDetails({ gameId, view, label, steps, image, canRedo, frozen, onRedoFrom, checksShown = null }: DetailsProps) {
  const { job, spec } = view
  return (
      <section aria-label={`${label} 자세히`} className="mk-step-details mk-step-details-inline">
        {(view.fileProblem ?? job.broken) && <p className="mk-message">{view.fileProblem ?? job.broken}</p>}
        {steps.map((s) => {
          const files = s.outputs.filter(o => s.id !== '05-material' || !o.file.startsWith('05-material/review/'))
          return (
          <section key={s.id} aria-label={`${stepName(s.label)} 상세`} className="mk-step-detail">
            <div className="mk-step-head">
              <h3 className="h-card">{stepName(s.label)}</h3>
              {s.attempt > 0 && <span className="caption">{s.attempt}번째 시도</span>}
            </div>
            {s.message && <p className="mk-message">{s.message}</p>}
            {s.id !== '06-parts' && <StepImages step={s} steps={job.steps} image={image} />}
            {spec.kind === 'material' && s.id === '05-material' && ['done', 'needs_review'].includes(s.state) &&
              <MaterialReviewImages count={spec.material.variants} image={image} />}
            {s.id !== checksShown && <CheckList step={s} kind={job.kind} view={view} />}
            {/* Paths stay behind 「파일 위치 열기」 (and its tooltip); the fold keeps them out of the way. */}
            {files.length > 0 && <details aria-label="만든 파일" className="mk-files">
              <summary style={{ minHeight: 36 }}>만든 파일 {files.length}개</summary>
              {files.map((o) => (
                <div key={o.file} className="mk-file" title={o.file}>
                  <span>{o.label}</span>
                  <Button style={{ minHeight: 36 }} variant="icon" aria-label="파일 위치 열기" title="파일 위치 열기" icon={<Icon name="folder" size={14} />} onClick={() => void window.wb.revealInFinder(gameId, `${view.dir}/${o.file}`)} />
                </div>
              ))}
            </details>}
            {/* The request opens in the column under the panel: the panel steps aside for it. */}
            {s.canRedo && canRedo && (
              <div><Button style={{ minHeight: 36 }} disabled={frozen} onClick={() => onRedoFrom(s.id)}>이 단계부터 다시 요청</Button></div>
            )}
          </section>
          )
        })}
      </section>
  )
}
