import { useEffect, useState } from 'react'
import type { StepId } from '../../../shared/maker/steps'
import { requestStepLabel } from '../../../shared/maker/stages'
import type { MakerRequestsView, MakerView } from '../../../shared/types'
import { errorText } from '../../input'
import { Badge, Button } from '../../ui'
import { REQUEST_OUTPUT } from './progress/stepNotes'
import { copyText } from './RunPanel'

/**
 * 요청문 (새 에셋 › 에이전트에게 보낼 요청문 보기): each step's request with what is attached to it (막대 인형, 팔레트, 경계
 * 견본, 재질). Built from the saved 기준; it saves nothing.
 */
export function RequestPreview({ gameId, view }: { gameId: string; view: MakerView }) {
  const [requests, setRequests] = useState<MakerRequestsView | null>(null)
  const [selected, setSelected] = useState<StepId>('01-design')
  const [problems, setProblems] = useState<string[]>([])
  const [copyStatus, setCopyStatus] = useState<{ step: StepId; ok: boolean } | null>(null)
  const { job, spec } = view

  useEffect(() => {
    let alive = true
    window.wb.makerPreviewRequests(gameId, view.char).then(
      (next) => {
        if (alive) setRequests(next)
      },
      (e: unknown) => {
        if (alive) setProblems([errorText(e)])
      }
    )
    return () => {
      alive = false
    }
  }, [gameId, view.char, spec])

  const steps = requests?.requests.steps ?? []
  const current = steps.find((s) => s.step === selected) ?? steps[0]
  const blocked = view.sendProblems[0]?.message ?? requests?.problems.find((problem) => problem.field === 'roomDoodle')?.message
  const colors = spec.criteria.palette.colors
  const mapInput = job.kind !== 'map' ? null : current?.step === '02-pixel' ? '고른 방 콘셉트'
    : current?.step === '05-map' ? '확정한 지형 칸과 방 콘셉트' : null
  const output = current && job.kind === 'map' && current.step !== '05-map'
    ? requestStepLabel(current.step, job.kind) : current && REQUEST_OUTPUT[current.step]

  return (
    <>
      {blocked && problems.length === 0 && <p className="mk-tileset-problems" role="alert">{blocked}</p>}
      {problems.length > 0 && (
        <div role="alert" className="mk-problems">
          {problems.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </div>
      )}

      <div className="mk-split mk-requests">
        <section aria-label="요청문 목록" className="mk-list">
          <div className="list-head">
            <span className="eyebrow">요청문</span>
            <span className="caption">{job.sent ? '저장됨' : '저장 전'}</span>
          </div>
          {steps.map((s) => (
            <button key={s.step} type="button" className="list-row" aria-current={s.step === current?.step ? 'true' : undefined} onClick={() => setSelected(s.step)}>
              <span className="list-row-name">{requestStepLabel(s.step, job.kind)}</span>
              {s.gate && <Badge text="확정" tier="review" />}
            </button>
          ))}
        </section>

        <div className="mk-request-preview">
        {current && (
          <section aria-labelledby="mk-req-title" className="panel">
            <div className="panel-head">
              <h2 id="mk-req-title" className="h-card">
                {requestStepLabel(current.step, job.kind)}
              </h2>
            </div>
            {current.step === '01-design' && (requests?.roomDoodle || colors.length > 0) && (
              <div className="mk-attach">
                <span className="eyebrow">입력</span>
                <div className="mk-attach-row">
                  {requests?.roomDoodle && <>
                    <figure title={requests.roomDoodle.attachment.path}>
                      <figcaption className="caption">방 배치 낙서</figcaption>
                    </figure>
                    <figure title={requests.roomDoodle.attachment.layoutPath}>
                      <img className="mk-sketch-reference" src={requests.roomDoodle.layoutImage} alt="배치 참고 그림" />
                      <figcaption className="caption">배치 참고 그림</figcaption>
                    </figure>
                  </>}
                  {colors.length > 0 && (
                    <figure>
                      <div className="mk-swatches" role="img" aria-label={`팔레트 ${colors.length}색`}>
                        {colors.map((c) => (
                          <span key={c} title={c} style={{ background: c }} />
                        ))}
                      </div>
                      <figcaption className="caption">팔레트 {colors.length}색</figcaption>
                    </figure>
                  )}
                </div>
              </div>
            )}
            {mapInput && <div className="mk-attach">
              <span className="eyebrow">입력</span>
              <span>{mapInput}</span>
            </div>}
            <div className="mk-attach">
              <span className="eyebrow">산출물</span>
              <span>{output}</span>
            </div>
            <div className="panel-head center">
              <span className="caption" role="status">{copyStatus?.step === current.step && (copyStatus.ok ? '복사됨' : '복사 실패')}</span>
              <Button style={{ minHeight: 36 }}
                onClick={() => void copyText(current.markdown).then((ok) => setCopyStatus({ step: current.step, ok }))}>
                요청문 복사
              </Button>
            </div>
            <details key={current.step}>
              <summary>자세히</summary>
              <p className="caption mono">{view.dir}/{current.file}</p>
              <pre className="mk-pre mono" tabIndex={0} aria-label="요청문 내용">{current.markdown}</pre>
            </details>
          </section>
        )}
        </div>
      </div>
    </>
  )
}
