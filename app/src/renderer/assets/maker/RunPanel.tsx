import { useState } from 'react'
import type { MakerView } from '../../../shared/types'
import { Button, Icon } from '../../ui'
import { AgentHandoff, type AgentSelection } from '../../ui/AgentHandoff'

/** Clipboard write; the caller shows 복사했습니다 only when it worked. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

export function CopyCommandButton({ command, label }: { command: string; label: string }) {
  const [copied, setCopied] = useState<boolean | null>(null)
  return (
    <>
      <Button icon={copied ? <Icon name="check" /> : undefined} onClick={() => void copyText(command).then(setCopied)}>{label}</Button>
      {copied !== null && <span role="status" className="caption">{copied ? '복사했습니다' : '복사하지 못했습니다'}</span>}
    </>
  )
}

/** Saving requests or decisions never starts either agent: 실행 here or the copied commands do. Both screens use the same panel. */
export function RunPanel({ gameId, char, commands, compact = false, progressed = true, onOpenSettings, selection, showDestination, startInHead = false }: { gameId: string; char: string; commands: MakerView['runCommands']; selection: AgentSelection; showDestination: boolean; compact?: boolean; progressed?: boolean; onOpenSettings?: () => void; startInHead?: boolean }) {
  return <AgentHandoff selection={selection} showDestination={showDestination} commands={commands} target={{ kind: 'make', gameId, char }} compact={compact} progressed={progressed} onOpenSettings={onOpenSettings} startInHead={startInHead} returnTo="후보 선택·확정이 필요해지면 이 제작 화면에서 이어서 확인하세요. 결과는 자동으로 갱신됩니다." />
}
