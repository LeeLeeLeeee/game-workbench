import type { wallAddonNeeds } from './maker/topWalls'

export type GymPlayConnectionAction = 'pick-scene' | 'open-guide'
export interface PlayVerified { runId: string; skillId: string; caseId: string; at: string }
export interface GymPlayConnection {
  gym: { copied: boolean; enabled: boolean; old: boolean }
  runtimeInstalled: boolean
  scene: string | null
  verified: (PlayVerified & { skillName: string | null }) | null
  legacyWired?: boolean
  wiring: { experiment: string } | null
  ready: boolean
  problem?: string
}
export type GymPlayConnectionResult = { ok: true; connection: GymPlayConnection } | { ok: false; message: string }
/**
 * The game's addons/workbench_play against the app's, scripts first. `old`: files missing, from an earlier app version,
 * or edited with a lower `*_API` marker (map.gd's LIGHT_API). `edited`: files that match no app version, which an
 * update overwrites. `token`: the files as read, passed back with the update so it stops if they changed since.
 * Map loader capabilities are read from the installed script.
 * `backup`: the newest folder in the game holding an add-on an update replaced.
 */
export interface PlayAddonState {
  installed: boolean; skillPath: boolean; outsideFloor: boolean; roomPictures: boolean; portraits: boolean; bubbles?: boolean; talkBodies?: boolean; talkAfter?: boolean; idleBodies?: boolean; /** The *_API marks of its screen_layout.gd. */ screenApis?: string[]; propLayers: boolean; propLight?: boolean; timedProps?: boolean; effectLayers: boolean; groundMotion: boolean; roomGoal: boolean; roomArrival?: boolean; roomEffects?: boolean; roomSound: boolean; quarterFloor: boolean; bossHands: boolean; old: string[]; edited: string[]; token: string; backup?: string
  wallApis: ReturnType<typeof wallAddonNeeds>
  /** side_fight.gd hurts the hero that touches an enemy set to it. */
  touch: boolean
  goalTime?: boolean
  task?: boolean
  waves?: boolean
  threadSound?: boolean
  actionEffect?: boolean
  stitch?: boolean
  footpath?: boolean
  nearMiss: boolean
  /** room_objects.gd draws the stand-in item. */
  standinItems?: boolean
  trail: boolean
  walk: boolean
  trailViews: boolean
  shadowFreeRoom: boolean
  /** pixel_screen.gd shows a screen of 960×540 or more that was chosen on the game map. */
  ownScreen: boolean
  /** workbench_play.gd puts the status of a skill on whom it hits. */
  status: boolean
  /** It also plays a status made from an effect (status.effect). */
  hitMs: boolean
  noLaunch: boolean
  follow: boolean
  slip: boolean
  standLine: boolean
  touchPickup: boolean
  shadowLift: boolean
  flatShadows: boolean
  launch: boolean
  returnTarget: boolean
  statusEffect: boolean
  /** workbench_play.gd shakes and flashes as a skill says. */
  screenFeel: boolean
  /** The add-on plays sounds of several files, sounds on cuts and room music. */
  sounds: boolean
  /**
   * An update that stopped between moving the old add-on out and the full check of the new one. `restorable`: the
   * journal and its folders can be trusted and the user can press 되돌리기; otherwise `problem` says why and how to put
   * the old add-on back by hand. Nothing is moved until the user asks.
   */
  interrupted?: { backup?: string; restorable: boolean; problem?: string }
}
export function skillNamesAddonProblem(state: PlayAddonState): string | undefined {
  if (state.interrupted) return '애드온 바꾸기가 중간에 멈췄습니다. 되돌린 뒤 맡기세요.'
  if (!state.installed) return '게임에 실행 애드온이 없습니다. 앱의 애드온을 넣은 뒤 맡기세요.'
  if (!state.skillPath) return '실행 애드온이 옛 판이라 `Assets.skill_path`가 없습니다. 앱 것으로 바꾼 뒤 맡기세요.'
  if (state.old.length) return '실행 애드온이 옛 판입니다. 앱 것으로 바꾼 뒤 맡기세요.'
}

/**
 * `backup`: the folder in the game that now holds the replaced add-on (its `workbench_play` folder), when there was one.
 * A failure carries `state` when the files changed since they were shown or still differ afterwards.
 */
export type PlayAddonUpdateResult = { ok: true; backup?: string; state: PlayAddonState; warning?: string } | { ok: false; message: string; state?: PlayAddonState }
