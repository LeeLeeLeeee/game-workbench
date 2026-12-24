/**
 * The pixel fonts the app can put in a game (app/resources/fonts/<id>). All three are under the SIL Open Font License
 * 1.1, read in their own repositories on 2026-12-24: they may be sold inside a game, not by themselves, and each copy
 * carries the copyright notice and the licence (OFL.txt, and font.json, which a finished game keeps).
 */
export interface GameFont {
  id: string
  name: string
  file: string
  /** The height it was drawn at: only whole multiples of it stay sharp. */
  px: number
  /** At `px`, from the font file. */
  ascent: number
  descent: number
  version: string
  source: string
  copyright: string
  /** Where its letter shapes come from, in the words of its README. */
  origin: string
}

export const FONT_TERMS = '게임에 넣어 팔 수 있습니다. 글꼴 파일만 따로 팔 수는 없습니다. 저작권 표시와 조건 글은 앱이 글꼴과 함께 게임에 넣습니다.'
const NINTENDO = '일부 한글 모양이 닌텐도 DS 글꼴에서 왔다고 만든 이가 밝혔습니다.'

export const GAME_FONTS: readonly GameFont[] = [
  { id: 'neodgm', name: 'Neo둥근모', file: 'neodgm.ttf', px: 16, ascent: 12, descent: 4, version: '1.601', source: 'https://github.com/neodgm/neodgm',
    copyright: 'Copyright (c) 2017-2024, Eunbin Jeong (Dalgona.) <project-neodgm@dalgona.dev>', origin: '1990년대에 누구나 쓰도록 공개된 둥근모꼴을 옮긴 글꼴입니다.' },
  { id: 'galmuri11', name: '갈무리11', file: 'Galmuri11.ttf', px: 12, ascent: 12, descent: 2, version: '2.40.4', source: 'https://github.com/quiple/galmuri',
    copyright: 'Copyright (c) 2019–2025 Lee Minseo (quiple@quiple.dev)', origin: NINTENDO },
  { id: 'galmuri9', name: '갈무리9', file: 'Galmuri9.ttf', px: 10, ascent: 10, descent: 1, version: '2.40.4', source: 'https://github.com/quiple/galmuri',
    copyright: 'Copyright (c) 2019–2025 Lee Minseo (quiple@quiple.dev)', origin: NINTENDO }
]
export const BASIC_FONT = 'neodgm'
/** Offered in words when the text of a larger font does not fit a small screen. */
export const SMALL_FONT = 'galmuri11'
export const gameFont = (id: string | undefined): GameFont | undefined => GAME_FONTS.find((font) => font.id === id)
