import type { BrowserWindowConstructorOptions } from 'electron'

/**
 * W57a: `QUIET_WINDOW=1` (set by the window checks, and by a teammate who opens the app just to look) starts the
 * workbench without taking the person's focus: no Dock icon, no coming to the front, the window shown without
 * activating, fully transparent and letting clicks through. Without it the app behaves as before. aixel reads the
 * same name.
 */
export interface QuietWindow {
  quiet: boolean
  /** macOS activation policy to set before the app is ready; null keeps the default. */
  activationPolicy: 'accessory' | null
  /** Merged into the main window's options. */
  windowOptions: BrowserWindowConstructorOptions
}

export function quietWindow(env: NodeJS.ProcessEnv): QuietWindow {
  if (env.QUIET_WINDOW !== '1') return { quiet: false, activationPolicy: null, windowOptions: {} }
  return { quiet: true, activationPolicy: 'accessory', windowOptions: { show: false, opacity: 0 } }
}
