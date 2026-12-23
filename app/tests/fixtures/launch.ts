import { _electron as electron, type ElectronApplication } from '@playwright/test'
import { join } from 'node:path'

const APP_DIR = join(__dirname, '..', '..')

/** The app's environment on its own user data folder. The dev server's URL is left out, so it always opens `out/`. */
export function appEnv(userData: string, env: Record<string, string> = {}): Record<string, string> {
  const { ELECTRON_RENDERER_URL: _devUrl, ...inherited } = process.env
  return { ...inherited as Record<string, string>, WB_USER_DATA: userData, ...env }
}

export function launchApp(userData: string, { args = [], cwd = APP_DIR, env }: {
  args?: string[]; cwd?: string; env?: Record<string, string>
} = {}): Promise<ElectronApplication> {
  return electron.launch({ args: [...args, '.'], cwd, env: appEnv(userData, env) })
}
