import { useEffect, useState } from 'react'
import { DIRECTIONS, directionSide } from '../../../shared/maker/requests'
import type { StepId } from '../../../shared/maker/steps'
import { requestStepLabel } from '../../../shared/maker/stages'
import type { FinishedMaterial } from '../../../shared/maker/tileset'
import type { MakerRequestsView, MakerView } from '../../../shared/types'
import { errorText } from '../../input'
import { Badge, Button, Icon } from '../../ui'
import { gateName } from './helpers'
import { copyText, RunPanel } from './RunPanel'
import { StickCanvas } from './StickCanvas'
import { TilesetGuide } from './TilesetSetup'

interface RequestProps {
  gameId: string
  view: MakerView
  onSent: () => void
  onProgress: () => void
}

/** The list rows: a step, or the 8방향 file beside them. */
type RequestPick = StepId | 'directions'

/** 요청: preview and save the request files, then show the two manual ways to run an agent. */
export function RequestPreview({ gameId, view, onSent, onProgress }: RequestProps) {
  const [requests, setRequests] = useState<MakerRequestsView | null>(null)
  const [selected, setSelected] = useState<RequestPick>('01-design')
  const [problems, setProblems] = useState<string[]>([])
  const [copied, setCopied] = useState<RequestPick | null>(null)
  const [busy, setBusy] = useState(false)
  const [materials, setMaterials] = useState<FinishedMaterial[]>([])
  const { job, spec } = view
  const frozen = view.locked || view.fileProblem !== null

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

  const send = async (): Promise<void> => {
    setBusy(true)
    try {
      const result = await window.wb.makerSend(gameId, view.char)
      setProblems(result.ok ? [] : result.problems.map((p) => p.message))
      if (result.ok) onSent()
    } catch (e) {
      setProblems([errorText(e)])
    } finally {
      setBusy(false)
    }
  }

  const steps = requests?.requests.steps ?? []
  const directions = requests?.requests.directions ?? null
  const current = selected === 'directions' ? undefined : (steps.find((s) => s.step === selected) ?? steps[0])
  const blocked = view.sendProblems[0]?.message ?? null
  const colors = spec.criteria.palette.colors

  return (
    <>
      <div className="mk-bar">
        <p role="status">
          {view.stale
            ? job.hint
            : job.started
            ? '저장한 요청으로 제작을 시작했습니다. 제작 화면에서 확인하세요.'
            : job.sent
              ? '요청을 저장했습니다. 아직 아무도 실행하지 않았습니다. 아래 둘 중 한 곳에서 실행하세요.'
              : `요청문 ${steps.length}개를 만들었습니다. 확인하고 저장하세요.`}
        </p>
        {job.sent && !frozen && (
          <Button variant={view.stale ? 'primary' : 'ghost'} disabled={busy || blocked !== null} onClick={() => void send()}>
            다시 저장
          </Button>
        )}
        {job.sent ? (
          <Button onClick={onProgress}>
            제작 보기
            <Icon name="chevronRight" />
          </Button>
        ) : (
          <Button variant="primary" disabled={frozen || busy || blocked !== null} disabledReason={blocked} onClick={() => void send()}>
            요청 저장
          </Button>
        )}
      </div>
      {(spec.kind === 'tileset' || spec.kind === 'map') && blocked && problems.length === 0 && <p className="mk-tileset-problems" role="alert">{blocked}</p>}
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
          {directions && (
            <button type="button" className="list-row" aria-current={selected === 'directions' ? 'true' : undefined} onClick={() => setSelected('directions')}>
              <span className="list-row-name">8방향</span>
              <span className="caption">따로</span>
            </button>
          )}
        </section>

        <div className="mk-request-preview">
        {job.sent && !job.started && !view.stale && <RunPanel commands={view.runCommands} />}
        {selected === 'directions' && directions && 'skeleton' in spec && (
          <section aria-labelledby="mk-dir-title" className="panel">
            <div className="panel-head">
              <h2 id="mk-dir-title" className="h-card">
                8방향
              </h2>
            </div>
            <p className="caption">
              고른 디자인을 방향마다 다시 그리게 하는 별도 요청입니다. 기본 제작에는 들어가지 않습니다. 방향마다 아래 참조 그림과 고른 디자인을 함께 붙입니다.
            </p>
            <div className="mk-attach">
              <span className="eyebrow">방향마다 붙이는 참조 그림</span>
              <div className="mk-directions">
                {DIRECTIONS.map((d) => (
                  <figure key={d.id}>
                    <StickCanvas skeleton={directionSide(spec, d)} box={96} label={`${d.label} 참조 그림`} />
                    <figcaption className="caption">
                      <span className="mono">{d.id.toUpperCase()}</span> · {d.label}
                    </figcaption>
                  </figure>
                ))}
              </div>
            </div>
            <div className="panel-head center">
              <span className="eyebrow">요청문</span>
              <Button
                icon={copied === 'directions' ? <Icon name="check" /> : undefined}
                onClick={() => void copyText(directions.markdown).then((ok) => setCopied(ok ? 'directions' : null))}
              >
                {copied === 'directions' ? '복사했습니다' : '요청문 복사'}
              </Button>
            </div>
            <details>
              <summary>자세히</summary>
              <p className="caption mono">{view.dir}/{directions.file}</p>
              <pre className="mk-pre mono" tabIndex={0} aria-label="8방향 요청문 내용">{directions.markdown}</pre>
            </details>
          </section>
        )}

        {current && (
          <section aria-labelledby="mk-req-title" className="panel">
            <div className="panel-head">
              <h2 id="mk-req-title" className="h-card">
                {requestStepLabel(current.step, job.kind)}
              </h2>
            </div>
            {current.step === '01-design' && (view.skeleton || spec.kind === 'tileset' || colors.length > 0) && (
              <div className="mk-attach">
                <span className="eyebrow">붙이는 것</span>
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
                    <StickCanvas skeleton={view.skeleton} box={120} label="막대 인형 참조 그림" />
                    <figcaption className="caption">
                      막대 인형
                    </figcaption>
                  </figure>}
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
