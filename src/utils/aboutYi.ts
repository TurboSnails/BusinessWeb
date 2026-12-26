/** 解禁这类本来就是估算的大数：100 亿元以上取整到十亿（「约 2,270 亿」），两页各自算的小差别不再露出来。入参单位：亿元 */
export function aboutYi(yi: number | null | undefined): string {
  if (yi == null || !Number.isFinite(yi)) return '—'
  const value = Math.abs(yi) >= 100 ? Math.round(yi / 10) * 10 : Math.round(yi * 10) / 10
  return `约 ${value.toLocaleString('en-US')} 亿`
}
