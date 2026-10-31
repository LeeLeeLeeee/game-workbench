import type { WorkbenchApi } from '../shared/types'

declare global {
  interface Window {
    wb: WorkbenchApi
  }
}
