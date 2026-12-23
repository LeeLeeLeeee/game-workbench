/** The buttons of one 「고르는 칸」 (RoomPicks) in rendered markup, in order. `title` is what pointing at it says. */
export function picksIn(html: string, label: string): { value: string; label: string; title: string; picked: boolean; disabled: boolean }[] {
  const group = html.split(`role="group" aria-label="${label}"`)[1]?.split('</button></span>')[0]
  if (group === undefined) throw new Error(`「${label}」 is not shown`)
  return [...group.matchAll(/<button ([^>]*)>/g)].map(([, tag]) => {
    const read = (name: string) => tag.match(new RegExp(`(?:^| )${name}="([^"]*)"`))?.[1] ?? ''
    return { value: read('data-pick'), label: read('aria-label'), title: read('title'), picked: read('aria-pressed') === 'true', disabled: / disabled=""/.test(tag) }
  })
}
