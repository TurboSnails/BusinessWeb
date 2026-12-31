import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { erpPair } from './erpPair'
import { sha256 } from './factors'

const root = resolve(__dirname, '../../..')
const read = (rel: string) => readFileSync(resolve(root, rel), 'utf8')

const RF = 0.015 / 252
const FEE = 0.002 / 252

// ---------------------------------------------------------------- 自造夹具
/** 周一到周五的日历（不含节假日），含起止。 */
function weekdays(from: string, to: string): string[] {
  const out: string[] = []
  const d = new Date(`${from}T00:00:00Z`)
  const end = new Date(`${to}T00:00:00Z`)
  for (; d <= end; d.setUTCDate(d.getUTCDate() + 1)) if (d.getUTCDay() % 6 !== 0) out.push(d.toISOString().slice(0, 10))
  return out
}
/** 每日收益恒为 g 的收盘序列，起点 100。 */
function flat(dates: string[], g: number): [string, number][] {
  return dates.map((d, i) => [d, 100 * (1 + g) ** i])
}
function ld(closes: [string, number][], patch: Record<string, unknown> = {}, drop: string[] = []) {
  const days = closes.map(c => c[0])
  return {
    ledger: 'L-087',
    asOf: days[days.length - 1],
    params: { index: 'H00300' },
    units: { 'closes[][1]': '点（沪深 300 全收益 H00300）' },
    closes,
    readings: days.filter(d => !drop.includes(d)).map(d => [d, 0, 0, 0, 0, 0]),
    missing: drop,
    ...patch,
  }
}
type Spec = { date: string; tier: number; extra?: Record<string, unknown> }
function jsonl(specs: Spec[], firstPrev: number | null = 0.75): string {
  const lines: string[] = []
  let prev = '0'.repeat(64)
  specs.forEach((s, i) => {
    const row: Record<string, unknown> = {
      decision_date: s.date,
      written_at: `${s.date}T10:00:00Z`,
      erp: 3.1,
      z: 0.2,
      tier: s.tier,
      prev_sha256: prev,
      ...(i === 0 ? { prev_tier: firstPrev } : {}),
      ...s.extra,
    }
    const line = JSON.stringify(row)
    lines.push(line)
    prev = sha256(line)
  })
  return lines.join('\n') + '\n'
}

// 周一到周五日历：2026-12-31 是月末，次日 2027-01-01 周五按夹具也算交易日。
// 为贴合真实（元旦休市），夹具里把 01-01 去掉。
const CAL = weekdays('2026-12-28', '2027-02-03').filter(d => d !== '2027-01-01')
const closes = flat(CAL, 0.001)
const TWO = jsonl([
  { date: '2026-12-31', tier: 0.5 },
  { date: '2027-01-29', tier: 1 },
])
const ONE = jsonl([{ date: '2026-12-31', tier: 0.5 }])

describe('真实库', () => {
  it('l057.jsonl 首个决策已写入、收益日未到时应为 waiting', () => {
    const raw = read('public/data/erp-forward/l057.jsonl')
    const rows = raw.split('\n').filter(l => l.trim().startsWith('{'))
    const today = rows.length ? (JSON.parse(rows[rows.length - 1]) as { decision_date: string }).decision_date : '2026-12-18'
    const r = erpPair(raw, JSON.parse(read('public/data/limitdown-forward/l087.json')), today)
    expect(r.mode).toBe('waiting')
    expect(r.reference).toBe(true)
    expect(r.points).toEqual([])
    expect(r.waiting).toBe(true)
  })
  it('l087.json 的收盘日历与读数一致，夹具口径可用于真实文件', () => {
    const doc = JSON.parse(read('public/data/limitdown-forward/l087.json'))
    const c = doc.closes.map((x: unknown[]) => x[0])
    const u = [...new Set([...doc.readings.map((x: unknown[]) => x[0]), ...doc.missing])].sort()
    expect(u).toEqual(c)
  })
})

describe('手算', () => {
  it('只有首个决策：半仓，建仓日不计费，Bc 与 C 一致', () => {
    // 2026-12-31 决策，2027-01-04 成交（01-01 休市），01-05 起承担收益
    const cl = closes.filter(c => c[0] <= '2027-01-06')
    const r = erpPair(ONE, ld(cl), '2027-01-06')
    expect(r.mode).toBe('ready')
    expect(r.reference).toBe(true)
    expect(r.cadence).toBe('daily')
    expect(r.points.map(p => p.date)).toEqual(['2027-01-04', '2027-01-05', '2027-01-06'])
    expect(r.points[0]).toEqual({ date: '2027-01-04', nav: 1, benchmark: 1 })
    const a = 0.5 * 0.001 + 0.5 * RF - 0.5 * FEE
    expect(r.points[1].nav).toBeCloseTo(1 + a, 12)
    expect(r.points[2].nav).toBeCloseTo((1 + a) ** 2, 12)
    expect(r.points[2].benchmark).toBeCloseTo((1 + a) ** 2, 12)
    expect(r.note).toContain('会回改')
  })

  it('两个决策：成本只记在成交日，新档位 D+2 才生效，Bc 用整个窗口均仓', () => {
    const r = erpPair(TWO, ld(closes), '2027-02-03')
    expect(r.mode).toBe('ready')
    // 半仓：01-05 至 01-29 共 19 日，成交日 02-01 仍半仓且扣成本，02-02、02-03 满仓
    const a = 0.5 * 0.001 + 0.5 * RF - 0.5 * FEE
    const b = 0.001 - FEE
    const nav = (1 + a) ** 19 * (1 + a - 0.001 * 0.5) * (1 + b) ** 2
    const last = r.points[r.points.length - 1]
    expect(last.date).toBe('2027-02-03')
    expect(r.points).toHaveLength(23)
    expect(last.nav).toBeCloseTo(nav, 12)
    const wbar = (20 * 0.5 + 2 * 1) / 22
    const c = wbar * 0.001 + (1 - wbar) * RF - wbar * FEE
    expect(last.benchmark).toBeCloseTo((1 + c) ** 22, 12)
    // 02-01 当日：仍是半仓收益减成本
    const p = r.points.find(x => x.date === '2027-02-01')!
    expect(p.nav).toBeCloseTo((1 + a) ** 19 * (1 + a - 0.0005), 12)
  })

  it('漏写行沿用上月档位，无成本无变化', () => {
    const raw = jsonl([
      { date: '2026-12-31', tier: 0.5 },
      { date: '2027-01-29', tier: 0.5, extra: { missing: true, written_at: '2027-02-08T10:00:00Z' } },
    ])
    const r = erpPair(raw, ld(closes), '2027-02-10')
    expect(r.mode).toBe('ready')
    const last = r.points[r.points.length - 1]
    const a = 0.5 * 0.001 + 0.5 * RF - 0.5 * FEE
    expect(last.nav).toBeCloseTo((1 + a) ** 22, 12)
    expect(last.benchmark).toBeCloseTo((1 + a) ** 22, 12)
  })

  it('历史点不随后续数据改变，只有对照回改', () => {
    const early = erpPair(TWO, ld(closes.filter(c => c[0] <= '2027-02-02')), '2027-02-03')
    const late = erpPair(TWO, ld(closes), '2027-02-03')
    const same = early.points.length
    for (let i = 0; i < same; i++) expect(late.points[i].nav).toBeCloseTo(early.points[i].nav, 12)
    expect(late.points[same - 1].benchmark).not.toBeCloseTo(early.points[same - 1].benchmark, 9)
  })
})

describe('等待与截断', () => {
  it('决策已记但收盘还没到 D+2：waiting', () => {
    const r = erpPair(ONE, ld(closes.filter(c => c[0] <= '2027-01-04')), '2027-01-04')
    expect(r.mode).toBe('waiting')
    expect(r.points).toEqual([])
  })
  it('空记录由 factors 判定，晚于 2027-01-15 为 invalid', () => {
    expect(erpPair('', ld(closes), '2027-01-10').mode).toBe('waiting')
    expect(erpPair('', ld(closes), '2027-02-03').mode).toBe('invalid')
  })
  it('1 月决策尚未写入：宽限内截在决策日，不沿用旧档位到新生效日', () => {
    const r = erpPair(ONE, ld(closes.filter(c => c[0] <= '2027-02-02')), '2027-02-03')
    expect(r.mode).toBe('ready')
    expect(r.points[r.points.length - 1].date).toBe('2027-01-29')
    expect(r.note).toContain('不沿用旧档位')
  })
  it('超过 5 个交易日仍未写入：invalid', () => {
    const cl = flat(weekdays('2026-12-28', '2027-02-10').filter(d => d !== '2027-01-01'), 0.001)
    const r = erpPair(ONE, ld(cl), '2027-02-10')
    expect(r.mode).toBe('invalid')
    expect(r.error).toContain('未及时披露')
  })
})

describe('拒接', () => {
  it('记录缺月（跳过 2027-01）', () => {
    const raw = jsonl([
      { date: '2026-12-31', tier: 0.5 },
      { date: '2027-02-26', tier: 1 },
    ])
    const r = erpPair(raw, ld(flat(weekdays('2026-12-28', '2027-03-01'), 0.001)), '2027-03-01')
    expect(r.mode).toBe('invalid')
    expect(r.error).toContain('缺行')
  })
  it('哈希链被改', () => {
    const raw = TWO.replace('"tier":0.5', '"tier":1')
    expect(erpPair(raw, ld(closes), '2027-02-03').mode).toBe('invalid')
  })
  it('每日价格缺口：交易日在读数里但没有收盘', () => {
    const cl = closes.filter(c => c[0] !== '2027-01-12')
    const doc = ld(cl)
    doc.readings = closes.map(c => [c[0], 0, 0, 0, 0, 0])
    const r = erpPair(TWO, doc, '2027-02-03')
    expect(r.mode).toBe('invalid')
    expect(r.error).toContain('价格缺口')
  })
  it('收盘落后于读数', () => {
    const doc = ld(closes)
    doc.closes = closes.slice(0, -2)
    const r = erpPair(TWO, doc, '2027-02-03')
    expect(r.mode).toBe('invalid')
  })
  it('未来收盘日与未来决策日', () => {
    expect(erpPair(TWO, ld(closes), '2027-02-02').mode).toBe('invalid')
    expect(erpPair(TWO, ld(closes.filter(c => c[0] <= '2027-02-02')), '2027-01-20').mode).toBe('invalid')
  })
  it('收盘来源身份不符', () => {
    expect(erpPair(TWO, ld(closes, { ledger: 'L-001' }), '2027-02-03').mode).toBe('invalid')
    expect(erpPair(TWO, ld(closes, { params: { index: '000300' } }), '2027-02-03').mode).toBe('invalid')
    expect(erpPair(TWO, ld(closes, { units: { 'closes[][1]': '点（沪深 300 价格指数）' } }), '2027-02-03').mode).toBe('invalid')
    expect(erpPair(TWO, null, '2027-02-03').mode).toBe('invalid')
  })
  it('决策日不是月末最后一个交易日', () => {
    const raw = jsonl([{ date: '2026-12-30', tier: 0.5 }])
    const r = erpPair(raw, ld(closes), '2027-02-03')
    expect(r.mode).toBe('invalid')
    expect(r.error).toContain('首个决策日')
    const raw2 = jsonl([
      { date: '2026-12-31', tier: 0.5 },
      { date: '2027-01-28', tier: 1 },
    ])
    const r2 = erpPair(raw2, ld(closes), '2027-02-03')
    expect(r2.mode).toBe('invalid')
    expect(r2.error).toContain('最后一个交易日')
  })
  it('补写行与迟写行不接', () => {
    const late = jsonl([
      { date: '2026-12-31', tier: 0.5 },
      { date: '2027-01-29', tier: 1, extra: { late: true, written_at: '2027-02-03T10:00:00Z' } },
    ])
    expect(erpPair(late, ld(closes), '2027-02-03').error).toContain('补写')
    const slow = jsonl([
      { date: '2026-12-31', tier: 0.5 },
      { date: '2027-01-29', tier: 1, extra: { written_at: '2027-02-01T09:00:00Z' } },
    ])
    expect(erpPair(slow, ld(closes), '2027-02-03').error).toContain('未及时披露')
    const none = jsonl([{ date: '2026-12-31', tier: 0.5, extra: { written_at: null } }])
    expect(erpPair(none, ld(closes), '2027-02-03').error).toContain('written_at')
  })
  it('首个决策日不是 2026-12-31', () => {
    const cl = flat(weekdays('2026-12-28', '2027-02-03'), 0.001)
    const raw = jsonl([{ date: '2026-12-30', tier: 0.5 }])
    expect(erpPair(raw, ld(cl.filter(c => c[0] !== '2026-12-31')), '2027-02-03').mode).toBe('invalid')
  })
})
