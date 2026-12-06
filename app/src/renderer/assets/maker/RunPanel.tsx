import type { JobStep } from '../../../shared/maker/job'
import type { MakerView } from '../../../shared/types'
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

/** Saving requests or decisions never starts either agent: 실행 here or the copied commands do. Both screens use the same panel. */
export function RunPanel({ gameId, char, commands, compact = false, progressed = true, makerStep, onOpenSettings, selection, showDestination, startInHead = false, startBlocked = false, hidePromptCopy = false }: { gameId: string; char: string; commands: MakerView['runCommands']; selection: AgentSelection; showDestination: boolean; compact?: boolean; progressed?: boolean; makerStep?: JobStep | null; onOpenSettings?: () => void; startInHead?: boolean; startBlocked?: boolean; hidePromptCopy?: boolean }) {
  return <AgentHandoff hidePromptCopy={hidePromptCopy} selection={selection} showDestination={showDestination} commands={commands} target={{ kind: 'make', gameId, char }} compact={compact} progressed={progressed} makerStep={makerStep} onOpenSettings={onOpenSettings} startInHead={startInHead} startBlocked={startBlocked} returnTo="후보 선택·확정이 필요해지면 이 제작 화면에서 이어서 확인하세요. 결과는 자동으로 갱신됩니다." />
}
