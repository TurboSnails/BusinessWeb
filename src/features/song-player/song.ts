// 全站背景歌曲的播放列表。只放字符串常量，随首屏包下发也只有一百来字节；
// 音频、封面、歌词和播放器界面都在用户点开后才下载。
const BASE = import.meta.env.BASE_URL

export type TrackId = 'ban-sheng-feng-yu-1' | 'ban-sheng-feng-yu-2' | 'ban-sheng-feng-yu-3'

export interface Track {
  id: TrackId
  title: string
  /** 同名几版用它区分 */
  subtitle: string
  /** AAC 112kbps，faststart（moov 在前），边下边播 */
  src: string
  cover: string
  /** 秒；元数据到达前先用它画进度条 */
  duration: number
}

function track(id: TrackId, subtitle: string, duration: number): Track {
  return { id, title: '半生风雨', subtitle, src: `${BASE}audio/${id}.m4a`, cover: `${BASE}audio/${id}.jpg`, duration }
}

/** 按顺序播放：其一 → 其二 → 其三（Suno 生成的三版，顺序按作者指定） */
export const PLAYLIST: readonly Track[] = [
  track('ban-sheng-feng-yu-1', '其一', 248.16),
  track('ban-sheng-feng-yu-2', '其二', 244.8),
  track('ban-sheng-feng-yu-3', '其三', 263.6),
]

/** 入口按钮上的名字 */
export const PLAYLIST_TITLE = '半生风雨'
