import { useWide } from './useWide'

/** 电脑上：30 条以内全部显示，更长的先露 20 条 */
const WIDE_ALL = 30
export const WIDE_PREVIEW = 20

/** 长列表先露几条。手机上露 `size` 条，电脑上尽量一次看全。样式里按 1024px 分的那两条线要跟这里一致 */
export function usePreview(total: number, size: number): number {
  const wide = useWide()
  if (!wide) return Math.min(size, total)
  return total <= WIDE_ALL ? total : Math.max(size, WIDE_PREVIEW)
}
