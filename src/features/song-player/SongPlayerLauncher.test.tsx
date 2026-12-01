import React from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SongPlayerLauncher from './SongPlayerLauncher'

type PlayFn = (this: HTMLMediaElement) => Promise<void>

describe('SongPlayerLauncher', () => {
  let play: ReturnType<typeof vi.fn<PlayFn>>

  beforeEach(() => {
    // jsdom 没实现媒体播放：play 只把 paused 置 false
    play = vi.fn(function (this: HTMLMediaElement): Promise<void> {
      Object.defineProperty(this, 'paused', { configurable: true, value: false })
      return Promise.resolve()
    })
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(play)
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (this: HTMLMediaElement) {
      Object.defineProperty(this, 'paused', { configurable: true, value: true })
    })
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined)
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  async function openPlayer(): Promise<HTMLAudioElement> {
    render(<SongPlayerLauncher />)
    fireEvent.click(screen.getByRole('button', { name: '播放歌曲《半生风雨》' }))
    await screen.findByRole('region', { name: '歌曲《半生风雨》其一' })
    return play.mock.instances[0] as HTMLAudioElement
  }

  it('默认只渲染按钮，不创建音频、不播放', () => {
    const AudioSpy = vi.spyOn(window, 'Audio')
    render(<SongPlayerLauncher />)
    expect(screen.getByRole('button', { name: '播放歌曲《半生风雨》' })).toBeTruthy()
    expect(AudioSpy).not.toHaveBeenCalled()
    expect(play).not.toHaveBeenCalled()
  })

  it('点击后在同一手势里从其一开始播，并懒加载出歌词面板', async () => {
    render(<SongPlayerLauncher />)
    fireEvent.click(screen.getByRole('button', { name: '播放歌曲《半生风雨》' }))
    expect(play).toHaveBeenCalledTimes(1)
    const audio = play.mock.instances[0] as HTMLAudioElement
    expect(audio.src).toContain('audio/ban-sheng-feng-yu-1.m4a')

    expect(await screen.findByRole('region', { name: '歌曲《半生风雨》其一' })).toBeTruthy()
    expect(screen.getByText('谋生路上，几度退让')).toBeTruthy()
    expect(screen.getByRole('slider', { name: '播放进度' })).toBeTruthy()

    // 关闭：暂停并回到按钮；再点复用同一个 audio，不重新下载
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '停止并关闭' }))
    })
    fireEvent.click(screen.getByRole('button', { name: '播放歌曲《半生风雨》' }))
    expect(play.mock.instances[1]).toBe(audio)
  })

  it('顺序连播：其一 → 其二 → 其三，放完停回其一开头', async () => {
    const audio = await openPlayer()

    await act(async () => { audio.dispatchEvent(new Event('ended')) })
    expect(audio.src).toContain('ban-sheng-feng-yu-2.m4a')
    expect(screen.getByRole('region', { name: '歌曲《半生风雨》其二' })).toBeTruthy()

    await act(async () => { audio.dispatchEvent(new Event('ended')) })
    expect(audio.src).toContain('ban-sheng-feng-yu-3.m4a')
    expect(screen.getByText('山还是山，风还是风')).toBeTruthy()

    const playsBefore = play.mock.calls.length
    await act(async () => { audio.dispatchEvent(new Event('ended')) })
    expect(audio.src).toContain('ban-sheng-feng-yu-1.m4a')
    expect(play.mock.calls.length).toBe(playsBefore) // 列表循环关：不自动再放
  })

  it('开列表循环后最后一首放完接其一；点版本按钮可直接切换', async () => {
    const audio = await openPlayer()
    fireEvent.click(screen.getByRole('button', { name: '第 3 首：其三，4:23' }))
    expect(audio.src).toContain('ban-sheng-feng-yu-3.m4a')

    fireEvent.click(screen.getByRole('button', { name: '列表循环' }))
    const playsBefore = play.mock.calls.length
    await act(async () => { audio.dispatchEvent(new Event('ended')) })
    expect(audio.src).toContain('ban-sheng-feng-yu-1.m4a')
    expect(play.mock.calls.length).toBe(playsBefore + 1)
  })
})
