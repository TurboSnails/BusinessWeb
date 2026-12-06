import { describe, expect, it } from 'vitest'
// 规则代码：说明书里的数字必须和它一致
import { BREAKERS, COMPONENTS, PILLARS, RULE_VERSION, TIERS } from '../../../scripts/lib/macro-posture/model.mjs'
// 九格名称与做法：数据文件里的 matrix 由 scripts/lib/combined-strategy/matrix.mjs 的 CELL_NAMES / CELL_ACTIONS 生成
import combined from '../../../public/data/combined-strategy.json'
// 回测数字：主表与成本来自每月更新的数据文件；统计检验与月末收盘口径来自固定的研究结果
import macro from '../../../public/data/macro-posture.json'
import significance from '../../../docs/research/macro-significance-2026-11-25/results.json'
import monthEnd from '../../../docs/research/month-end-close-2026-11-25/results.json'
import robustness from '../../../docs/research/robustness-2026-11-25/results.json'
// 上限对照（第二章）：各上限来自降波动确认检验的上限表与分块自助法区间；三地股票合计来自 L-113
import capTable from '../../../docs/research/vol-target-confirm-2026-11-25/cap-table.json'
import capIntervals from '../../../docs/research/vol-target-confirm-2026-11-25/cap-intervals.json'
import sizing from '../../../docs/research/portfolio-sizing-2026-11-30/results.json'
// 按收益目标的配置：页面数据由 scripts/export-return-objective.mjs 从研究结果导出
import returnObjective from '../../data/return-objective.json'
import returnObjectiveResults from '../../../docs/research/return-objective-2026-11-28/results.json'
import { STRATEGY_SPECS, currentSpec, findSpec } from './all'
import { CURRENT_SPEC, SPEC_VERSIONS, currentSpec as pageCurrentSpec, loadSpec } from './index'
import type { SpecSection } from './types'

const tableRows = (section: SpecSection | undefined, caption?: string) =>
  section?.blocks.flatMap(block => block.type === 'table' && (caption == null || block.caption === caption) ? block.rows : []) ?? []

describe('版本登记', () => {
  it('版本号是语义化版本、互不重复，且恰好一个现行版本，排在最前', () => {
    const versions = STRATEGY_SPECS.map(spec => spec.version)
    expect(versions.every(v => /^\d+\.\d+\.\d+$/.test(v))).toBe(true)
    expect(new Set(versions).size).toBe(versions.length)
    expect(STRATEGY_SPECS.filter(spec => spec.status === 'current')).toHaveLength(1)
    expect(STRATEGY_SPECS[0].status).toBe('current')
    expect(currentSpec().version).toBe(STRATEGY_SPECS[0].version)
  })

  it('页面用的目录（catalog.ts）与 specs/ 下的全部版本一致：现行版本、版本号顺序与日期', () => {
    expect(CURRENT_SPEC).toBe(currentSpec())
    expect(pageCurrentSpec()).toBe(CURRENT_SPEC)
    expect(SPEC_VERSIONS).toEqual(STRATEGY_SPECS.map(spec => ({ version: spec.version, date: spec.date })))
  })

  it('loadSpec 按需加载已归档版本，内容与全量引入相同；现行版本不再加载，未知版本返回 null', async () => {
    expect(await loadSpec(`v${CURRENT_SPEC.version}`)).toBe(CURRENT_SPEC)
    for (const spec of STRATEGY_SPECS) expect(await loadSpec(spec.version)).toEqual(spec)
    expect(await loadSpec('9.9.9')).toBeNull()
  })

  it('findSpec 接受带 v 前缀的版本号，找不到返回 null', () => {
    const v = STRATEGY_SPECS[0].version
    expect(findSpec(`v${v}`)?.version).toBe(v)
    expect(findSpec('9.9.9')).toBeNull()
    expect(findSpec(null)).toBeNull()
  })

  it('每个版本的章节 id 不重复，每章都有内容', () => {
    for (const spec of STRATEGY_SPECS) {
      const ids = spec.sections.map(section => section.id)
      expect(new Set(ids).size).toBe(ids.length)
      expect(spec.sections.every(section => section.blocks.length > 0)).toBe(true)
      expect(spec.changes.length).toBeGreaterThan(0)
    }
  })
})

describe('现行说明书与规则代码一致', () => {
  const spec = currentSpec()
  const section = (id: string) => spec.sections.find(s => s.id === id)

  it('宏观攻守的规则版本与代码相同', () => {
    expect(spec.components.find(c => c.label === '宏观攻守')?.version).toBe(RULE_VERSION)
  })

  it('五档的名称、分数线与仓位比例与代码相同', () => {
    const rows = tableRows(section('tiers'))
    expect(rows.map(row => row[0])).toEqual(TIERS.map(tier => tier.label))
    expect(rows.map(row => row[2])).toEqual(TIERS.map(tier => `${Math.round(tier.equityShare * 100)}%`))
    const bounds = rows.map(row => row[1]).join(' ')
    for (const n of [TIERS[0].min, TIERS[1].min, TIERS[3].max, TIERS[4].max]) {
      expect(bounds).toContain(Math.abs(n ?? NaN).toFixed(2))
    }
  })

  it('四根支柱的权重与指标数量与代码相同', () => {
    const tables = section('macro-score')?.blocks.filter(block => block.type === 'table') ?? []
    expect(tables).toHaveLength(PILLARS.length)
    PILLARS.forEach((pillar, i) => {
      const table = tables[i]
      if (table.type !== 'table') throw new Error('not table')
      expect(table.caption).toBe(`${pillar.title}（权重 ${Math.round(pillar.weight * 100)}%）`)
      expect(table.rows).toHaveLength(COMPONENTS.filter(c => c.pillar === pillar.id).length)
    })
    expect(section('macro-score')?.title).toContain(`${COMPONENTS.length} 项指标`)
  })

  it('熔断条数、名称与封顶档位与代码相同', () => {
    const rows = tableRows(section('breakers'))
    expect(rows.map(row => row[0])).toEqual(BREAKERS.map(b => b.label))
    expect(rows.map(row => row[2])).toEqual(
      BREAKERS.map(b => TIERS.find(t => t.id === b.cap)?.label),
    )
  })

  it('九格的名称与做法文字和数据文件逐字相同', () => {
    const side: Record<string, string> = { 进攻侧: 'offense', 中性: 'neutral', 防守侧: 'defense' }
    const heat: Record<string, string> = { 偏冷: 'cold', 居中: 'mid', 偏热: 'hot' }
    const cells = combined.matrix as { macroSide: string; heat: string; name: string; action: string }[]
    const rows = tableRows(section('matrix'))
    expect(rows).toHaveLength(cells.length)
    for (const row of rows) {
      const cell = cells.find(c => c.macroSide === side[row[0]] && c.heat === heat[row[1]])
      expect(cell?.name).toBe(row[2])
      expect(cell?.action).toBe(row[3])
    }
  })
})

/** 说明书里的数字：「−19.96%」「+0.16」「0.17（Holm）」「−33.0%（2020-02 至 03）」→ 数值（百分号不换算） */
const num = (text: string) => {
  const match = text.replace(/−/g, '-').match(/[-+]?\d+(\.\d+)?/)
  if (!match) throw new Error(`没有数字：${text}`)
  return Number(match[0])
}
const range = (text: string) => text.replace(/−/g, '-').split('至').map(part => num(part))
const expectNear = (label: string, actual: number, expected: number, tolerance: number) => {
  expect(Math.abs(actual - expected), `${label}：说明书 ${actual}，数据 ${expected}`).toBeLessThanOrEqual(tolerance + 1e-9)
}

describe('现行版本的回测数字与数据一致', () => {
  const spec = currentSpec()
  const section = (id: string) => spec.sections.find(s => s.id === id)
  // 数据截止月与说明书相同（成文时）按显示精度的一个单位核对（容许数据小幅修订造成的进位）；
  // 之后数据逐月延长，只防止抄错行、写错数量级
  const strict = macro.backtest.end === spec.dataThrough
  const tol = (rounding: number, drift: number) => (strict ? rounding : drift)
  const variant = (id: string) => {
    const row = macro.backtest.variants.find(v => v.id === id)
    if (!row) throw new Error(`缺少回测方案 ${id}`)
    return row
  }

  it('全样本主表与 macro-posture.json 的回测方案一致', () => {
    const ids: Record<string, string> = {
      '本策略（宏观攻守 v2.2）': 'full', 仅十个月均线: 'trend', 恒定七成股票: 'static70', 全程持有标普: 'buyhold',
    }
    const rows = tableRows(section('evidence'), '全样本（实时数据，月均价口径：用于比较各写法，回撤偏浅，不是主口径）')
    expect(rows.map(row => row[0])).toEqual(Object.keys(ids))
    for (const row of rows) {
      const v = variant(ids[row[0]])
      expectNear(`${row[0]} 年化`, num(row[1]), v.cagr * 100, tol(0.01, 0.5))
      expectNear(`${row[0]} 波动`, num(row[2]), v.vol * 100, tol(0.01, 0.5))
      expectNear(`${row[0]} 最大回撤`, num(row[3]), v.maxDd * 100, tol(0.01, 8))
      expectNear(`${row[0]} 夏普`, num(row[4]), v.sharpe, tol(0.01, 0.1))
      expectNear(`${row[0]} 平均仓位`, num(row[5]), v.avgEquity * 100, tol(0.1, 3))
      expectNear(`${row[0]} 年均换档`, num(row[6]), v.switchesPerYear, tol(0.1, 0.5))
    }
  })

  it('成本敏感度与 macro-posture.json 一致', () => {
    const text = section('execution')?.blocks.find(block => block.type === 'p' && block.text.startsWith('成本：'))
    if (!text || text.type !== 'p') throw new Error('缺少成本段落')
    const [switches, turnover, , drag1, , drag3] = (text.text.replace(/−/g, '-').match(/\d+(\.\d+)?/g) ?? []).map(Number)
    const { costs } = macro.backtest
    expectNear('年均换档', switches, variant('full').switchesPerYear, tol(0.1, 0.5))
    expectNear('年换手', turnover, costs.turnoverPerYear * 100, tol(1, 10))
    expectNear('单边 0.10% 的拖累', drag1, costs.rows.find(r => r.cost === 0.001)!.drag * 100, tol(0.01, 0.05))
    expectNear('单边 0.30% 的拖累', drag3, costs.rows.find(r => r.cost === 0.003)!.drag * 100, tol(0.01, 0.1))
  })

  it('统计检验表与 macro-significance 研究结果一致', () => {
    const ids: Record<string, keyof typeof significance.comparisons> = {
      '本策略 vs 恒定七成': 'static70', '本策略 vs 全程持有': 'buyhold', '本策略 vs 十个月均线': 'trend',
    }
    const rows = tableRows(section('evidence'), '统计检验：夏普差是否超出运气范围（2026-11-25 预注册，全样本 644 个月）')
    expect(rows.map(row => row[0])).toEqual(Object.keys(ids))
    for (const row of rows) {
      const c = significance.comparisons[ids[row[0]]]
      expectNear(`${row[0]} 夏普差`, num(row[1]), c.point, 0.005)
      expectNear(`${row[0]} HAC p`, num(row[2]), c.hac.p, 0.0005)
      const [low, high] = range(row[3])
      expectNear(`${row[0]} 区间下限`, low, c.boot['12'].low, 0.0005)
      expectNear(`${row[0]} 区间上限`, high, c.boot['12'].high, 0.0005)
      expectNear(`${row[0]} 校正后 p`, num(row[4]), c.holm.hac, 0.005)
    }
  })

  it('月末收盘价口径表与 month-end-close 研究结果一致', () => {
    const ids: Record<string, keyof typeof monthEnd.table.E1> = {
      '本策略（宏观攻守 v2.2）': 'strategy', 仅十个月均线: 'trend', 恒定七成股票: 'static70', 全程持有标普: 'buyhold',
    }
    const block = section('evidence')?.blocks.find(b => b.type === 'table' && b.caption?.startsWith('主口径：次月第 3 个交易日收盘成交'))
    if (!block || block.type !== 'table') throw new Error('缺少次月第 3 个交易日成交、按日净值的主口径表')
    expect(block.rows.map(row => row[0])).toEqual(Object.keys(ids))
    for (const row of block.rows) {
      const r = monthEnd.table.E1[ids[row[0]]]
      const daily = monthEnd.e1DailyDrawdown[ids[row[0]]]
      expectNear(`${row[0]} 年化`, num(row[1]), r.cagr * 100, 0.005)
      expectNear(`${row[0]} 波动`, num(row[2]), r.vol * 100, 0.005)
      expectNear(`${row[0]} 按月回撤`, num(row[3]), r.maxDd * 100, 0.005)
      expectNear(`${row[0]} 按日回撤`, num(row[4]), daily.maxDd * 100, 0.05)
      expect(row[4]).toContain(daily.trough.slice(0, 4))
      expectNear(`${row[0]} 夏普`, num(row[5]), r.sharpe, 0.005)
    }
    expect(monthEnd.verdict.text).toBe('月末收盘口径下结论不变')
    expect(JSON.stringify(section('evidence'))).toContain(monthEnd.verdict.text)
  })

  it('稳健性检验表与 robustness 研究结果一致', () => {
    const block = section('evidence')?.blocks.find(b => b.type === 'table' && b.caption?.startsWith('稳健性检验'))
    if (!block || block.type !== 'table') throw new Error('缺少稳健性检验表')
    const [param, primary, secondary] = block.rows
    const { random } = robustness.A
    expect(param[2]).toBe(robustness.A.verdict)
    expect(param[1]).toContain(`第 ${(random.productionSharpePercentile * 100).toFixed(1)} 百分位`)
    expect(param[1]).toContain(`夏普中位 ${random.sharpe.median.toFixed(2)}`)
    expect(param[1]).toContain(`${random.sharpe.p5.toFixed(2)}–${random.sharpe.p95.toFixed(2)}`)
    expect(param[1]).toContain(`回撤中位 −${Math.abs(random.maxDd.median * 100).toFixed(1)}%`)
    expect(random.shareBoth).toBe(1)
    expect(primary[2]).toBe(robustness.B.verdict)
    for (const [row, w] of [[primary, robustness.B.primary], [secondary, robustness.B.secondary]] as const) {
      const s = w.perf.strategy
      const c = w.perf.static70
      expect(row[0]).toContain(`${w.from} 至 ${w.to}`)
      expect(row[0]).toContain(`${w.months} 个月`)
      expect(row[1]).toContain(`本策略年化 ${(s.cagr * 100).toFixed(2)}%、回撤 −${Math.abs(s.maxDd * 100).toFixed(2)}%、夏普 ${s.sharpe.toFixed(2)}`)
      expect(row[1]).toContain(`恒定七成 ${(c.cagr * 100).toFixed(2)}%、−${Math.abs(c.maxDd * 100).toFixed(2)}%、${c.sharpe.toFixed(2)}`)
    }
    expect(JSON.stringify(section('alternatives'))).toContain('维持现金')
    expect(Object.values(robustness.C.verdicts).every(v => v === '不采用，维持现金')).toBe(true)
  })
})


describe('上限对照（第二章）与研究结果一致', () => {
  const spec = currentSpec()
  const scope = spec.sections.find(s => s.id === 'scope')
  const caption = '上限对照（1973–2026，次月第 3 个交易日收盘成交、按日净值；对照一直持有标普）'
  const hold = { cagr: monthEnd.table.E1.buyhold.cagr, maxDd: monthEnd.e1DailyDrawdown.buyhold.maxDd }
  const caps = ['1', '0.8', '0.7', '0.6'] as const

  it('四个上限与持有标普：年化、按日回撤、较差 5% 情形、与持有标普之差、护栏，按显示精度一位小数', () => {
    const rows = tableRows(scope, caption)
    expect(rows).toHaveLength(caps.length + 1)
    caps.forEach((key, i) => {
      const row = rows[i]
      const r = capTable['1973–2026'][key]
      expect(num(row[0])).toBe(Number(key) * 100)
      expectNear(`${row[0]} 年化`, num(row[1]), r.cagr * 100, 0.05)
      expectNear(`${row[0]} 回撤`, num(row[2]), r.dailyMaxDd * 100, 0.05)
      expectNear(`${row[0]} 较差 5%`, num(row[3]), capIntervals.caps[key].dailyMaxDd.p5 * 100, 0.05)
      const dCagr = (r.cagr - hold.cagr) * 100
      const dDd = (Math.abs(r.dailyMaxDd) - Math.abs(hold.maxDd)) * 100
      expectNear(`${row[0]} 年化差`, num(row[4]), dCagr, 0.05)
      expectNear(`${row[0]} 回撤差`, num(row[5]), dDd, 0.05)
      // 目标第一条：年化多出的大于回撤加深的；第二条（护栏）：年化最多少 1 个百分点
      expect(dCagr > dDd).toBe(true)
      expect(row[6]).toBe(dCagr >= -1 ? '守住' : '没守住')
    })
    const last = rows[caps.length]
    expectNear('持有标普 年化', num(last[1]), hold.cagr * 100, 0.05)
    expectNear('持有标普 回撤', num(last[2]), hold.maxDd * 100, 0.05)
    // 建议值是唯一守住护栏的那一行，且最深回撤发生在 2020 年
    expect(rows.filter(row => row[6] === '守住').map(row => row[0])).toEqual(['100%（建议）'])
    expect(monthEnd.e1DailyDrawdown.strategy.trough.slice(0, 4)).toBe('2020')
    expectNear('100% 回撤与主口径相同', capTable['1973–2026']['1'].dailyMaxDd, monthEnd.e1DailyDrawdown.strategy.maxDd, 1e-9)
  })

  it('三地股票合计一段引用的 L-113 数字与结果一致；第十章的损失预期按 100% 写', () => {
    const text = JSON.stringify(scope)
    for (const share of ['0.35', '0.5', '0.75', '1.0'] as const) {
      const mdd = (sizing.grid.bond as Record<string, { full: { mdd: number } }>)[share].full.mdd
      expect(text).toContain(`${Math.round(Number(share) * 100)}% 时${share === '0.35' ? '最大回撤 ' : ' '}−${Math.abs(mdd * 100).toFixed(1)}%`)
    }
    expect(text).not.toContain('检查线：')
    const matrix = JSON.stringify(spec.sections.find(s => s.id === 'matrix'))
    expect(matrix).toContain(`按日跌了 ${Math.abs(capTable['1973–2026']['1'].dailyMaxDd * 100).toFixed(1)}%`)
    expect(matrix).toContain(`约 −${Math.abs(capIntervals.caps['1'].dailyMaxDd.p5 * 100).toFixed(1)}%`)
  })
})

describe('按收益目标的配置（第十七章）与导出数据、研究结果一致', () => {
  const spec = currentSpec()
  const section = spec.sections.find(s => s.id === 'return-objective')
  const gross = returnObjectiveResults.us.monthly.gross

  it('现行版本有这一章，且原有十六章的 id 与顺序不变', () => {
    expect(section).toBeDefined()
    expect(spec.sections.map(s => s.id).slice(0, 16)).toEqual(
      findSpec('1.2.8')!.sections.map(s => s.id),
    )
  })

  it('映射表：v2.2 列 = 规则代码五档；× 1.3 对照列 = 各档 × 1.3、上限 130%，且与研究写死的映射相同', () => {
    const rows = tableRows(section, '× 1.3 对照的五档仓位')
    expect(rows.map(row => row[0])).toEqual(TIERS.map(tier => tier.label))
    TIERS.forEach((tier, i) => {
      const m13 = Math.min(tier.equityShare * 1.3, 1.3)
      expect(num(rows[i][2])).toBeCloseTo(tier.equityShare * 100, 6)
      expect(num(rows[i][1])).toBeCloseTo(m13 * 100, 6)
      const frozen = (returnObjectiveResults.meta.mapping.M13 as Record<string, number>)[tier.id]
      expect(frozen).toBeCloseTo(m13, 9)
    })
  })

  it('回测对照表与 results.json 一致（显示精度一位小数）', () => {
    const block = section?.blocks.find(b => b.type === 'table' && b.caption?.startsWith('回测对照'))
    if (!block || block.type !== 'table') throw new Error('缺少回测对照表')
    expect(block.caption).toContain(`${returnObjectiveResults.meta.monthly.from} 至 ${returnObjectiveResults.meta.monthly.to}`)
    const ids = ['M13', 'v22', 'buyhold'] as const
    expect(block.rows).toHaveLength(ids.length)
    block.rows.forEach((row, i) => {
      const p = gross[ids[i]].periods
      expectNear(`${row[0]} 年化`, num(row[1]), p.full.cagr * 100, 0.05)
      expectNear(`${row[0]} 回撤`, num(row[2]), p.full.maxDd * 100, 0.05)
      expectNear(`${row[0]} 夏普`, num(row[3]), p.full.sharpe, 0.005)
      expectNear(`${row[0]} 平均仓位`, num(row[4]), p.full.avgExposure * 100, 0.05)
      const [earlyCagr, earlyDd] = row[5].split('/').map(num)
      const [lateCagr, lateDd] = row[6].split('/').map(num)
      expectNear(`${row[0]} 1973–1999 年化`, earlyCagr, p['1973_1999'].cagr * 100, 0.05)
      expectNear(`${row[0]} 1973–1999 回撤`, earlyDd, p['1973_1999'].maxDd * 100, 0.05)
      expectNear(`${row[0]} 2000–2026 年化`, lateCagr, p['2000_2026'].cagr * 100, 0.05)
      expectNear(`${row[0]} 2000–2026 回撤`, lateDd, p['2000_2026'].maxDd * 100, 0.05)
    })
  })

  it('v2.2 与持有标普两行与 macro-posture.json 的主表一致（同一套回测，不另算）', () => {
    const rows = tableRows(section).filter(row => row.length === 7)
    const strict = macro.backtest.end === returnObjective.range.to
    const variant = (id: string) => macro.backtest.variants.find(v => v.id === id)!
    for (const [label, id] of [[returnObjective.rows[1].label, 'full'], [returnObjective.rows[2].label, 'buyhold']] as const) {
      const row = rows.find(r => r[0] === label)!
      expectNear(`${label} 年化`, num(row[1]), variant(id).cagr * 100, strict ? 0.05 : 0.5)
      expectNear(`${label} 回撤`, num(row[2]), variant(id).maxDd * 100, strict ? 0.05 : 8)
    }
  })

  it('限制条目的关键数字与研究结果一致', () => {
    const list = section?.blocks.find(b => b.type === 'list')
    if (!list || list.type !== 'list') throw new Error('缺少限制条目')
    const text = list.items.join('\n')
    const excess = (gross.M13.periods.full.cagr - gross.buyhold.periods.full.cagr) * 100
    const early = (gross.M13.periods['1973_1999'].cagr - gross.buyhold.periods['1973_1999'].cagr) * 100
    expect(text).toContain(`高约 ${excess.toFixed(2)} 个百分点`)
    expect(text).toContain(`反而低 ${Math.abs(early).toFixed(2)} 个百分点`)
    expect(text).toContain('统计上不显著')
    expect(Math.abs(returnObjectiveResults.us.monthlyDiffVsBuyhold.M13.full.t)).toBeLessThan(1.96)
    expect(text).toContain('2020 年')
    expect(text).toContain('保证金账户')
    expect(text).toContain(`无风险利率 + ${(returnObjectiveResults.meta.spreadMain * 100).toFixed(1)}%`)
    expect(text).toContain('不是独立检验')
    expect(text).toContain('A 股不加杠杆')
    // 不出现字段名
    expect(text).not.toMatch(/[A-Za-z_]{4,}/)
  })
})
