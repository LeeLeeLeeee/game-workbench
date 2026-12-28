/// <reference path="../../fonts.d.ts" />
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import galmuri11 from '../../../../resources/fonts/galmuri11/Galmuri11.ttf?url'
import galmuri9 from '../../../../resources/fonts/galmuri9/Galmuri9.ttf?url'
import neodgm from '../../../../resources/fonts/neodgm/neodgm.ttf?url'
import { gameFont, type GameFont } from '../../../shared/gameFonts'
import type { GameScreen } from '../../../shared/gameScreen'
import { barCut, fontTimes, inkOver, nineSlice, partPicture, uiScale, type TextRole, type UiPart, type UiPicture, type UiSet, type UiSlot, type UiState } from '../../../shared/screenUi'

// How the game screen's editor shows the parts of a UI set and a pixel font: the rules of ui_look.gd.

const FILES: Record<string, string> = { neodgm, galmuri11, galmuri9 }
const family = (font: GameFont): string => `wb-game-${font.id}`
const EDGE = '#14171e'

/** The app's pixel fonts for the page. True once they can be measured. */
export function useGameFonts(): boolean {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    let active = true
    void Promise.all(Object.entries(FILES).map(async ([id, url]) => {
      const name = `wb-game-${id}`
      if ([...document.fonts].some((face) => face.family === name)) return
      document.fonts.add(await new FontFace(name, `url(${url})`).load())
    })).then(() => { if (active) setReady(true) }, (error) => console.warn('도트 글꼴을 화면에 읽지 못했습니다.', error))
    return () => { active = false }
  }, [])
  return ready
}

type Picture = { image: HTMLImageElement; size: [number, number]; data: Uint8ClampedArray }
export type Art = ReadonlyMap<string, Picture>
const artKey = (set: UiSet, file: string): string => `${set.key}/${file}`

async function readPicture(url: string): Promise<Picture> {
  const image = new Image()
  image.src = url
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  const context = canvas.getContext('2d')!
  context.drawImage(image, 0, 0)
  return { image, size: [canvas.width, canvas.height], data: context.getImageData(0, 0, canvas.width, canvas.height).data }
}

export type UiChoices = { sets: UiSet[]; art: Art; problems: string[] }

/** The UI sets this game can use, with their pictures read. `reload` is done once the new ones are on screen. */
export function useUiChoices(gameId: string): [UiChoices, () => Promise<void>] {
  const [choices, setChoices] = useState<UiChoices>({ sets: [], art: new Map(), problems: [] })
  const reload = useCallback(async () => {
    const { sets, problems } = await window.wb.gameScreenLook(gameId)
    const art = await Promise.all(sets.flatMap((set) => Object.entries(set.images).map(async ([file, url]) => [artKey(set, file), await readPicture(url)] as const)))
    setChoices({ sets, art: new Map(art), problems })
  }, [gameId])
  return [choices, reload]
}

/** What workbench-screen.json calls a set; its key stands in while a set that is not in the game yet is only shown. */
export const setName = (set: UiSet): string => set.folder ?? set.key

export type UsedPart = { set: UiSet; part: UiPart }

/** What the saved layout draws with. */
export class ScreenLook {
  readonly font: GameFont | undefined
  constructor(readonly layout: GameScreen, private readonly choices: UiChoices) { this.font = gameFont(layout.font?.id) }

  get art(): Art { return this.choices.art }

  used(slot: UiSlot): UsedPart | undefined {
    const use = this.layout.ui?.[slot]
    const set = use && this.choices.sets.find((entry) => setName(entry) === use.set)
    return set && partPicture(set.parts, use.part) ? { set, part: use.part } : undefined
  }

  picture(slot: 'bubble' | 'pointer') {
    const set = this.used(slot)?.set
    const file = slot === 'bubble' ? set?.parts.bubble?.tail.file : set?.parts.pointer?.file
    if (!set || !file) return undefined
    const size = this.art.get(artKey(set, file))?.size
    return size && { size: [size[0] / uiScale(set), size[1] / uiScale(set)] as const }
  }

  /** The widest edge of the slot's box; 0 without one. */
  edge(slot: UiSlot): number {
    const used = this.used(slot)
    return used ? Math.max(...partPicture(used.set.parts, used.part)!.slice) / uiScale(used.set) : 0
  }

  ink(slot: UiSlot, state: UiState = 'normal'): string | undefined {
    const used = this.used(slot)
    if (!used) return undefined
    const { file, slice } = partPicture(used.set.parts, used.part, state)!
    const { data, size } = this.art.get(artKey(used.set, file))!
    return inkOver(data, size, slice)
  }

  /** As _bar_height in screen_hud.gd: as high as it was drawn unless the person pulled it. */
  barHeight(slot: 'health' | 'boss', usual: number): number {
    const used = this.used(slot)
    const natural = used && this.art.get(artKey(used.set, used.set.parts.bar!.frame.file))?.size[1]
    return this.layout[slot]?.height ?? (used && natural ? natural / uiScale(used.set) : usual)
  }

  smallestBar(slot: 'health' | 'boss'): number {
    const set = this.used(slot)?.set
    const bar = set?.parts.bar
    if (!set || !bar) return 4
    return Math.floor(Math.max(bar.frame.slice[1] + bar.frame.slice[3], bar.inset[1] + bar.inset[3]) / uiScale(set)) + 1
  }

  /** A line of a picture and its words, as _row in screen_hud.gd. */
  get row(): number { return this.font ? Math.max(14, this.line('text', 11)) : 14 }

  /** The name over the boss bar, as _boss_title in screen_hud.gd. */
  get bossTitle(): number { return this.font ? this.line('text', 11) + 1 : 13 }

  px(role: TextRole, usual: number): number { return this.font ? this.font.px * fontTimes(this.layout.font!, this.font.px, role) : usual }

  /** As px_within in ui_look.gd: fewer times when the words would be wider than `room`. */
  pxWithin(role: TextRole, words: string, units: number, room: number): number {
    const { px } = this.font!
    return px * Math.max(1, Math.min(Math.floor(room / Math.max(1, this.width(words, px))), Math.round(this.px(role, px) * units / px)))
  }

  /** Height of a line's letters, from the top of the tallest to the bottom of the lowest. */
  line(role: TextRole, usual: number): number { return this.height(this.px(role, usual)) }
  height(px: number): number { return this.ascent(px) + this.descent(px) }
  // Without a pixel font: those of Godot's own font.
  ascent(px: number): number { return this.font ? this.font.ascent * px / this.font.px : px * 1.07 }
  descent(px: number): number { return this.font ? this.font.descent * px / this.font.px : px * 0.29 }

  width(words: string, px: number): number { return textWidth(this.shown(words), px, this.font) }

  /** As STAND_IN in ui_look.gd: signs Neo둥근모 does not have. */
  shown(words: string): string {
    return this.font?.id === 'neodgm' ? words.replace(/[↑↓←→−]/g, (sign) => ({ '↑': '▲', '↓': '▼', '←': '◀', '→': '▶' })[sign] ?? '-') : words
  }

  /** As wrapped in ui_look.gd: lines break at spaces only, and only a word wider than a line is cut.
   *  Without a font of its own the game leaves it to Godot's label, which also breaks between Korean letters. */
  wrapped(words: string, px: number, room: number): string[] {
    if (!this.font) {
      const rows = ['']
      for (const part of words.match(/\s*(?:[(\[「『“‘]*[ㄱ-ㆎ가-힣][^\sㄱ-ㆎ가-힣(\[「『“‘]*|[^\sㄱ-ㆎ가-힣]+)/g) ?? []) {
        const longer = rows[rows.length - 1] + part
        if (!longer.trim() || textWidth(longer, px, undefined) <= room || !rows[rows.length - 1]) rows[rows.length - 1] = longer
        else rows.push(part.trimStart())
      }
      return rows
    }
    const lines: string[] = []
    let line = ''
    for (const word of this.shown(words).split(' ')) {
      const longer = line ? `${line} ${word}` : word
      if (textWidth(longer, px, this.font) <= room) { line = longer; continue }
      if (line) lines.push(line)
      line = word
      while (line.length > 1 && textWidth(line, px, this.font) > room) {
        let count = line.length - 1
        while (count > 1 && textWidth(line.slice(0, count), px, this.font) > room) count--
        lines.push(line.slice(0, count))
        line = line.slice(count)
      }
    }
    return [...lines, line]
  }

  /** Style of a line in the pixel font; undefined keeps the plain one. `outline`: px of one dot around the letters, 0 for none. */
  text(px: number, color = '#fff', outline = 1, bold = false): React.CSSProperties | undefined {
    if (!this.font) return undefined
    const strokes = bold ? [0, outline] : [0]
    const around = (bold ? [1, 2] : [1]).flatMap((ring) => strokes.flatMap((stroke) => [-1, 0, 1].flatMap((x) => [-1, 0, 1].map((y) =>
      `${stroke + x * ring * outline}px ${y * ring * outline}px ${EDGE}`))))
    return { fontFamily: family(this.font), fontWeight: 400, fontSize: px, lineHeight: `${this.height(px)}px`, color,
      textShadow: outline ? [...(bold ? [`${outline}px 0 ${color}`] : []), ...around].join(', ') : 'none', WebkitTextStrokeWidth: 0, whiteSpace: 'pre' }
  }
}

export const fontFamily = family

export function textWidth(words: string, px: number, font?: GameFont): number {
  const context = document.createElement('canvas').getContext('2d')!
  context.font = font ? `${px}px ${family(font)}` : `${px}px system-ui, sans-serif`
  return Math.ceil(context.measureText(words).width)
}

/** One part at `size` in the game's own dots; CSS enlarges it. `share` fills a bar. */
export function UiPiece({ used: { set, part }, art, size, state = 'normal', share = 1, zoom = 1 }: {
  used: UsedPart; art: Art; size: readonly [number, number]; state?: UiState; share?: number; zoom?: number
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const scale = uiScale(set)
  const [width, height] = size.map((side) => Math.max(1, Math.round(side * scale)))
  useLayoutEffect(() => {
    const context = canvas.current?.getContext('2d')
    if (!context) return
    context.clearRect(0, 0, width, height)
    context.imageSmoothingEnabled = false
    const draw = ({ file, slice, stretch }: UiPicture, at: readonly [number, number], box: readonly [number, number]): void => {
      const picture = art.get(artKey(set, file))
      if (!picture || box.some((side) => side < 1)) return
      if (stretch) {
        context.imageSmoothingEnabled = scale === 4
        for (const { from, to, size, sourceSize = size } of nineSlice(picture.size, slice, box, true)) {
          context.drawImage(picture.image, ...from, ...sourceSize, at[0] + to[0], at[1] + to[1], ...size)
        }
        context.imageSmoothingEnabled = false
        return
      }
      // One side at a time, as compose() in ui_look.gd: a middle of one pixel would otherwise be drawn once for every pixel of the box.
      const wide = document.createElement('canvas')
      wide.width = box[0]
      wide.height = picture.size[1]
      const across = wide.getContext('2d')!
      for (const { from, to, size: [w, h] } of nineSlice(picture.size, [slice[0], 0, slice[2], 0], [box[0], picture.size[1]])) across.drawImage(picture.image, ...from, w, h, ...to, w, h)
      for (const { from, to, size: [w, h] } of nineSlice([box[0], picture.size[1]], [0, slice[1], 0, slice[3]], box)) context.drawImage(wide, ...from, w, h, at[0] + to[0], at[1] + to[1], w, h)
    }
    const picture = partPicture(set.parts, part, state)
    if (part === 'pointer' || part === 'heart') {
      const file = part === 'heart' ? set.parts.heart?.[share > 0 ? 'full' : 'empty'].file : picture?.file
      const image = file && art.get(artKey(set, file))?.image
      if (image) context.drawImage(image, Math.floor((width - image.width) / 2), Math.floor((height - image.height) / 2))
      return
    }
    if (picture) draw(picture, [0, 0], [width, height])
    const { bar } = set.parts
    if (part !== 'bar' || !bar) return
    const [left, top, right, bottom] = bar.inset
    const inside = [width - left - right, height - top - bottom] as const
    context.save()
    context.beginPath()
    const cut = barCut(inside[0], share, scale)
    context.rect(left, top, cut, inside[1])
    context.clip()
    const offset = scale === 4 && cut <= Math.max(scale, bar.fill.slice[0]) ? Math.floor((inside[0] - cut) / 2) : 0
    draw(bar.fill, [left - offset, top], inside)
    context.restore()
  }, [art, set, part, state, width, height, share, scale])
  return <canvas ref={canvas} className="gs-ui" width={width} height={height} style={{ width: width / scale * zoom, height: height / scale * zoom, imageRendering: scale > 1 ? 'auto' : undefined }} aria-hidden="true" />
}
