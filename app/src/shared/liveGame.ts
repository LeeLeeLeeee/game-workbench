// A game window the app keeps open (W203). The app starts the game with LIVE_ARGS; only then does the game show
// 「이 방 처음부터」 and write LIVE_FILE (godot/addons/workbench_play/live_game.gd). A game started any other way does neither.

/** Put last on Godot's command line: what follows `--` is for the game. */
export const LIVE_ARGS = ['--', '--workbench-live'] as const

/** Inside the game folder. Written whole and renamed over the old one, and left behind when the game closes. */
export const LIVE_FILE = '.workbench/live.json'

/** The values the open game plays with: read when a room first needs them, and again only by 「이 방 처음부터」. */
export interface LiveGame {
  version: 1
  /** The game's process. A file with another pid is left from a game that is closed. */
  pid: number
  /** ISO time (UTC) the values were read: at the start, then at each 「이 방 처음부터」 that could read them all. */
  at: string
  /**
   * What is in use, by path inside the game: every skill.json, asset.json and item.json read so far and
   * workbench-{skills,characters,weapons,statuses}.json. `sha256` is of the file's bytes as read. `data` is the content,
   * left out for asset.json. A file the game could never read is not here.
   */
  files: Record<string, { sha256: string; data?: unknown }>
  /** asset.json files whose pictures changed size or count: the old ones stay in use until the game is opened again. */
  reopen: string[]
  /** The last read that failed; `files` is then what was in use before. null once all could be read. */
  failed: { at: string; files: { path: string; /** 「파일이 중간에서 끊겼습니다」 */ why: string }[] } | null
}
