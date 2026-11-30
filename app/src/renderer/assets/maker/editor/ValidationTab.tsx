// 고칠 것: every problem with the skeleton (its bones to pick, its one-press fix), the side picture the picture AI
// gets, and 내 뼈대로 저장.
import type { SideSkeleton } from '../../../../shared/maker/projection'
import type { CheckProblem } from '../../../../shared/maker/skeleton3d'
import { Button } from '../../../ui'
import { partLabel } from '../helpers'
import { StickCanvas } from '../StickCanvas'

interface ValidationProps {
  problems: { mark: string; problem: CheckProblem }[]
  side: SideSkeleton
  parts: boolean
  quarter: boolean
  locked: boolean
  hidden: boolean
  /** A bone named in a problem: picked, with 선택한 뼈 open. */
  goTo: (name: string) => void
  groundAll: () => void
  /** 내 뼈대로 저장, and what it said. */
  preset: { save: () => void; message: string | null }
}

export function ValidationTab({ problems, side, parts, quarter, locked, hidden, goTo, groundAll, preset }: ValidationProps) {
  return (
    <section aria-labelledby="mk-check-h" className="mk-group-box mk-tab-panel" hidden={hidden}>
      <h2 id="mk-check-h" className="eyebrow">
        고칠 것
      </h2>
      <ul className="mk-checks">
        {problems.length === 0 && (
          <li>
            <span>고칠 것이 없습니다.</span>
          </li>
        )}
        {problems.map(({ mark, problem: p }) => (
          <li key={p.message}>
            <div className="mk-check-text">
              {p.about === undefined ? (
                <span>{p.message}</span>
              ) : (
                <span>
                  {p.about.lead}:{' '}
                  {p.about.bones.map((name, i) => (
                    <span key={name}>
                      {i > 0 && ', '}
                      <button type="button" className="mk-check-bone" title={name} onClick={() => goTo(name)}>
                        {partLabel(name)}
                      </button>
                    </span>
                  ))}
                </span>
              )}
              {p.fix !== undefined && <span className="caption">고치는 법: {p.fix}</span>}
              {p.action === 'ground' && (
                <span>
                  <Button disabled={locked} onClick={groundAll}>
                    발을 바닥에 붙이기
                  </Button>
                </span>
              )}
            </div>
            <span className="caption">{mark}</span>
          </li>
        ))}
      </ul>
      <div className="mk-side">
        <span className="eyebrow">{quarter ? '옆모습으로 뼈대 확인' : '그림 AI에 보내는 그림'}</span>
        <StickCanvas skeleton={side} box={272} label={`옆에서 본 뼈대 그림. 캔버스 ${side.canvas[0]}×${side.canvas[1]}, 바닥 ${side.groundY}.`} />
        <p className="caption">
          옆에서 본 모습을 실제 크기로 그린 것 · {side.canvas[0]}×{side.canvas[1]}px
        </p>
      </div>
      <p className="caption">
        뼈 {side.bones.length}개{parts && ` · 부위 ${side.slots.length}개`}
      </p>
      <div className="mk-actions">
        <Button onClick={preset.save}>내 뼈대로 저장</Button>
        <p className="caption">다음 캐릭터를 만들 때 ‘몸의 뼈대’에서 고를 수 있습니다.</p>
        {preset.message && <p role="status">{preset.message}</p>}
      </div>
    </section>
  )
}
