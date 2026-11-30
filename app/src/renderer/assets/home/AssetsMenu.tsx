import { AssetsTab, type AssetLocation } from '../AssetsTab'
import { AssetPage } from './AssetPage'
import { AssetsHome, type ListMemory } from './AssetsHome'
import { NewAsset } from './NewAsset'
import { SoundPage } from '../sound/SoundPage'

/** Where 에셋 is: the list, 새 에셋 (or a draft), one made asset, or a registered asset's player. */
export type AssetsRoute =
  | { view: 'home' }
  | { view: 'new'; draft: string | null; initialKind?: 'prop' }
  /** `notice`: what 새 에셋 has to say on arrival (e.g. why the agent did not start). */
  | { view: 'make'; char: string; notice?: string | null }
  | { view: 'registered'; name: string; location: AssetLocation | null }
  | { view: 'sound'; id: string }

/** 에셋 (2026-11-14): 에셋 목록 → 에셋 한 장 · 새 에셋 · 등록 에셋. */
export function AssetsMenu({ gameId, route, onRoute, onGym, onOpenSettings, memory }: {
  gameId: string; route: AssetsRoute; onRoute: (route: AssetsRoute) => void
  /** The list's search, filter and last card (kept by App across these screens). */
  memory: ListMemory
  /** `palette`: the settings window opens on its 게임 팔레트 tab (PaletteCard's 게임 팔레트 설정). */
  onGym: (location: AssetLocation) => void; onOpenSettings: (tab?: 'palette') => void
}) {
  const home = (): void => onRoute({ view: 'home' })
  const newProp = (): void => onRoute({ view: 'new', draft: null, initialKind: 'prop' })
  if (route.view === 'sound') return <SoundPage key={route.id} gameId={gameId} id={route.id} onBack={home} />
  if (route.view === 'new') return <NewAsset gameId={gameId} draft={route.draft} initialKind={route.initialKind} onBack={home} onOpen={(char, notice) => onRoute({ view: 'make', char, notice })} />
  if (route.view === 'make') return <AssetPage key={route.char} gameId={gameId} char={route.char} notice={route.notice ?? null} onBack={home} onDeleted={home} onNewProp={newProp} onOpenMaterial={(char) => onRoute({ view: 'make', char })} onOpenSettings={onOpenSettings}
    onEdit={() => onRoute({ view: 'new', draft: route.char })} onRegistered={(name) => onRoute({ view: 'registered', name, location: null })} />
  if (route.view === 'registered') return <AssetsTab gameId={gameId} initialCharacter={route.name} initialLocation={route.location}
    onGym={onGym} onOpenSettings={onOpenSettings} onLibrary={home} onNewProp={newProp} onMake={(char) => onRoute({ view: 'make', char })} />
  return <AssetsHome gameId={gameId} onNew={() => onRoute({ view: 'new', draft: null })} onMake={(char) => onRoute({ view: 'make', char })}
    onDraft={(char) => onRoute({ view: 'new', draft: char })} onRegistered={(name) => onRoute({ view: 'registered', name, location: null })} onSound={(id) => onRoute({ view: 'sound', id })} onOpenSettings={onOpenSettings} memory={memory} />
}
