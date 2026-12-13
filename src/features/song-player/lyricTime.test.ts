import { describe, expect, it } from 'vitest'
import { cueIndexAt, formatTime } from './lyricTime'
import { LYRICS } from './lyrics'
import { PLAYLIST } from './song'

describe('cueIndexAt', () => {
  const cues = [{ start: 0, text: '前奏' }, { start: 10, text: 'a' }, { start: 20, text: 'b' }]

  it('落在区间内取该句，边界取新句', () => {
    expect(cueIndexAt(cues, 0)).toBe(0)
    expect(cueIndexAt(cues, 9.99)).toBe(0)
    expect(cueIndexAt(cues, 10)).toBe(1)
    expect(cueIndexAt(cues, 25)).toBe(2)
  })

  it('早于第一句返回 0', () => {
    expect(cueIndexAt([{ start: 5, text: 'x' }], 1)).toBe(0)
  })
})

describe('formatTime', () => {
  it('秒转 m:ss', () => {
    expect(formatTime(0)).toBe('0:00')
    expect(formatTime(65.9)).toBe('1:05')
    expect(formatTime(263.6)).toBe('4:23')
    expect(formatTime(Number.NaN)).toBe('0:00')
  })
})

describe('歌单与歌词时间轴', () => {
  it.each(PLAYLIST.map(t => [t.title, t] as const))('%s：从 0 开始、严格升序、都在时长内，前奏开头、尾奏结尾', (_name, track) => {
    const cues = LYRICS[track.id]
    expect(cues[0]).toMatchObject({ start: 0, interlude: true })
    for (let i = 1; i < cues.length; i++) expect(cues[i].start).toBeGreaterThan(cues[i - 1].start)
    expect(cues[cues.length - 1].start).toBeLessThan(track.duration)
    expect(cues.at(-1)?.text).toBe('♪ 尾奏')
  })

  it('顺序：半生风雨 → 半杯 → 且让花开 → 又是星期一 → 偷得浮生半日闲 → 我自有我的调；歌词句数与演唱一致', () => {
    expect(PLAYLIST.map(t => t.title)).toEqual(['半生风雨', '半杯', '且让花开', '又是星期一', '偷得浮生半日闲', '我自有我的调'])
    const lines = (id: (typeof PLAYLIST)[number]['id']) => LYRICS[id].filter(c => !c.interlude)
    expect(lines('ban-sheng-feng-yu-1')).toHaveLength(44)
    expect(lines('ban-sheng-feng-yu-1').at(-4)?.text).toBe('土丘之上，山风悠悠')
    expect(lines('ban-bei')).toHaveLength(66)
    expect(lines('ban-bei').at(-1)?.text).toBe('好装明天')
    expect(lines('qie-rang-hua-kai')).toHaveLength(74)
    expect(lines('qie-rang-hua-kai').at(-1)?.text).toBe('且让花开')
    expect(lines('you-shi-xing-qi-yi')).toHaveLength(56)
    expect(lines('you-shi-xing-qi-yi').at(-1)?.text).toBe('我先去吃饭。')
    expect(lines('tou-de-fu-sheng')).toHaveLength(50)
    expect(lines('tou-de-fu-sheng').at(-1)?.text).toBe('明日再说吧')
    // 桥段比 Suno 原文多唱一遍「花落不欠春 / 云散不欠山」「一身烟火在人间 / 半身逍遥天地间」
    expect(lines('wo-zi-you-wo-de-diao')).toHaveLength(57)
    expect(lines('wo-zi-you-wo-de-diao').filter(c => c.text === '花落不欠春')).toHaveLength(3)
    expect(lines('wo-zi-you-wo-de-diao').at(-1)?.text).toBe('半身逍遥……')
  })
})
