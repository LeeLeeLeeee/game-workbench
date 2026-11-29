// The editor's top: what this screen does now (or why it is locked), 뼈대 고치기 and its confirm, 기본 뼈대 모양으로
// 다시 시작, 닫기, and the 고칠 것 line always in sight.
import { characterView } from '../../../../shared/maker/spec'
import { wantsParts } from '../../../../shared/maker/steps'

import type { CheckProblem } from '../../../../shared/maker/skeleton3d'
import type { CharacterMakerView } from '../../../../shared/types'
import { Button } from '../../../ui'
import { partLabel } from '../helpers'
import type { SkeletonHistory } from './useSkeletonHistory'

interface BarProps {
  view: CharacterMakerView
  hist: Pick<SkeletonHistory, 'locked' | 'changeRefusal' | 'change' | 'saveState'>
  /** Nothing left to fix: 저장하고 디자인부터 다시 can be pressed. */
  ready: boolean
  onRestart: () => void
  onClose: () => void
  /** What must be fixed before 만들기 시작 (알림 only shows in the 고칠 것 tab). */
  fix: { problems: CheckProblem[]; open: () => void; goTo: (name: string) => void; groundAll: () => void }
}

export function SkeletonBar({ view, hist, ready, onRestart, onClose, fix }: BarProps) {
  const { locked, changeRefusal, change } = hist
  const { changing } = change
  const finished = view.job.started && view.job.current === null
  /** Beside 닫기: what closing leaves behind. */
  const barSaid = ((): string => {
    if (changing) return '닫아도 고친 것은 남습니다'
    if (hist.saveState === 'saving') return '저장 중…'
    return hist.saveState === 'saved' ? '저장됨' : ''
  })()
  const first = fix.problems.length === 0 ? null : fix.problems[0]

  const drawingView = view.camera === 'quarter'
    ? '그림 AI에는 뼈대를 비스듬히 내려다본 쿼터뷰 참조를 보냅니다.'
    : wantsParts(view.spec)
      ? '그림 AI에는 옆모습 참조를 보내고, 그 방향에서 부위를 나눕니다.'
      : characterView(view.spec) === 'three-quarter'
        ? '그림 AI에는 옆모습 참조를 보내고, 몸을 살짝 돌린 모습으로 그려 달라고 요청합니다.'
        : '그림 AI에는 옆모습 참조를 보냅니다.'

  return (
    <>
      <div className="mk-bar">
        <p role="status">
          {changing
            ? '뼈대를 고치는 중입니다. 저장하기 전까지는 이 화면에서만 바뀌고, 창을 닫았다 열어도 남아 있습니다.'
            : locked
              ? '만들기를 시작한 뒤라 뼈대가 잠겨 있습니다. ‘뼈대 고치기’를 누르면 고칠 수 있고, 저장하면 디자인 단계부터 다시 만듭니다.'
              : view.stale
                ? view.job.hint
                : `관절을 끌어 뼈대 모양을 맞추세요. 바꾸면 바로 저장됩니다. ${drawingView}`}
        </p>
        {view.locked && !changing && (
          <Button disabled={changeRefusal !== null} disabledReason={changeRefusal} onClick={change.start}>
            뼈대 고치기
          </Button>
        )}
        {(changing || !locked) && <Button onClick={onRestart}>기본 뼈대 모양으로 다시 시작</Button>}
        {changing && (
          <>
            <Button disabled={change.sending} onClick={change.discard}>
              고친 것 버리기
            </Button>
            <Button variant="primary" disabled={!ready || change.asking} disabledReason={ready ? null : '위 ‘고칠 것’ 줄에 고칠 것이 남아 있습니다'} onClick={() => change.ask(true)}>
              저장하고 디자인부터 다시
            </Button>
          </>
        )}
        <span className="caption mk-bar-said">{barSaid}</span>
        <Button variant={changing ? 'ghost' : 'primary'} onClick={onClose}>
          닫기
        </Button>
      </div>
      {change.asking && (
        <div role="alertdialog" aria-label="뼈대를 바꾸면" className="mk-bar mk-skeleton-change">
          <div>
            <p>뼈대를 바꾸면 디자인부터 다시 합니다. 지금까지 결과는 기록(이전 시도)에 남습니다.</p>
            {finished && <p>만든 애니메이션은 옛 뼈대로 만든 것이라 다시 만들어야 합니다.</p>}
            <label className="caption">
              바꾼 이유 (선택)
              <input className="input" value={change.reason} placeholder="예: 다리 8개가 서로 가로지르지 않게 다시 놓음" onChange={(e) => change.setReason(e.target.value)} />
            </label>
          </div>
          <Button disabled={change.sending} onClick={() => change.ask(false)}>
            돌아가기
          </Button>
          <Button variant="primary" disabled={change.sending} onClick={() => void change.send()}>
            디자인부터 다시
          </Button>
        </div>
      )}

      {/* 고칠 것, always in sight at the top (2026-11-22, user: "확인 탭이 어딨음?"): one line of fixed height, the first
          problem with its bones to pick and its one-press fix; all of them in the 고칠 것 tab. */}
      <div role="status" aria-label="고칠 것" className="mk-fix-line" data-fix={first !== null}>
        {first === null ? (
          <span>고칠 것 없음</span>
        ) : (
          <>
            <button type="button" className="mk-check-bone" onClick={fix.open}>
              고칠 것 {fix.problems.length}개
            </button>
            <span className="mk-fix-text" title={first.message}>
              {first.about?.lead ?? first.message}
            </span>
            {first.about?.bones.slice(0, 2).map((name) => (
              <button key={name} type="button" className="mk-check-bone" title={name} onClick={() => fix.goTo(name)}>
                {partLabel(name)}
              </button>
            ))}
            {first.about !== undefined && first.about.bones.length > 2 && <span className="caption">외 {first.about.bones.length - 2}개</span>}
            {first.action === 'ground' && (
              <Button disabled={locked} onClick={fix.groundAll}>
                발을 바닥에 붙이기
              </Button>
            )}
            <span className="caption">· 만들기 시작은 고친 뒤에 됩니다</span>
          </>
        )}
      </div>
    </>
  )
}
