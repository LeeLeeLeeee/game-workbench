import type { AgentSettings } from '../../src/shared/agents'

/**
 * Agent settings for e2e games that are not about the runner: no automatic runs after a decision, no OS notifications,
 * and CLI paths that do not exist, so no real claude / codex can start from a test.
 */
export const MANUAL_AGENTS: AgentSettings = { defaultAgent: 'claude', claudePath: '/nonexistent/claude', codexPath: '/nonexistent/codex', autoContinue: false, notify: false }
