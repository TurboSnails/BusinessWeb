// 用 public/data/strategy-kline 里真实生成的文件做回归（文件不在时跳过）。
import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { unwrapDataset } from '../../utils/datasetEnvelope'
import { mergeBars, reconcileProblem, tradeWindows } from './model'
import type { BarSeries, StrategyTrack } from './types'

const dir = 'public/data/strategy-kline'
const read = <T,>(f: string): T => unwrapDataset(JSON.parse(readFileSync(`${dir}/${f}.json`, 'utf8'))).data as T
const has = existsSync(`${dir}/l039-replay.json`) && existsSync(`${dir}/l069-silver.json`)

describe.skipIf(!has)('真实数据回归', () => {
  it('l039-replay：多个 BTC 分片合并后，第一根 2018-01-01、末根 2026-11-26，70 个成交日都有价格', () => {
    const track = read<StrategyTrack>('l039-replay')
    const code = track.series[0].code
    const parts = track.series.filter(s => s.code === code).map(s => read<BarSeries>(`bars/${s.seriesId}`))
    expect(parts.length).toBeGreaterThan(1)
    const bars = mergeBars(parts, track.segments)
    const days = (bars.bars as Array<[string, ...number[]]>).map(b => b[0])
    expect(days[0]).toBe('2018-01-01')
    expect(days.at(-1)).toBe('2026-11-26')
    expect(new Set(days).size).toBe(days.length)
    const have = new Set(days)
    const exec = (track.trades ?? []).filter(t => t.exec)
    expect(exec).toHaveLength(70)
    expect(exec.every(t => have.has(t.exec!))).toBe(true)
    expect(reconcileProblem(track.reconcile)).toBeNull()
  })

  it('l069-silver：按 SLV 暴露配对出 12 个已结束窗口，最后一个 2025-04-04 → 2025-06-04，期末持仓 SPY；逐笔仍是 24 笔', () => {
    const track = read<StrategyTrack>('l069-silver')
    const w = tradeWindows(track.trades!, track.series[0].code)
    expect(track.trades).toHaveLength(24)
    expect(w).toHaveLength(12)
    expect(w.every(x => x.close)).toBe(true)
    expect([w[0].from, w[0].to]).toEqual(['2008-09-17', '2008-11-17'])
    expect([w.at(-1)!.from, w.at(-1)!.to]).toEqual(['2025-04-04', '2025-06-04'])
    expect(track.trades!.at(-1)!.legs![0].code).toBe('SPY')
  })
})
