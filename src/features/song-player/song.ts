// 全站背景歌曲的播放列表。只放字符串常量，随首屏包下发也只有一百来字节；
// 音频、封面、歌词和播放器界面都在用户点开后才下载。
const BASE = import.meta.env.BASE_URL

export type TrackId =
  | 'ban-sheng-feng-yu-1' | 'ban-bei' | 'qie-rang-hua-kai' | 'you-shi-xing-qi-yi'
  | 'tou-de-fu-sheng' | 'wo-zi-you-wo-de-diao'

export interface Track {
  id: TrackId
  title: string
  /** AAC 112kbps，faststart（moov 在前），边下边播 */
  src: string
  cover: string
  /** 秒；元数据到达前先用它画进度条 */
  duration: number
}

function track(id: TrackId, title: string, duration: number): Track {
  return { id, title, src: `${BASE}audio/${id}.m4a`, cover: `${BASE}audio/${id}.jpg`, duration }
}

/**
 * 按顺序播放：半生风雨 → 半杯 → 且让花开 → 又是星期一 → 偷得浮生半日闲 → 我自有我的调（均为 Suno 生成）。
 * 2026-12-04 起只留《半生风雨》原先的第一版，加上《又是星期一》；2026-12-13 在两首中间插入《半杯》《且让花开》，
 * 同日在末尾加上《偷得浮生半日闲》《我自有我的调》。
 */
export const PLAYLIST: readonly Track[] = [
  track('ban-sheng-feng-yu-1', '半生风雨', 248.16),
  track('ban-bei', '半杯', 202.8),
  track('qie-rang-hua-kai', '且让花开', 244.85),
  track('you-shi-xing-qi-yi', '又是星期一', 189.6),
  track('tou-de-fu-sheng', '偷得浮生半日闲', 180.84),
  track('wo-zi-you-wo-de-diao', '我自有我的调', 233.62),
]

/** 入口按钮上的歌单名 */
export const PLAYLIST_TITLE = PLAYLIST.map(t => `《${t.title}》`).join('')
