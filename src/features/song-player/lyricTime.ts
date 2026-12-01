export interface LyricCue {
  /** 开始时间（秒），持续到下一句开始 */
  start: number
  text: string
  /** 段落名（主歌、副歌……），只标在该段第一句 */
  section?: string
  /** 前奏 / 间奏 / 尾奏这类无歌词的占位行 */
  interlude?: boolean
}

/** 当前时间所在的句子下标；早于第一句返回 0。cues 需按 start 升序。 */
export function cueIndexAt(cues: readonly LyricCue[], time: number): number {
  let lo = 0
  let hi = cues.length - 1
  let found = 0
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (cues[mid].start <= time) {
      found = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  return found
}

/** 秒 → m:ss；非有限数显示 0:00 */
export function formatTime(seconds: number): string {
  const s = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
