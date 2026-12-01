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

describe('《半生风雨》三版歌词时间轴', () => {
  it.each(PLAYLIST.map(t => [t.subtitle, t] as const))('%s：从 0 开始、严格升序、都在时长内，44 句歌词加前奏间奏尾奏', (_name, track) => {
    const cues = LYRICS[track.id]
    expect(cues[0].start).toBe(0)
    for (let i = 1; i < cues.length; i++) expect(cues[i].start).toBeGreaterThan(cues[i - 1].start)
    expect(cues[cues.length - 1].start).toBeLessThan(track.duration)
    expect(cues.filter(c => !c.interlude)).toHaveLength(44)
    expect(cues.filter(c => c.interlude).map(c => c.text)).toEqual(['♪ 前奏', '♪ 间奏', '♪ 尾奏'])
  })

  it('顺序：其一、其二是「土丘之上」版，其三是「山还是山」版', () => {
    expect(PLAYLIST.map(t => t.subtitle)).toEqual(['其一', '其二', '其三'])
    const outro = (id: (typeof PLAYLIST)[number]['id']) => LYRICS[id].filter(c => !c.interlude).at(-4)?.text
    expect(outro('ban-sheng-feng-yu-1')).toBe('土丘之上，山风悠悠')
    expect(outro('ban-sheng-feng-yu-2')).toBe('土丘之上，山风悠悠')
    expect(outro('ban-sheng-feng-yu-3')).toBe('山还是山，风还是风')
  })
})
