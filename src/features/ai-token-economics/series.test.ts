import { describe, expect, it } from 'vitest'
import {
  OPENROUTER, RAMP_DAILY_META, RAMP_MONTHLY, REVENUE,
  adoptionSeries, anthropicPassesOpenAI, epochGroup, epochSeries, monthlyAt, openRouterMarkers, openRouterShareSeries, openRouterTotalSeries,
  rampChange, rampDay, rampDays, rampPriceSeries, rebase, revenueSeries,
} from './series'
import { SAVED_SNAPSHOTS } from './data'
import { SNAPSHOT_COLUMNS, snapshotsCsv } from './SnapshotTable'

const DAY = 864e5
const ms = (t: string) => Date.parse(`${t}T00:00:00Z`)

describe('Ramp 逐日 Token（网页存档）', () => {
  const days = rampDays()
  it('2025-01-01 至 2026-10-11 逐日连续，没有缺日', () => {
    expect(RAMP_DAILY_META.coverage).toEqual(['2025-01-01', '2026-10-11'])
    for (let i = 1; i < days.length; i++) expect(ms(days[i].t) - ms(days[i - 1].t)).toBe(DAY)
  })
  it('与 Tokenomics 表同一口径：2026-10-11、09-13 的综合价与分家价格一致到分', () => {
    const s = SAVED_SNAPSHOTS.find(x => x.weekEnding === '2026-10-11')!
    const now = rampDay('2026-10-11')!, prev = rampDay('2026-09-13')!
    expect(now.price!.toFixed(2)).toBe(s.price.combined.now.toFixed(2))
    expect(prev.price!.toFixed(2)).toBe(s.price.combined.prev.toFixed(2))
    expect(now.openai!.toFixed(2)).toBe(s.price.openai.now.toFixed(2))
    expect(now.anthropic!.toFixed(2)).toBe(s.price.anthropic.now.toFixed(2))
    expect(prev.anthropic!.toFixed(2)).toBe(s.price.anthropic.prev.toFixed(2))
  })
  it('一年间用量增幅大于花费增幅，单价下降（图注引用的数字）', () => {
    const c = rampChange('2025-10-11', '2026-10-11')!
    expect(c.tokens).toBeCloseTo(11.03, 1)
    expect(c.cost).toBeCloseTo(6.82, 1)
    expect(c.price).toBeCloseTo(-0.381, 2)
    expect(c.tokens).toBeGreaterThan(c.cost)
  })
  it('价格图：逐日线之后补上 Tokenomics 表的后续各期', () => {
    const dots = rampPriceSeries(SAVED_SNAPSHOTS).find(s => s.key === 'combined-table')!
    expect(dots.points.map(p => p.t)).toEqual(SAVED_SNAPSHOTS.filter(s => s.weekEnding > '2026-10-11').map(s => s.weekEnding))
  })
  it('以区间首日为 100 的指数', () => {
    expect(rebase([{ t: 'a', v: null }, { t: 'b', v: 4 }, { t: 'c', v: 8 }]).map(p => p.v)).toEqual([null, 100, 200])
    expect(rebase([{ t: '2025-01-01', v: 2 }, { t: '2025-06-01', v: 4 }, { t: '2025-07-01', v: 8 }], '2025-06-01').map(p => p.v)).toEqual([50, 100, 200])
  })
})

describe('Ramp 月度序列', () => {
  it('2023-07 起逐月连续，最新一月与页面表格一致', () => {
    const m = RAMP_MONTHLY.months
    expect(m[0]).toBe('2023-07-01')
    for (let i = 1; i < m.length; i++) {
      const [y0, m0] = m[i - 1].split('-').map(Number), [y1, m1] = m[i].split('-').map(Number)
      expect((y1 - y0) * 12 + (m1 - m0)).toBe(1)
    }
    expect(m.length).toBeGreaterThanOrEqual(40)
    // Ramp 每月修订旧月份（数据工作流整段替换），这里只卡量级：2026-12-01 版 56.8 / 44.8 / 10199.2，12-04 版 56.755 / 44.733 / 10130.35
    const oct = monthlyAt('2026-10-01')!
    const near = (v: number | null, ref: number, tol: number) => expect(Math.abs((v ?? Number.NaN) / ref - 1)).toBeLessThan(tol)
    near(oct.adoption, 56.8, 0.03)
    near(oct.vendors.Anthropic, 44.8, 0.03)
    near(oct.top1, 10199.2, 0.1)
  })
  it('Anthropic 采用率 2026-05 起超过 OpenAI', () => {
    expect(anthropicPassesOpenAI()).toBe('2026-05-01')
  })
  it('采用率序列：每条线与月份对齐', () => {
    for (const s of adoptionSeries()) expect(s.points).toHaveLength(RAMP_MONTHLY.months.length)
  })
})

describe('OpenRouter 周度', () => {
  const totals = OPENROUTER.totals
  it('周一起算、每周连续，没有重复周', () => {
    for (let i = 1; i < totals.length; i++) expect(ms(totals[i].week) - ms(totals[i - 1].week)).toBe(7 * DAY)
    expect(new Set(totals.map(r => r.week)).size).toBe(totals.length)
    expect(totals[0].week <= '2024-03-11').toBe(true)
  })
  it('每条记录都写明来自哪一版（网页存档或接口）', () => {
    for (const r of totals) expect(r.vintage).toMatch(/^(wayback:\d{14}|api:\d{4}-\d{2}-\d{2})$/)
    for (const r of OPENROUTER.authors) expect(r.vintage).toMatch(/^(wayback:\d{14}|api:\d{4}-\d{2}-\d{2})$/)
  })
  it('标出换口径与开始计入 BYOK 的位置', () => {
    const marks = openRouterMarkers()
    expect(marks.map(m => m.label)).toEqual(['换口径', '计入 BYOK'])
    expect(marks[0].t).toBe('2024-09-09')
  })
  it('不含 BYOK 的虚线只在两者不同之后出现，且不大于总量', () => {
    const [all, organic] = openRouterTotalSeries()
    expect(organic.points.length).toBeGreaterThan(0)
    for (const p of organic.points) {
      const a = all.points.find(x => x.t === p.t)!
      expect(p.v!).toBeLessThanOrEqual(a.v!)
    }
  })
  it('份额：不在前 9 名的周是缺口（null），不是 0', () => {
    const xai = openRouterShareSeries().find(s => s.key === 'x-ai')!
    expect(xai.points.some(p => p.v === null)).toBe(true)
    expect(xai.points.every(p => p.v === null || p.v > 0)).toBe(true)
  })
})

describe('Epoch 与收入', () => {
  it('MMLU GPT-4 水平：37.5 美元 → 0.175 美元', () => {
    const g = epochGroup('MMLU', 'GPT-4-0314')!
    expect(g.points[0].price).toBe(37.5)
    expect(g.points[g.points.length - 1].price).toBe(0.175)
    expect(epochSeries().every(s => s.step)).toBe(true)
  })
  it('收入数字都有出处与来源类型；年化收入按日期升序', () => {
    for (const p of REVENUE.points) {
      expect(p.url).toMatch(/^https:\/\//)
      expect(['公司公告', '公开报道', '招股书（媒体报道）']).toContain(p.sourceType)
      expect(['年化收入', '季度收入']).toContain(p.metric)
      expect(p.valueB).toBeGreaterThan(0)
    }
    for (const s of revenueSeries('年化收入')) {
      const ts = s.points.map(p => p.t)
      expect(ts).toEqual([...ts].sort())
      expect(ts.length).toBeGreaterThanOrEqual(8)
    }
  })
})

describe('历次快照表', () => {
  it('CSV 含表头、每期一行，带存档出处', () => {
    const csv = snapshotsCsv(SAVED_SNAPSHOTS)
    const lines = csv.trim().split('\n')
    expect(lines[0].split(',').slice(0, SNAPSHOT_COLUMNS.length)).toEqual(SNAPSHOT_COLUMNS.map(c => c.key))
    expect(lines).toHaveLength(SAVED_SNAPSHOTS.length + 1)
    expect(csv).toContain('web.archive.org')
  })
  it('补齐了 2026-10-23 当周，并注明 Ramp 修订过', () => {
    const s = SAVED_SNAPSHOTS.find(x => x.weekEnding === '2026-10-23')!
    expect(s.price.combined.now).toBe(0.56)
    expect(s.archive).toContain('20261110031408')
    expect(s.note).toContain('修订')
  })
})
