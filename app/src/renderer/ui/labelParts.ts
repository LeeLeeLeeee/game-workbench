const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
const LAST_WORD = 8

/** Grapheme starts in `text`, so a cut never splits an emoji or a letter with its marks. */
function starts(text: string): Set<number> {
  return new Set([...graphemes.segment(text)].map(({ index }) => index))
}

/**
 * W96 clip: a long name is cut in the middle, so its last word (「2편」, 「대기」) and the detail after it stay readable.
 * The last word is the one after the last space when it has at most 8 letters (emoji count as one); without one, a
 * number at the end with up to two letters after it (「이야기2편」).
 */
export function labelParts(label: string, detail?: string): { head: string; tail: string } {
  const end = detail ? ` · ${detail}` : ''
  const space = label.lastIndexOf(' ')
  const word = space > 0 ? label.slice(space + 1) : ''
  let cut = word && starts(word).size <= LAST_WORD ? space : -1
  if (cut < 0) {
    const number = /\p{N}+[^\s\p{N}]{0,2}$/u.exec(label)
    if (number && number.index > 0 && starts(label).has(number.index)) cut = number.index
  }
  if (cut < 0) return { head: label, tail: end }
  return { head: label.slice(0, cut), tail: label.slice(cut) + end }
}
