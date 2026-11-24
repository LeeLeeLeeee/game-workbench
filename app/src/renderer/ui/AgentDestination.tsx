import { AGENT_LABELS, type AgentAccount, type AgentId, type AgentSettingsView } from '../../shared/agents'
import { useAgentSettings, useAgentSettingsHub } from '../wb/AgentSettingsContext'
import { Button } from './Button'

export const useDestination = useAgentSettings

export const inheritedAccountLabel = (account?: AgentAccount): string => account ? `${account.name} (따로 고르지 않음)` : '기본 계정'

/** `onChange` shows 바꾸기, which opens 설정 › 에이전트. */
export function Destination({ view, manual, onChange }: { view: AgentSettingsView; manual?: AgentId | null; onChange?: () => void }) {
  const s = view.settings
  const describe = (agent: AgentId): string => {
    const accounts = view.accounts?.filter((a) => a.kind === agent)
    const selected = accounts?.find((a) => a.name === s[`${agent}Account`])
    const inherited = accounts?.find((a) => a.inherited)
    const account = selected || inherited ? `계정 ${selected?.name ?? inheritedAccountLabel(inherited)}` : '기본 계정'
    return `${account} · 모델 ${s[`${agent}Model`] || '기본값'} · 깊이 ${s[`${agent}Effort`] || '기본값'}`
  }
  const run = manual ?? s.defaultAgent
  return <p className="field-help">{s.autoContinue ? `확정하면 ${AGENT_LABELS[s.defaultAgent]}가 자동으로 이어서 합니다 · ${describe(s.defaultAgent)}` : '자동 실행이 꺼져 있습니다.'}
    {(!s.autoContinue || run !== s.defaultAgent) && ` 실행을 누르면 ${AGENT_LABELS[run]}가 작업을 시작합니다 · ${describe(run)}`}
    {onChange && <> <Button onClick={onChange}>바꾸기</Button></>}
  </p>
}

export function DecisionDestination({ manual }: { manual?: AgentId | null }) {
  const view = useDestination()
  const hub = useAgentSettingsHub()
  return view && <Destination view={view} manual={manual} onChange={hub.openAgentSettings} />
}
