import { useState } from 'react'
import { Button } from './Button'
import './agent-handoff.css'

export interface HandoffCommands { codex: string; claude: string; prompt?: string }

/** Saving a request is deliberately separate from executing it in an agent. */
export function AgentHandoff({ commands, returnTo = '결과가 저장되면 이 화면으로 돌아와 그림을 확인하세요.' }: {
  commands: HandoffCommands; returnTo?: string
}) {
  const [notice, setNotice] = useState('')
  const copy = async (value: string): Promise<void> => {
    try { await navigator.clipboard.writeText(value); setNotice('복사했습니다. 에이전트에 전달해 실행하세요.') }
    catch { setNotice('클립보드에 복사하지 못했습니다. 아래 내용을 직접 복사하세요.') }
  }
  return <section className="agent-handoff" aria-label="에이전트에게 전달">
    <div className="handoff-head"><h2 className="h-card">에이전트에게 전달</h2><span className="caption">요청 저장 완료 · 실행 대기</span></div>
    <p className="caption">아래 실행 방법 중 하나를 선택하세요.</p>
    <div className="handoff-grid">
      {commands.prompt && <div><span className="handoff-number">A</span><strong>현재 대화에서 실행</strong><p className="caption">현재 대화 중인 에이전트에 붙여 넣으세요.</p><Button variant="primary" onClick={() => void copy(commands.prompt!)}>작업 지시 복사</Button></div>}
      <div><span className="handoff-number">{commands.prompt ? 'B' : 'A'}</span><strong>터미널에서 실행</strong><p className="caption">사용하는 에이전트의 명령 하나를 실행하세요.</p><div className="handoff-actions">{(['codex', 'claude'] as const).map((agent) => <Button key={agent} onClick={() => void copy(commands[agent])}>{agent === 'codex' ? 'Codex' : 'Claude'} 명령 복사</Button>)}</div></div>
      <div><span className="handoff-number">↳</span><strong>실행 후 돌아오기</strong><p className="caption">{returnTo}</p><p className="caption">저장·복사만으로 에이전트가 실행되지는 않습니다.</p></div>
    </div>
    {notice && <p role="status" className="caption">{notice}</p>}
    <details><summary>전달 내용 보기</summary>{commands.prompt && <pre>{commands.prompt}</pre>}<p className="caption">Codex</p><pre>{commands.codex}</pre><p className="caption">Claude Code</p><pre>{commands.claude}</pre></details>
  </section>
}
