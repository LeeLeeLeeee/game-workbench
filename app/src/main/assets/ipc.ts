import { getGame } from '../config'
import { handle } from '../context'
import { getCharacter, listCharacters, setAssetJudgment, setAssetMemo, setFps } from './scan'

/** Assets tab methods: listCharacters, getCharacter, setAssetJudgment, setAssetMemo, setFps. */
export function registerAssetsIpc(): void {
  handle('listCharacters', (gameId) => listCharacters(getGame(gameId).path))
  handle('getCharacter', (gameId, character) => getCharacter(getGame(gameId).path, character))
  handle('setAssetJudgment', (gameId, character, motion, verdict, memo) =>
    setAssetJudgment(getGame(gameId).path, character, motion, verdict, memo)
  )
  handle('setAssetMemo', (gameId, character, motion, memo) => setAssetMemo(getGame(gameId).path, character, motion, memo))
  handle('setFps', (gameId, character, motion, fps) => setFps(getGame(gameId).path, character, motion, fps))
}
