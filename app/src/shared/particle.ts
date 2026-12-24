/** 「칼로」, 「창으로」: a final consonant takes 으로, but ㄹ does not. m, n and the digits 0, 3, 6 are read with one. */
export function towards(label: string): string {
  const ending = /[가-힣]$/.test(label) ? (label.charCodeAt(label.length - 1) - 0xac00) % 28 : /[mn036]$/i.test(label) ? 1 : 0
  return `${label}${ending === 0 || ending === 8 ? '로' : '으로'}`
}
