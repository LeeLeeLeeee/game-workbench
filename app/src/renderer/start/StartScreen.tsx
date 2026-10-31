import { Button, Icon } from '../ui'
import './start.css'

const STEPS = [
  { n: '01', title: '에셋', text: '캐릭터 동작을 재생하고 판단을 남깁니다.' },
  { n: '02', title: 'gym', text: '맵 위에서 로직을 직접 해 보고 저장합니다.' },
  { n: '03', title: '다시 돌리기', text: '코드를 고친 뒤 같은 입력으로 확인합니다.' }
]

/** Start artboard: no games yet. The one next step is 게임 폴더 추가. */
export function StartScreen({ onAdd }: { onAdd: () => void }) {
  return (
    <main className="start">
      <div className="start-inner">
        <div className="eyebrow">Workbench</div>
        <h1 className="h-sheet start-title">게임 폴더 하나로 시작합니다</h1>
        <p className="start-lead">
          <span>
            <span className="mono start-file">project.godot</span>가 있는 폴더를 고르면 캐릭터와 gym 항목을 찾습니다.
          </span>
          <span>나머지 설정은 비워 둘 수 있습니다.</span>
        </p>
        <Button variant="primary" className="start-cta" icon={<Icon name="plus" />} onClick={onAdd}>
          게임 폴더 추가
        </Button>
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
