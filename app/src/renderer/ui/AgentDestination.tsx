import type { ReactNode } from 'react'
import { AGENT_IDS, AGENT_LABELS, type AgentAccount, type AgentId, type AgentSettingsView } from '../../shared/agents'
import { useAgentSettings, useAgentSettingsHub } from '../wb/AgentSettingsContext'
import { Button } from './Button'
import type { AgentSelection } from './AgentHandoff'

export const useDestination = useAgentSettings

export const inheritedAccountLabel = (account?: AgentAccount): string => account ? `${account.name} (따로 고르지 않음)` : '기본 계정'

function destinationDetails(view: AgentSettingsView, agent: AgentId) {
  const s = view.settings
  const accounts = view.accounts?.filter((a) => a.kind === agent)
  const selected = accounts?.find((a) => a.name === s[`${agent}Account`])
  const inherited = accounts?.find((a) => a.inherited)
  return {
    account: selected || inherited ? `계정 ${selected?.name ?? inheritedAccountLabel(inherited)}` : '기본 계정',
    model: `모델 ${s[`${agent}Model`] || '기본값'}`,
    effort: `깊이 ${s[`${agent}Effort`] || '기본값'}`
  }
}

export function AgentSettingsDescription({ view }: { view: AgentSettingsView }) {
  const { defaultAgent, autoContinue } = view.settings
  const { account, model, effort } = destinationDetails(view, defaultAgent)
  const action = autoContinue ? `확정하면 ${AGENT_LABELS[defaultAgent]}가 자동으로 이어서 합니다`
    : `자동 실행이 꺼져 있습니다. 실행을 누르면 ${AGENT_LABELS[defaultAgent]}가 작업을 시작합니다`
  return <p className="field-help">{action} · {account} · {model} · {effort}</p>
}

export function AgentPicker({ agent, onSelect, busy = false }: { agent: AgentId | null; onSelect: (agent: AgentId) => void; busy?: boolean }) {
  return <select className="input" aria-label="실행할 에이전트" value={agent ?? ''} disabled={busy || agent === null} onChange={(e) => onSelect(e.target.value as AgentId)}>
    {AGENT_IDS.map((id) => <option key={id} value={id}>{AGENT_LABELS[id]}</option>)}
  </select>
}

export function Destination({ view, manual, picker, onChange }: { view: AgentSettingsView; manual?: AgentId | null; picker?: ReactNode; onChange?: () => void }) {
  const agent = manual ?? view.settings.defaultAgent
  const { account, model, effort } = destinationDetails(view, agent)
  return <div className="handoff-destination">
    <span>{view.settings.autoContinue ? '자동 실행 켜짐' : '자동 실행 꺼짐'}</span>
    {picker ?? <span>{AGENT_LABELS[agent]}</span>}
    <span>{account}</span><span>{model}</span><span>{effort}</span>
    {onChange && <Button onClick={onChange}>바꾸기</Button>}
  </div>
}

export function DecisionDestination({ manual, selection }: { manual?: AgentId | null; selection?: AgentSelection }) {
  const view = useDestination()
  const hub = useAgentSettingsHub()
  if (!view) return null
  const picker = selection && <AgentPicker agent={manual ?? view.settings.defaultAgent} onSelect={selection[1]} />
  return <Destination view={view} manual={manual} picker={picker} onChange={hub.openAgentSettings} />
}
