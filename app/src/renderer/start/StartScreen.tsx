import { Button, Icon } from '../ui'
import './start.css'

const STEPS = [
  { title: '게임에 보내기', text: 'aixel에서 에셋을 만들고 확정한 뒤 「게임에 보내기」로 내보냅니다.' },
  { title: '가져와 놓기', text: '「aixel에서 가져오기」로 묶음을 설치하고 방에 놓습니다.' },
  { title: 'Godot에서 해 보기', text: '방 편집에서 「Godot에서 해 보기」를 눌러 방을 실행합니다.' }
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
            <li key={step.title}>
              <span className="start-step-title">{step.title}</span>
              <span className="secondary">{step.text}</span>
            </li>
          ))}
        </ol>
      </div>
    </main>
  )
}
