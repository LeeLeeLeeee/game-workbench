import { useEffect, useState } from 'react'
import type { StepId } from '../../../shared/maker/steps'
import { requestStepLabel } from '../../../shared/maker/stages'
import type { FinishedMaterial } from '../../../shared/maker/tileset'
import type { MakerRequestsView, MakerView } from '../../../shared/types'
import { errorText } from '../../input'
import { Badge, Button, Icon } from '../../ui'
import { gateName } from './helpers'
import { copyText } from './RunPanel'
import { StickCanvas } from './StickCanvas'
import { TilesetGuide } from './TilesetSetup'

/**
 * 요청문 (새 에셋 › 에이전트에게 보낼 요청문 보기): each step's request with what is attached to it (막대 인형, 팔레트, 경계
 * 견본, 재질). Built from the saved 기준; it saves nothing.
 */
export function RequestPreview({ gameId, view }: { gameId: string; view: MakerView }) {
  const [requests, setRequests] = useState<MakerRequestsView | null>(null)
  const [selected, setSelected] = useState<StepId>('01-design')
  const [problems, setProblems] = useState<string[]>([])
  const [copied, setCopied] = useState<StepId | null>(null)
  const [materials, setMaterials] = useState<FinishedMaterial[]>([])
  const { job, spec } = view

  useEffect(() => {
    if (spec.kind !== 'tileset') return
    let alive = true
    void window.wb.makerMaterials(gameId).then((next) => { if (alive) setMaterials(next) }, () => { if (alive) setMaterials([]) })
    return () => { alive = false }
  }, [gameId, spec])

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
  const blocked = spec.kind === 'tileset' || spec.kind === 'map'
    ? view.sendProblems[0]?.message ?? requests?.problems.find((problem) => problem.field === 'roomDoodle')?.message
    : (requests?.problems ?? view.sendProblems).find((problem) => problem.field === 'parts' || problem.field === 'sketch')?.message
  const colors = spec.criteria.palette.colors

  return (
    <>
      {blocked && problems.length === 0 && <p className="mk-tileset-problems" role="alert">{blocked}</p>}
      {spec.kind === 'map' && <p className="caption">받는 것: 그림과 Godot용 배치 초안. Godot에서 직접 배치하세요.</p>}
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
              {s.gate && <Badge text={gateName(s.step, job.kind) ?? '확정'} tier="review" />}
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
            {current.step === '01-design' && (view.skeleton || spec.kind === 'tileset' || requests?.roomDoodle || colors.length > 0) && (
              <div className="mk-attach">
                <span className="eyebrow">함께 보내는 것</span>
                <div className="mk-attach-row">
                  {spec.kind === 'tileset' && <>
                    <figure className="mk-tileset-attachment"><TilesetGuide settings={spec.tileset} /><figcaption className="caption">경계 견본</figcaption></figure>
                    {(['upper', 'lower'] as const).map((side) => {
                      const choice = spec.tileset[side]
                      if (choice.source !== 'asset') return null
                      const material = materials.find((m) => m.name === choice.name && m.tileSize === spec.tileset.tileSize)
                      return material && <figure key={side} className="mk-tileset-attachment"><img src={material.image} alt={`${side === 'upper' ? '위' : '아래'} 재질 첫 타일`} /><figcaption className="caption">{side === 'upper' ? '위' : '아래'} 재질</figcaption></figure>
                    })}
                  </>}
                  {view.skeleton && <figure>
                    {requests?.referenceImage
                      ? <img className="mk-stick" src={requests.referenceImage} alt="뼈대 그림" style={{ maxWidth: 120, maxHeight: 120 }} />
                      : <StickCanvas skeleton={view.skeleton} box={120} label="뼈대 그림" reference={requests?.reference} />}
                    <figcaption className="caption">
                      뼈대 그림
                    </figcaption>
                  </figure>}
                  {requests?.sketchImage && <figure>
                    <img className="mk-sketch-reference" src={requests.sketchImage} alt="내 그림" />
                    <figcaption className="caption">내 그림</figcaption>
                  </figure>}
                  {requests?.roomDoodle && <>
                    <figure title={requests.roomDoodle.attachment.path}>
                      <p className="caption mono">doodle.json</p>
                      <figcaption className="caption">방 배치 낙서</figcaption>
                    </figure>
                    <figure title={requests.roomDoodle.attachment.layoutPath}>
                      <img className="mk-sketch-reference" src={requests.roomDoodle.layoutImage} alt="배치 참고 그림" />
                      <figcaption className="caption">배치 참고 그림 <span className="mono">layout-ref.png</span></figcaption>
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
            <div className="panel-head center">
              <span className="eyebrow">요청문</span>
              <Button
                icon={copied === current.step ? <Icon name="check" /> : undefined}
                onClick={() => void copyText(current.markdown).then((ok) => setCopied(ok ? current.step : null))}
              >
                {copied === current.step ? '복사했습니다' : '요청문 복사'}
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
