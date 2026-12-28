import type { GameEntry } from './contracts/shell'

/** Only homonyms get a display label. Never write this back to a game or its profile. */
export function duplicateGameLabels(games: readonly Pick<GameEntry, 'id' | 'name' | 'displayName' | 'path'>[]): Map<string, string> {
  const groups = new Map<string, { id: string; folders: string[] }[]>()
  for (const game of games) {
    const name = game.displayName ?? game.name
    const group = groups.get(name) ?? []
    group.push({ id: game.id, folders: game.path.split(/[\\/]/).filter(Boolean) })
    groups.set(name, group)
  }

  const labels = new Map<string, string>()
  for (const [name, group] of groups) {
    if (group.length < 2) continue
    for (const game of group) {
      let depth = 1
      const suffix = (folders: string[]) => folders.slice(-depth).join('/')
      while (depth < game.folders.length && group.some(other => other !== game && suffix(other.folders) === suffix(game.folders))) depth++
      labels.set(game.id, `${name} · ${suffix(game.folders)}`)
    }
  }
  return labels
}
