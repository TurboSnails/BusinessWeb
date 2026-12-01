import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react'
import { Music } from 'lucide-react'
import { PLAYLIST, PLAYLIST_TITLE } from './song'

// 播放器界面、歌词和样式单独成块：首屏只有这个按钮，点开（或鼠标移上去预取）才下载
const loadPanel = (): Promise<typeof import('./SongPlayerPanel')> => import('./SongPlayerPanel')
const SongPlayerPanel = lazy(loadPanel)

let prefetched = false
function prefetchPanel(): void {
  if (prefetched) return
  prefetched = true
  void loadPanel().catch(() => {
    prefetched = false
  })
}

export interface PlayerState {
  /** PLAYLIST 下标 */
  track: number
  /** 列表放完后从头再来 */
  repeat: boolean
}

/**
 * 全站歌曲入口：左下角音符按钮，默认不加载、不播放。
 * 点击时在同一个手势里创建 <audio> 并 play()，这样 iOS Safari 也允许出声；之后切歌、
 * 自动接下一首都复用这一个元素（已获准播放）。音频边下边播，与播放器块的下载并行。
 * 曲目与循环状态放在这里，关掉面板再打开不丢。
 */
export default function SongPlayerLauncher(): JSX.Element {
  const [audio, setAudio] = useState<HTMLAudioElement | null>(null)
  const [open, setOpen] = useState(false)
  const [state, setState] = useState<PlayerState>({ track: 0, repeat: false })

  const start = (): void => {
    let el = audio
    if (!el) {
      el = new Audio()
      el.preload = 'auto'
      el.src = PLAYLIST[state.track].src
      setAudio(el)
    }
    // 被浏览器拦截时保持暂停，面板里还有播放键
    void el.play().catch(() => undefined)
    setOpen(true)
  }

  const close = useCallback((): void => {
    audio?.pause()
    setOpen(false)
  }, [audio])

  // 卸载时停止并释放连接
  useEffect(() => {
    if (!audio) return
    return () => {
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
    }
  }, [audio])

  if (open && audio) {
    return (
      <Suspense fallback={<LauncherButton busy />}>
        <SongPlayerPanel audio={audio} state={state} onStateChange={setState} onClose={close} />
      </Suspense>
    )
  }
  return <LauncherButton onClick={start} />
}

function LauncherButton({ busy = false, onClick }: { busy?: boolean; onClick?: () => void }): JSX.Element {
  return (
    <button
      type="button"
      className={`song-launcher${busy ? ' is-busy' : ''}`}
      aria-label={busy ? `正在加载《${PLAYLIST_TITLE}》` : `播放歌曲《${PLAYLIST_TITLE}》`}
      title={`播放《${PLAYLIST_TITLE}》`}
      aria-busy={busy || undefined}
      onClick={onClick}
      onPointerEnter={prefetchPanel}
      onFocus={prefetchPanel}
    >
      <Music size={18} strokeWidth={2} aria-hidden="true" />
    </button>
  )
}
