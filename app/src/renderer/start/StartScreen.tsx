import { Button, Icon } from '../ui'
import './start.css'

export function StartScreen({ problem, onAdd }: { problem: string | null; onAdd: () => void }) {
  return (
    <main className="start">
      <div className="start-inner">
        <h1 className="h-sheet start-title">게임 폴더 추가</h1>
        <p className="start-lead">
          <span><span className="mono start-file">project.godot</span>가 있는 게임 폴더</span>
          <span>새 Godot 게임을 만들 빈 폴더</span>
        </p>
        <Button variant="primary" className="start-cta" style={{ minHeight: 36 }}
          icon={<Icon name="plus" />} onClick={onAdd}>
          {problem ? '다시 시도' : '게임 폴더 추가'}
        </Button>
        <p role={problem ? 'alert' : undefined} className="start-problem" style={{ minBlockSize: '3em' }}>{problem}</p>
      </div>
    </main>
  )
}
