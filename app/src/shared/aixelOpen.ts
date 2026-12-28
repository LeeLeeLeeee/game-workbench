export type RoomPropForm = {
  cols: number; rows: number; heightAllowance: number; tileSize: number; view: 'side' | 'top-down' | 'quarter'
}

/**
 * M36a 「aixel에서 열기」: the game asks aixel to open one of its screens (aixel src/shared/openRequest.ts).
 * The renderer names what to open in game terms; the main process finds the aixel ID and the library.
 */
export type AixelOpenTarget = { library?: string } & (
  /** An aixel-managed registered asset (its own screen in aixel). */
  | { screen: 'asset'; assetId: string; /** Pick this game as the one to send to. */ sendHere?: boolean }
  /** An aixel-managed effect of the game, by its id under assets/effects (aixel opens its value editor). */
  | { screen: 'effect'; effectId: string }
  /** A registered character's motions; `motion` is shown when the character has it. */
  | { screen: 'motions'; character: string; motion?: string }
  | { screen: 'new-prop'; room: string; name: string; request: string; form: RoomPropForm }
  /** 경로 그리기. */
  | { screen: 'path' }
)

/**
 * `opened`: handed to the aixel already running. `started`: aixel was not running and is starting (its window opens
 * the screen). `not-managed`: the asset has no aixel ID (made before aixel). `problem`: why not, and what to do.
 */
export type AixelOpenResult =
  | { status: 'opened' | 'started'; message: string }
  | { status: 'not-managed'; message: string }
  | { status: 'problem'; message: string }
