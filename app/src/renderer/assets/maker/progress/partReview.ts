export function towardsPart(label: string): string {
  const ending = /[가-힣]$/.test(label) ? (label.charCodeAt(label.length - 1) - 0xac00) % 28 : 0
  return `${label}${ending === 0 || ending === 8 ? '로' : '으로'}`
}
