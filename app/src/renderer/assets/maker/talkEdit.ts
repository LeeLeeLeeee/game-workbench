import type { MapTalk } from '../../../shared/maker/map'

/** Writes one line of what a character says. An emptied line goes; with none left it says nothing. The same talk when nothing changed. */
export function withLine(talk: MapTalk | undefined, at: number, text: string): MapTalk | undefined {
  const line = text.trim(), lines = talk?.lines ?? []
  if (line === (lines[at] ?? '')) return talk
  const next = line ? [...lines.slice(0, at), line, ...lines.slice(at + 1)] : lines.filter((_, index) => index !== at)
  return next.length ? { ...talk, lines: next } : undefined
}
