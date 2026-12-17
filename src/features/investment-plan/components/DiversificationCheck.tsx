// 「虚假分散」检查：研究持仓和直接买 QQQ / SPY 有多不一样——持仓重合、集中度、日涨跌相关性。只读，不构成建议。
import React, { useMemo } from 'react'
import { CASH_SLICE, OTHER_SLICE, UNTAGGED_SLICE, type Slice, type ValuedRow } from '../composition'
import {
  benchmarkReadout,
  concentration,
  concentrationReadout,
  correlationCheck,
  DIVERSIFY_BENCHMARKS,
  holdingsOverlap,
  SAME_FUND,
  type DiversifyBenchmark,
  type DiversifyPosition,
  type LookThroughCoverage,
  type OverlapResult,
} from '../diversification'
import type { PriceSeries } from '../modelPortfolio'
import { useEtfHoldings } from './useEtfHoldings'
import { TableWrap } from '../../../components/ui'

const pct0 = (x: number): string => `${Math.round(x * 100)}%`
const pct1 = (x: number): string => `${(x * 100).toFixed(1)}%`
const corrText = (r: number | null | undefined): string => (r === null || r === undefined ? '暂无' : r.toFixed(2))

/** 只用到基金公布的前 N 大时的说明 */
function listedNote(o: OverlapResult): string {
  const base = o.listedCount < o.totalCount ? `按前 ${o.listedCount} 大持仓（合计 ${pct0(o.listedWeight)}）计算，结果偏低` : `按全部 ${o.totalCount} 只持仓计算`
  return `${base}；持仓截至 ${o.asOf ?? '—'}`
}

/** 每只穿透基金一行（同代码合并）：持仓日、覆盖数 / 合计占基金权重、未展开占组合权重；再列出和每个基准基金持仓日的比较 */
function coverageLine(c: LookThroughCoverage, vs: { benchmark: string; c: LookThroughCoverage }[]): string {
  const head = `${c.symbol}（持仓日 ${c.asOf ?? '未知'}，占组合 ${pct1(c.heldWeight)}）`
  const body = c.partial
    ? `已展开 ${c.listedCount}/${c.totalCount} 只，合计占该基金权重 ${pct1(c.coveredWeight)}；未展开部分约占组合 ${pct1(c.unexpandedWeight)}`
    : `已展开全部 ${c.totalCount} 只`
  const dates = vs
    .map(({ benchmark, c: x }) => {
      const d = x.benchmarkAsOf ?? '未知'
      const mark = x.differentDate === null ? '，日期未知不作比较' : x.differentDate ? `，和 ${c.symbol} 异日` : '，同日'
      return `${benchmark} 持仓日 ${d}${mark}`
    })
    .join('；')
  return `${head}：${body}${dates ? `；${dates}` : ''}`
}

export function DiversificationCheck({
  rows,
  themeSlices,
  book,
  pricesDone,
  active = true,
}: {
  rows: readonly ValuedRow[]
  themeSlices: readonly Slice[]
  book: Readonly<Record<string, PriceSeries | undefined>>
  pricesDone: boolean
  active?: boolean
}): JSX.Element | null {
  const etf = useEtfHoldings(active && rows.length > 0)
  const positions = useMemo<DiversifyPosition[]>(() => {
    const total = rows.reduce((a, r) => a + r.usd, 0)
    return total > 0 ? rows.map(r => ({ id: r.id, label: r.label, symbol: r.symbol, weight: r.usd / total, cash: r.cash })) : []
  }, [rows])
  const overlaps = useMemo(() => {
    const out = {} as Record<DiversifyBenchmark, OverlapResult | null>
    for (const b of DIVERSIFY_BENCHMARKS) {
      const h = etf.book[b]
      out[b] = h ? holdingsOverlap(positions, b, h, etf.book) : null
    }
    return out
  }, [positions, etf.book])
  const conc = useMemo(() => concentration(positions), [positions])
  const corr = useMemo(() => (pricesDone ? correlationCheck(positions, book) : null), [pricesDone, positions, book])
  const largestTheme = useMemo(() => {
    const s = themeSlices.filter(x => x.key !== CASH_SLICE && x.key !== OTHER_SLICE && x.key !== UNTAGGED_SLICE).sort((a, b) => b.share - a.share)[0]
    return s ? { label: s.label, share: s.share } : null
  }, [themeSlices])

  if (!positions.length) return null
  const etfPending = etf.status === 'idle' || etf.status === 'loading'
  const corrOk = corr?.state === 'ok' ? corr : null
  const cashShare = positions.filter(p => p.cash).reduce((a, p) => a + p.weight, 0)

  // 重合来自哪些股票：两只基准合在一张表，按较大的重合排序
  const detail = new Map<string, { key: string; name: string; mine: number; via: string[]; etf: Partial<Record<DiversifyBenchmark, number>>; top: number }>()
  for (const b of DIVERSIFY_BENCHMARKS)
    for (const p of overlaps[b]?.parts ?? []) {
      const d = detail.get(p.key) ?? { key: p.key, name: p.name, mine: p.mine, via: p.via, etf: {}, top: 0 }
      d.etf[b] = p.etf
      d.top = Math.max(d.top, p.overlap)
      detail.set(p.key, d)
    }
  const detailRows = [...detail.values()].sort((a, b) => b.top - a.top).slice(0, 8)
  // 穿透覆盖：同一只基金在两个基准下数据相同，按代码合并只显示一条
  const coverage = [
    ...DIVERSIFY_BENCHMARKS.flatMap(b => (overlaps[b]?.coverage ?? []).map(c => ({ benchmark: b as string, c })))
      .reduce((m, x) => m.set(x.c.symbol, [...(m.get(x.c.symbol) ?? []), x]), new Map<string, { benchmark: string; c: LookThroughCoverage }[]>())
      .values(),
  ]
  const partialFunds = coverage.filter(g => g[0].c.partial).map(g => g[0].c.symbol)
  const fullFunds = coverage.filter(g => !g[0].c.partial).map(g => g[0].c.symbol)
  // 口径说明（拼成一段，避免 JSX 换行在中文里插空格）
  const notes = [
    '口径：持仓重合 = 每只共同股票取「占研究持仓」和「在基金里的权重」较小的那个再相加，只反映已能对上的范围内的重合；跟踪同一指数的基金按近似同一指数处理，并不逐只核对；',
    '穿透基金只展开了一部分时，重合只是已知下限，0% 也不能说明和该基金完全不同；',
    `占比和上面的构成图同一口径（份额 × 最新收盘价）${cashShare > 0 ? `，现金（${pct1(cashShare)}）算不重合` : ''}；`,
    '基金权重来自基金公司公布的持仓（本站「美股科技 ETF 对比」同一份数据）：有全部持仓的基金逐只穿透，只有前几大的基金只计入公布的部分；谷歌两类股合并计算。',
    `持有 ${SAME_FUND.QQQ.join(' / ')} 按和 QQQ 全部重合、${SAME_FUND.SPY.join(' / ')} 按和 SPY 全部重合算`,
    fullFunds.length ? `，${fullFunds.join('、')} 按全部持仓穿透` : '',
    partialFunds.length ? `，${partialFunds.join('、')} 只按公布的前几大持仓穿透（未展开部分未计入）` : '',
    '；其他基金、港股、A 股、加密资产、黄金按一只单独的资产算。',
    `相关系数用近一年（约 252 个美股交易日${corrOk ? `，${corrOk.start} 至 ${corrOk.end}` : ''}）的日收益，组合按现在的权重回看，比特币等 7 天交易的取同一天收盘；`,
    '集中度和等效持仓数（1 ÷ 各条权重平方和）不含现金。',
    corrOk && corrOk.missing.length ? `没有价格数据或不满半年、未计入相关性：${corrOk.missing.join('、')}（暂无）。` : '',
    '只描述持仓结构和过去一年的价格关系，不预测未来，也不是买卖建议。',
  ]

  return (
    <div className="ip-diversify" data-testid="ip-diversify">
      <h3 className="ip-h3">和直接买 QQQ / SPY 有多不一样</h3>
      <p className="ip-muted">
        检查「虚假分散」：条数多不等于分散——如果大部分仓位和指数是同一批股票、日常同涨同跌，效果接近直接持有指数。
      </p>
      {etfPending || !pricesDone ? (
        <p className="ip-muted" role="status">
          正在载入基金持仓与收盘价…
        </p>
      ) : (
        <>
          <ul className="ip-diversify__read" data-testid="ip-diversify-read">
            {DIVERSIFY_BENCHMARKS.map(b => (
              <li key={b}>{benchmarkReadout(b, overlaps[b], corrOk?.portfolio[b] ?? null)}</li>
            ))}
            {conc && <li>{concentrationReadout(conc, largestTheme)}</li>}
            {corrOk && corrOk.avgPairwise !== null && (
              <li>
                有价格的 {corrOk.included.length} 条持仓，两两之间近一年日涨跌的相关系数平均 {corrOk.avgPairwise.toFixed(2)}
                （越接近 1 越像同一只股票，接近 0 说明各走各的）。
              </li>
            )}
          </ul>
          <div className="ip-track-cards ip-diversify__cards">
            {DIVERSIFY_BENCHMARKS.map(b => {
              const o = overlaps[b]
              return (
                <div className="ip-track-card" key={b} data-testid={`ip-diversify-${b}`}>
                  <span>对比 {b}</span>
                  <strong>
                    重合 {o ? pct0(o.overlap) : '暂无'} · 相关 {corrText(corrOk?.portfolio[b])}
                  </strong>
                  <small>
                    {o ? listedNote(o) : etf.status === 'error' ? '基金持仓数据暂时读不到' : `数据里没有 ${b} 的持仓`}
                    {o?.partial ? `；所持基金只展开了一部分，重合为已知下限（未展开约占组合 ${pct1(o.unexpanded)}）` : ''}
                  </small>
                </div>
              )
            })}
            <div className="ip-track-card" data-testid="ip-diversify-effective">
              <span>分散程度</span>
              <strong>{conc ? `相当于 ${conc.effectiveN >= 10 ? Math.round(conc.effectiveN) : conc.effectiveN.toFixed(1)} 只等权` : '暂无'}</strong>
              <small>
                {conc ? `${conc.count} 条持仓（不含现金）` : ''}
                {corrOk?.avgPairwise !== null && corrOk?.avgPairwise !== undefined ? `；两两相关平均 ${corrOk.avgPairwise.toFixed(2)}` : '；两两相关暂无'}
              </small>
            </div>
            <div className="ip-track-card" data-testid="ip-diversify-concentration">
              <span>集中度</span>
              <strong>{conc ? `最大一条 ${pct0(conc.top1)}` : '暂无'}</strong>
              <small>
                {conc ? `前 3 条 ${pct0(conc.top3)} · 前 5 条 ${pct0(conc.top5)}` : ''}
                {largestTheme ? ` · 最大主题「${largestTheme.label}」${pct0(largestTheme.share)}` : ''}
              </small>
            </div>
          </div>
          {detailRows.length > 0 && (
            <TableWrap label="重合股票明细" className="ip-table-wrap">
              <table className="ip-table ip-diversify__table ip-stack-table">
                <caption>重合来自哪些股票</caption>
                <thead>
                  <tr>
                    <th scope="col">股票</th>
                    <th scope="col">占研究持仓</th>
                    {DIVERSIFY_BENCHMARKS.map(b => (
                      <th scope="col" key={b}>
                        在 {b} 里的权重
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {detailRows.map(d => (
                    <tr key={d.key}>
                      <th scope="row">
                        {d.key}
                        {d.via.length ? <span className="ip-muted">（含 {d.via.join('、')} 穿透）</span> : null}
                      </th>
                      <td className="ip-num" data-label="占研究持仓">{pct1(d.mine)}</td>
                      {DIVERSIFY_BENCHMARKS.map(b => (
                        <td className="ip-num" key={b} data-label={`在 ${b} 里的权重`}>
                          {d.etf[b] !== undefined ? pct1(d.etf[b]!) : '—'}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          )}
          {coverage.length > 0 && (
            <ul className="ip-muted ip-diversify__coverage" data-testid="ip-diversify-coverage">
              {coverage.map(g => (
                <li key={g[0].c.symbol}>{coverageLine(g[0].c, g)}</li>
              ))}
            </ul>
          )}
          <details className="ip-note">
            <summary>说明</summary>
            <p>{notes.join('')}</p>
          </details>
        </>
      )}
    </div>
  )
}
