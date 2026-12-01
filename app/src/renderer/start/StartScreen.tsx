import { Button, Icon } from '../ui'
import './start.css'

const STEPS = [
  { n: '01', title: '그림 만들기', text: '종류·이름·설명을 정하면 에이전트가 그리고, 내가 확인해 완성합니다.' },
  { n: '02', title: '움직임 다듬기', text: '완성한 그림과 동작을 나란히 보고, 프레임마다 하는 일이 맞는지 확인합니다.' },
  { n: '03', title: '게임에서 확인하기', text: '‘스킬·이펙트’에서 타격 연출을 시험하고, ‘로직 검사’에서 게임 규칙을 검사합니다.' }
]

/** Start artboard: no games yet. The one next step is 게임 폴더 추가; `problem` = why the last pick was not added. */
export function StartScreen({ problem, onAdd }: { problem: string | null; onAdd: () => void }) {
  return (
    <main className="start">
      <div className="start-inner">
        <div className="eyebrow">Workbench</div>
        <h1 className="h-sheet start-title">게임 폴더 하나로 시작합니다</h1>
        <p className="start-lead">
          <span>
            <span className="mono start-file">project.godot</span>가 있는 폴더를 고르면 그 안의 에셋과 검사 장면을 찾습니다.
          </span>
          <span>빈 폴더를 고르면 새 Godot 프로젝트를 만듭니다.</span>
        </p>
        <Button variant="primary" className="start-cta" icon={<Icon name="plus" />} onClick={onAdd}>
          게임 폴더 추가
        </Button>
        {problem && (
          <p role="alert" className="start-problem">
            {problem}
          </p>
        )}
        <ol aria-label="이 앱에서 하는 일" className="start-steps">
          {STEPS.map((step) => (
            <li key={step.n}>
              <span aria-hidden="true" className="start-step-n">
                {step.n}
              </span>
              <span className="start-step-title">{step.title}</span>
              <span className="secondary">{step.text}</span>
            </li>
          ))}
        </ol>
      </div>
    </main>
  )
}
