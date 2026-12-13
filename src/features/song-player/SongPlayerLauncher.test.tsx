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
    fireEvent.click(screen.getByRole('button', { name: '播放歌曲《半生风雨》《半杯》《且让花开》《又是星期一》《偷得浮生半日闲》《我自有我的调》' }))
    await screen.findByRole('region', { name: '歌曲《半生风雨》' })
    return play.mock.instances[0] as HTMLAudioElement
  }

  it('默认只渲染按钮，不创建音频、不播放', () => {
    const AudioSpy = vi.spyOn(window, 'Audio')
    render(<SongPlayerLauncher />)
    expect(screen.getByRole('button', { name: '播放歌曲《半生风雨》《半杯》《且让花开》《又是星期一》《偷得浮生半日闲》《我自有我的调》' })).toBeTruthy()
    expect(AudioSpy).not.toHaveBeenCalled()
    expect(play).not.toHaveBeenCalled()
  })

  it('点击后在同一手势里从第一首开始播，并懒加载出歌词面板', async () => {
    render(<SongPlayerLauncher />)
    fireEvent.click(screen.getByRole('button', { name: '播放歌曲《半生风雨》《半杯》《且让花开》《又是星期一》《偷得浮生半日闲》《我自有我的调》' }))
    expect(play).toHaveBeenCalledTimes(1)
    const audio = play.mock.instances[0] as HTMLAudioElement
    expect(audio.src).toContain('audio/ban-sheng-feng-yu-1.m4a')

    expect(await screen.findByRole('region', { name: '歌曲《半生风雨》' })).toBeTruthy()
    expect(screen.getByText('谋生路上，几度退让')).toBeTruthy()
    expect(screen.getByRole('slider', { name: '播放进度' })).toBeTruthy()

    // 关闭：暂停并回到按钮；再点复用同一个 audio，不重新下载
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '停止并关闭' }))
    })
    fireEvent.click(screen.getByRole('button', { name: '播放歌曲《半生风雨》《半杯》《且让花开》《又是星期一》《偷得浮生半日闲》《我自有我的调》' }))
    expect(play.mock.instances[1]).toBe(audio)
  })

  it('顺序连播：半生风雨 → 半杯 → 且让花开 → 又是星期一 → 偷得浮生半日闲 → 我自有我的调，放完停回第一首开头', async () => {
    const audio = await openPlayer()

    await act(async () => { audio.dispatchEvent(new Event('ended')) })
    expect(audio.src).toContain('ban-bei.m4a')
    expect(screen.getByRole('region', { name: '歌曲《半杯》' })).toBeTruthy()
    expect(screen.getByText('满堂客，都在谈明天')).toBeTruthy()

    await act(async () => { audio.dispatchEvent(new Event('ended')) })
    expect(audio.src).toContain('qie-rang-hua-kai.m4a')
    expect(screen.getByRole('region', { name: '歌曲《且让花开》' })).toBeTruthy()

    await act(async () => { audio.dispatchEvent(new Event('ended')) })
    expect(audio.src).toContain('you-shi-xing-qi-yi.m4a')
    expect(screen.getByRole('region', { name: '歌曲《又是星期一》' })).toBeTruthy()
    expect(screen.getByText('闹钟杀死了美梦')).toBeTruthy()

    await act(async () => { audio.dispatchEvent(new Event('ended')) })
    expect(audio.src).toContain('tou-de-fu-sheng.m4a')
    expect(screen.getByRole('region', { name: '歌曲《偷得浮生半日闲》' })).toBeTruthy()
    expect(screen.getByText('猫儿睡得理直气壮')).toBeTruthy()

    await act(async () => { audio.dispatchEvent(new Event('ended')) })
    expect(audio.src).toContain('wo-zi-you-wo-de-diao.m4a')
    expect(screen.getByRole('region', { name: '歌曲《我自有我的调》' })).toBeTruthy()
    expect(screen.getByText('6/6', { exact: false })).toBeTruthy()

    const playsBefore = play.mock.calls.length
    await act(async () => { audio.dispatchEvent(new Event('ended')) })
    expect(audio.src).toContain('ban-sheng-feng-yu-1.m4a')
    expect(play.mock.calls.length).toBe(playsBefore) // 列表循环关：不自动再放
  })

  it('上一首 / 下一首按钮切歌，首尾相接', async () => {
    const audio = await openPlayer()
    fireEvent.click(screen.getByRole('button', { name: '上一首' }))
    expect(audio.src).toContain('wo-zi-you-wo-de-diao.m4a')
    expect(screen.getByRole('button', { name: '第 6 首：我自有我的调，3:53' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: '下一首' }))
    expect(audio.src).toContain('ban-sheng-feng-yu-1.m4a')
    fireEvent.click(screen.getByRole('button', { name: '下一首' }))
    expect(audio.src).toContain('ban-bei.m4a')
  })

  it('开列表循环后最后一首放完接第一首；点歌名按钮可直接切换', async () => {
    const audio = await openPlayer()
    fireEvent.click(screen.getByRole('button', { name: '第 6 首：我自有我的调，3:53' }))
    expect(audio.src).toContain('wo-zi-you-wo-de-diao.m4a')

    fireEvent.click(screen.getByRole('button', { name: '列表循环' }))
    const playsBefore = play.mock.calls.length
    await act(async () => { audio.dispatchEvent(new Event('ended')) })
    expect(audio.src).toContain('ban-sheng-feng-yu-1.m4a')
    expect(play.mock.calls.length).toBe(playsBefore + 1)
  })
})
