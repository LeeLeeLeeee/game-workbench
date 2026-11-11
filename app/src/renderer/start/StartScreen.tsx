import { Button, Icon } from '../ui'
import './start.css'

const STEPS = [
  { n: '01', title: '그림 만들기', text: '제작 기준을 정하고, 에이전트와 그림을 완성합니다.' },
  { n: '02', title: '움직임 다듬기', text: '기준 그림과 동작을 비교하고 프레임 의도를 검토합니다.' },
  { n: '03', title: '게임에서 확인하기', text: 'Gym에서 로직을 검사하고 타격 연출을 실험합니다.' }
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
            <span className="mono start-file">project.godot</span>가 있는 폴더를 고르면 에셋과 Gym 항목을 찾습니다.
          </span>
          <span>나머지 설정은 비워 둘 수 있습니다.</span>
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
