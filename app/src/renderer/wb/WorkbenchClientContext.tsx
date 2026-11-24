import { createContext, useContext } from 'react'
import type { WorkbenchApi } from '../../shared/types'

/** The app API screens talk to. Without a provider it is the preload's `window.wb`; tests can provide their own. */
export const WorkbenchClientContext = createContext<WorkbenchApi | null>(null)

export const useWb = (): WorkbenchApi => useContext(WorkbenchClientContext) ?? window.wb
