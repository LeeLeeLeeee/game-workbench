const scaleFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 })

export function formatGameScale(scale: number): string {
  return scale > 0 && scale < 0.01 ? '0.01배 미만' : `${scaleFormat.format(scale)}배`
}
