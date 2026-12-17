// @ts-ignore 测试在 Node 中运行
import { readFileSync } from 'node:fs'
// @ts-ignore
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { checkQuality, checkSeries } from './quality'
import { buildDigest } from './digest'
import type { MacroSnapshot } from './indicators'
import type { CnKey } from './china'

const us = JSON.parse(readFileSync(resolve('public/data/macro-us.json'), 'utf8')) as MacroSnapshot
const cn = JSON.parse(readFileSync(resolve('public/data/macro-cn.json'), 'utf8')) as MacroSnapshot<CnKey>
const series = (date: string, value: number) => ({ unit: '', latest: { date, value }, history: [] as [string, number][] })
const today = new Date('2026-10-05')

describe('数据体检', () => {
  it('按各指标自己的更新周期判断过期', () => {
    expect(checkSeries('vix', series('2026-10-01', 16), { maxAge: 7, range: [5, 90] }, today).quality).toBe('ok')
    expect(checkSeries('vix', series('2026-09-01', 16), { maxAge: 7, range: [5, 90] }, today).quality).toBe('stale')
    // 核心 PCE 本来就滞后约两个月公布，8 月数据在 10 月初仍算新鲜
    expect(checkSeries('corePce', series('2026-08-01', 3), { maxAge: 95, range: [-3, 15] }, today).quality).toBe('ok')
  })

  it('个人储蓄率与 corePce 同批 BEA 发布：下一期前 10 月读数不算过期，错过一期或异常仍报', () => {
    const rule = { maxAge: 95, range: [-5, 40] as [number, number] }
    const dec17 = new Date('2026-12-17')
    // 10 月数据 11-25 发布，11 月数据 12-23 才发布；12-17 停在 10-01（77 天）属正常
    expect(checkSeries('saving', series('2026-10-01', 4.1), rule, dec17).quality).toBe('ok')
    // 仍停在 9 月读数（107 天）或超过 95 天阈值 → 过期
    expect(checkSeries('saving', series('2026-09-01', 4.1), rule, dec17).quality).toBe('stale')
    expect(checkSeries('saving', series('2026-10-01', 4.1), rule, new Date('2027-01-06')).quality).toBe('stale')
    // 异常值仍报，不因放宽龄限放过
    expect(checkSeries('saving', series('2026-10-01', 99), rule, dec17).quality).toBe('invalid')
  })

  it('中国 PMI 按统计局月末发布节奏判断：下一期发布前不算过期，错过一期才过期', () => {
    const at = (date: string, d: string) => checkQuality(us, { ...cn, series: { ...cn.series, pmi: { ...cn.series.pmi, latest: { date, value: 49.3 } }, nmpmi: { ...cn.series.nmpmi, latest: { date, value: 49.7 } } } }, new Date(d)).cn
    // 10 月读数（标 10-01，10-31 发布）：11 月读数 11-30 才发布，期间（含 11-28 的 58 天、12-02 的 62 天）都正常
    for (const d of ['2026-11-20', '2026-11-28', '2026-11-30', '2026-12-02']) {
      expect(at('2026-10-01', d).pmi.quality).toBe('ok')
      expect(at('2026-10-01', d).nmpmi.quality).toBe('ok')
    }
    // 11-30 发布的 11 月读数到 12-06 仍没进来，才是真的没更新
    expect(at('2026-10-01', '2026-12-06').pmi.quality).toBe('stale')
    expect(at('2026-09-01', '2026-11-28').nmpmi.quality).toBe('stale')
  })

  it('超出合理范围判为异常，没拉到判为缺失', () => {
    expect(checkSeries('vix', series('2026-10-01', -3), { maxAge: 7, range: [5, 90] }, today).quality).toBe('invalid')
    expect(checkSeries('vix', undefined, { maxAge: 7, range: [5, 90] }, today).quality).toBe('missing')
  })

  it('阶段信号里有不可靠项时单独点名', () => {
    const bad = { ...us, series: { ...us.series, vix: { ...us.series.vix, latest: { date: '2026-10-01', value: 999 } } } }
    const r = checkQuality(bad, cn, today)
    expect(r.us.vix.quality).toBe('invalid')
    expect(r.stageAffected).toContain('vix')
  })

  it('异常读数不交给模型，过期读数带标记交给模型', () => {
    const bad = { ...us, series: { ...us.series, vix: { ...us.series.vix, latest: { date: '2026-10-01', value: 999 } }, hy: { ...us.series.hy, latest: { date: '2026-08-01', value: 330 } } } }
    const d = buildDigest(bad, cn, checkQuality(bad, cn, today))
    const vix = d.us.find(r => r.指标.startsWith('VIX'))!
    const hy = d.us.find(r => r.指标.startsWith('高收益债'))!
    expect(vix.读数).toBeNull()
    expect(vix.近一年).toEqual([])
    expect(vix.数据状态).toBe('异常')
    expect(hy.读数).toBe(330)
    expect(hy.数据状态).toBe('过期')
    expect(d.dataQuality.阶段信号受影响).toEqual(expect.arrayContaining(['vix', 'hy']))
  })
})
