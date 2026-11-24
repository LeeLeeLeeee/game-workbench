import { useAgentSettings } from '../wb/AgentSettingsContext'

/** 확정하면 자동으로 이어서 실행 (설정 › 에이전트), read when the screen opens and again whenever 설정 saves; off until known. */
export function useAutoContinue(): boolean {
  return useAgentSettings()?.settings.autoContinue ?? false
}
