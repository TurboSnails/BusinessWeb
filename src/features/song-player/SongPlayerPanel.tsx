import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, Loader2, Pause, Play, Repeat, RotateCcw, SkipBack, SkipForward, X } from 'lucide-react'
import { LYRICS } from './lyrics'
import { cueIndexAt, formatTime, type LyricCue } from './lyricTime'
import { PLAYLIST, type Track } from './song'
import type { PlayerState } from './SongPlayerLauncher'
import './songPlayer.css'

interface Props {
  audio: HTMLAudioElement
  state: PlayerState
  onStateChange: (next: PlayerState) => void
  /** 暂停并收回成音符按钮 */
  onClose: () => void
}

interface Clock {
  time: number
  duration: number
  buffered: number
  paused: boolean
  waiting: boolean
  failed: boolean
}

function readClock(audio: HTMLAudioElement, fallbackDuration: number): Clock {
  const duration = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : fallbackDuration
  let buffered = 0
  const ranges = audio.buffered
  for (let i = 0; i < ranges.length; i++) {
    if (ranges.start(i) <= audio.currentTime + 0.5) buffered = Math.max(buffered, ranges.end(i))
  }
  return {
    time: audio.currentTime,
    duration,
    buffered,
    paused: audio.paused,
    // 已请求播放但数据还不够往下放（首次加载、切歌、拖到没缓冲的位置）
    waiting: !audio.paused && audio.readyState < 3 && !audio.error,
    failed: audio.error != null,
  }
}

const SYNC_EVENTS = [
  'play', 'pause', 'playing', 'waiting', 'seeking', 'seeked', 'timeupdate', 'progress',
  'loadedmetadata', 'durationchange', 'canplay', 'ended', 'error', 'emptied', 'loadstart',
] as const

/** 订阅 audio 状态；播放中用 rAF 推进度，后台标签页 rAF 自动停 */
function useAudioClock(audio: HTMLAudioElement, fallbackDuration: number): Clock {
  const [clock, setClock] = useState(() => readClock(audio, fallbackDuration))
  useEffect(() => {
    let raf = 0
    const sync = (): void => setClock(readClock(audio, fallbackDuration))
    const tick = (): void => {
      sync()
      raf = audio.paused ? 0 : requestAnimationFrame(tick)
    }
    const onEvent = (): void => {
      sync()
      if (!audio.paused && !raf) raf = requestAnimationFrame(tick)
    }
    SYNC_EVENTS.forEach(name => audio.addEventListener(name, onEvent))
    onEvent()
    return () => {
      cancelAnimationFrame(raf)
      SYNC_EVENTS.forEach(name => audio.removeEventListener(name, onEvent))
    }
  }, [audio, fallbackDuration])
  return clock
}

function playSafely(audio: HTMLAudioElement): void {
  void audio.play().catch(() => undefined)
}

/** 锁屏 / 耳机线控：歌名、封面、播放暂停、拖动、上一首下一首 */
function useMediaSession(audio: HTMLAudioElement, track: Track, index: number, goTo: (index: number) => void): void {
  useEffect(() => {
    if (!('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return
    const session = navigator.mediaSession
    session.metadata = new MediaMetadata({
      title: track.title,
      artwork: [{ src: new URL(track.cover, window.location.href).href, sizes: '360x360', type: 'image/jpeg' }],
    })
    const n = PLAYLIST.length
    const handlers: [MediaSessionAction, MediaSessionActionHandler][] = [
      ['play', () => playSafely(audio)],
      ['pause', () => audio.pause()],
      ['seekto', d => { if (d.seekTime != null) audio.currentTime = d.seekTime }],
      ['previoustrack', () => goTo((index - 1 + n) % n)],
      ['nexttrack', () => goTo((index + 1) % n)],
    ]
    for (const [action, handler] of handlers) {
      try { session.setActionHandler(action, handler) } catch { /* 浏览器不支持该动作 */ }
    }
    return () => {
      for (const [action] of handlers) {
        try { session.setActionHandler(action, null) } catch { /* 同上 */ }
      }
    }
  }, [audio, track, index, goTo])
}

function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export default function SongPlayerPanel({ audio, state, onStateChange, onClose }: Props): JSX.Element {
  const track = PLAYLIST[state.track]
  const lyrics = LYRICS[track.id]
  const clock = useAudioClock(audio, track.duration)
  const [expanded, setExpanded] = useState(true)
  const active = cueIndexAt(lyrics, clock.time)
  const current = lyrics[active]

  // 音频事件回调里要读最新状态
  const stateRef = useRef(state)
  useEffect(() => { stateRef.current = state }, [state])

  const goTo = useCallback((index: number, autoplay = true): void => {
    const next = PLAYLIST[index]
    if (audio.src.endsWith(next.src)) audio.currentTime = 0
    else audio.src = next.src
    stateRef.current = { ...stateRef.current, track: index }
    onStateChange(stateRef.current)
    if (autoplay) playSafely(audio)
  }, [audio, onStateChange])

  // 顺序播放：放完接下一首；最后一首放完，开了循环就回到第一首接着放，否则停在第一首开头
  useEffect(() => {
    const onEnded = (): void => {
      const { track: i, repeat } = stateRef.current
      if (i < PLAYLIST.length - 1) goTo(i + 1)
      else goTo(0, repeat)
    }
    audio.addEventListener('ended', onEnded)
    return () => audio.removeEventListener('ended', onEnded)
  }, [audio, goTo])

  useMediaSession(audio, track, state.track, goTo)

  const togglePlay = (): void => {
    if (clock.failed) {
      audio.load()
      playSafely(audio)
      return
    }
    if (audio.paused) playSafely(audio)
    else audio.pause()
  }
  const seek = (time: number): void => {
    audio.currentTime = Math.max(0, Math.min(time, clock.duration))
    if (audio.paused) playSafely(audio)
  }

  const status = clock.failed
    ? '加载失败，点播放键重试'
    : clock.waiting
      ? '加载中…'
      : clock.paused
        ? '已暂停'
        : '正在播放'

  const played = clock.duration ? (clock.time / clock.duration) * 100 : 0
  const buffered = clock.duration ? (clock.buffered / clock.duration) * 100 : 0
  const progressStyle = { '--played': `${played}%`, '--buffered': `${buffered}%` } as React.CSSProperties

  const playLabel = clock.failed ? '重试' : clock.paused ? '播放' : '暂停'
  const playIcon = clock.failed
    ? <RotateCcw size={18} aria-hidden="true" />
    : clock.waiting
      ? <Loader2 size={18} className="song-player__spin" aria-hidden="true" />
      : clock.paused
        ? <Play size={18} aria-hidden="true" />
        : <Pause size={18} aria-hidden="true" />

  const regionLabel = `歌曲《${track.title}》`
  const n = PLAYLIST.length

  if (!expanded) {
    return (
      <div className="song-mini" role="region" aria-label={regionLabel} style={progressStyle}>
        <button type="button" className="song-mini__play" aria-label={playLabel} onClick={togglePlay}>
          {playIcon}
        </button>
        <button type="button" className="song-mini__line" aria-label="展开歌词" onClick={() => setExpanded(true)}>
          <span className="song-mini__text">
            {current.interlude ? `${track.title} ${current.text}` : current.text}
          </span>
          <ChevronUp size={16} aria-hidden="true" />
        </button>
        <span className="song-mini__bar" aria-hidden="true" />
      </div>
    )
  }

  return (
    <section
      className="song-player"
      aria-label={regionLabel}
      onKeyDown={e => { if (e.key === 'Escape') setExpanded(false) }}
    >
      <header className="song-player__head">
        <img className="song-player__cover" src={track.cover} alt="" width={44} height={44} />
        <div className="song-player__meta">
          <div className="song-player__title">{track.title}</div>
          <div className="song-player__status" aria-live="polite">
            {`${status} · ${state.track + 1}/${n}${current.section && !clock.failed ? ` · ${current.section}` : ''}`}
          </div>
        </div>
        <button type="button" className="song-player__icon" aria-label="收起成小条" title="收起" onClick={() => setExpanded(false)}>
          <ChevronDown size={18} aria-hidden="true" />
        </button>
        <button type="button" className="song-player__icon" aria-label="停止并关闭" title="关闭" onClick={onClose}>
          <X size={18} aria-hidden="true" />
        </button>
      </header>

      <TrackStrip current={state.track} onPick={goTo} />

      <LyricsView key={track.id} lyrics={lyrics} active={active} onSeek={seek} />

      <div className="song-player__controls">
        <button type="button" className="song-player__icon song-player__skip" aria-label="上一首" title="上一首" onClick={() => goTo((state.track - 1 + n) % n)}>
          <SkipBack size={16} aria-hidden="true" />
        </button>
        <button type="button" className="song-player__play" aria-label={playLabel} onClick={togglePlay}>
          {playIcon}
        </button>
        <button type="button" className="song-player__icon song-player__skip" aria-label="下一首" title="下一首" onClick={() => goTo((state.track + 1) % n)}>
          <SkipForward size={16} aria-hidden="true" />
        </button>
        <div className="song-player__progress">
          <input
            type="range"
            className="song-player__range"
            style={progressStyle}
            min={0}
            max={clock.duration}
            step={0.1}
            value={Math.min(clock.time, clock.duration)}
            aria-label="播放进度"
            aria-valuetext={`${formatTime(clock.time)} / ${formatTime(clock.duration)}`}
            onChange={e => { audio.currentTime = Number(e.target.value) }}
          />
          <div className="song-player__time" aria-hidden="true">
            <span>{formatTime(clock.time)}</span>
            <span>{formatTime(clock.duration)}</span>
          </div>
        </div>
        <button
          type="button"
          className={`song-player__icon${state.repeat ? ' is-on' : ''}`}
          aria-label="列表循环"
          aria-pressed={state.repeat}
          title={state.repeat ? '列表循环：开（放完从第一首再来）' : '列表循环：关（放完最后一首即停）'}
          onClick={() => onStateChange({ ...state, repeat: !state.repeat })}
        >
          <Repeat size={16} aria-hidden="true" />
        </button>
      </div>
    </section>
  )
}

/**
 * 歌单：一行横向滑动的胶囊，歌名不折行；当前曲目自动滚进可见区。
 * 只滚这一行自己（不用 scrollIntoView，免得带着整页一起滚）。
 */
function TrackStrip({ current, onPick }: { current: number; onPick: (index: number) => void }): JSX.Element {
  const stripRef = useRef<HTMLDivElement>(null)
  // 哪一侧还有没露出来的歌，只在那一侧渐隐
  const [more, setMore] = useState({ left: false, right: false })
  useEffect(() => {
    const strip = stripRef.current
    if (!strip) return
    const update = (): void => {
      const left = strip.scrollLeft > 1
      const right = strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 1
      setMore(prev => (prev.left === left && prev.right === right ? prev : { left, right }))
    }
    update()
    strip.addEventListener('scroll', update, { passive: true })
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update)
    ro?.observe(strip)
    return () => {
      strip.removeEventListener('scroll', update)
      ro?.disconnect()
    }
  }, [])

  useLayoutEffect(() => {
    const strip = stripRef.current
    const chip = strip?.children[current] as HTMLElement | undefined
    if (!strip || !chip) return
    const pad = 12
    const left = chip.offsetLeft - pad
    const right = chip.offsetLeft + chip.offsetWidth + pad - strip.clientWidth
    const target = strip.scrollLeft > left ? left : strip.scrollLeft < right ? right : strip.scrollLeft
    if (target === strip.scrollLeft) return
    if (typeof strip.scrollTo === 'function') {
      strip.scrollTo({ left: target, behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
    } else {
      strip.scrollLeft = target
    }
  }, [current])

  return (
    <div
      className={`song-player__tracks${more.left ? ' more-left' : ''}${more.right ? ' more-right' : ''}`}
      ref={stripRef}
      role="group"
      aria-label="选择歌曲（按顺序连播）"
    >
      {PLAYLIST.map((t, i) => (
        <button
          key={t.id}
          type="button"
          className={`song-player__track${i === current ? ' is-on' : ''}`}
          aria-pressed={i === current}
          aria-label={`第 ${i + 1} 首：${t.title}，${formatTime(t.duration)}`}
          title={`第 ${i + 1} 首：《${t.title}》`}
          onClick={() => onPick(i)}
        >
          <span className="song-player__track-no" aria-hidden="true">{i + 1}</span>
          {t.title}
          <span className="song-player__track-time">{formatTime(t.duration)}</span>
        </button>
      ))}
    </div>
  )
}

/** 滚动歌词：当前句居中高亮，点任一句跳过去 */
function LyricsView({ lyrics, active, onSeek }: {
  lyrics: readonly LyricCue[]
  active: number
  onSeek: (time: number) => void
}): JSX.Element {
  const viewportRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLOListElement>(null)
  const [offset, setOffset] = useState(0)
  const [animate] = useState(() => !prefersReducedMotion())

  useLayoutEffect(() => {
    const viewport = viewportRef.current
    const item = listRef.current?.children[active] as HTMLElement | undefined
    if (!viewport || !item) return
    const center = (): void => {
      viewport.scrollTop = 0 // 不支持 overflow: clip 的旧浏览器兜底
      setOffset(viewport.clientHeight / 2 - (item.offsetTop + item.offsetHeight / 2))
    }
    center()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(center)
    ro.observe(viewport)
    return () => ro.disconnect()
  }, [active])

  const offsetStyle = { '--lyric-offset': `${offset}px` } as React.CSSProperties

  return (
    <div className="song-lyrics" ref={viewportRef}>
      <ol ref={listRef} className={`song-lyrics__list${animate ? ' is-animated' : ''}`} style={offsetStyle}>
        {lyrics.map((cue, i) => (
          <li
            key={cue.start}
            className={`song-lyrics__line${i === active ? ' is-active' : ''}${cue.interlude ? ' is-interlude' : ''}`}
            aria-current={i === active ? 'true' : undefined}
          >
            <button type="button" tabIndex={-1} onClick={() => onSeek(cue.start)}>
              {cue.section && <span className="song-lyrics__section">{cue.section}</span>}
              {cue.text}
            </button>
          </li>
        ))}
      </ol>
    </div>
  )
}
