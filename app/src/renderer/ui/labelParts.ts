/** W96 clip: a long name is cut in the middle, so its last word (「2편」, 「대기」) and the detail after it stay readable. */
export function labelParts(label: string, detail?: string): { head: string; tail: string } {
  const cut = label.lastIndexOf(' ')
  const word = cut > 0 && label.length - cut <= 9 ? label.slice(cut) : ''
  const head = word ? label.slice(0, cut) : label
  return { head, tail: word + (detail ? ` · ${detail}` : '') }
}
