import React from 'react'
import { TableWrap } from '../../components/ui'
import data from './data/recent-health.json'

/** L-094 在用规则近期体检（描述性，不判定）。数字来自 docs/research/recent-health-2026-11-30/results.json（export_ui.py 导出，第二实现一致） */

type Triple = { cagr: number; mdd: number; sharpe: number }
type Win = {
  key: string
  missing?: boolean
  from?: string
  to?: string
  S?: Triple
  B?: Triple
  dCagr?: number
  dMdd?: number
  extras?: Array<{ name: string } & Triple>
  n?: number
  slvMean?: number
  spyMean?: number
  excessMean?: number
  excessMedian?: number
  wins?: number
}
type Span = { start: string; end: string; excess: number; ddDiff: number } | null
type Rule = {
  id: string
  name: string
  market: string
  bench: string
  kind: string
  original: string
  verdict: string
  line: string
  end: string
  windows: Win[]
  rolling?: { lastGood: Span; lastBad: Span; latest: Span; goodShare: number; badShare: number; yearEnd: Array<[string, number, number]> }
}

const RULES = data.rules as unknown as Rule[]
const sign = (v: number): string => (v > 0 ? '+' : v < 0 ? '−' : '')
const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const pts = (v: number, d = 2): string => `${sign(v)}${Math.abs(v).toFixed(d)}`
const win = (r: Rule, k: string): Win | undefined => r.windows.find(w => w.key === k)
const byVerdict = (v: string): string => RULES.filter(r => r.verdict === v).map(r => r.name.replace(/（.*$/, '')).join('、')
const span = (s: Span): string => (s ? `${s.start} 至 ${s.end}（${pts(s.excess, 1)} / ${pts(s.ddDiff, 1)}）` : '无')
const YEARS = ['2015', '2016', '2017', '2018', '2019', '2020', '2021', '2022', '2023', '2024', '2025']
const WKEYS = ['2010', '2015', '2020', '2023']
const ROLL_RULES = RULES.filter(r => r.rolling)
const l069 = RULES.find(r => r.id === 'l069')!
const v22 = RULES.find(r => r.id === 'v22')!
const v22w15 = win(v22, '2015')!

function yearCell(r: Rule, y: string): string {
  const p = r.rolling!.yearEnd.find(x => x[0] === `${y}-12`)
  return p ? pts(p[1], 1) : '—'
}

function latestCell(r: Rule): string {
  const p = r.rolling!.yearEnd[r.rolling!.yearEnd.length - 1]
  return p[0].endsWith('-12') && p[0] <= '2025-12' ? '—' : `${pts(p[1], 1)}（${p[0]}）`
}

export default function RecentHealthStudy(): JSX.Element {
  return (
    <article className="ss-section lab-study" id="lab-recent-health" aria-labelledby="lab-recent-health-title" data-testid="lab-recent-health">
      <p className="lab-status">
        {data.date} · {data.study} · 预注册 {data.prereg} · 描述性体检，不判定、计 {data.trials} 次试验 · 不改任何原结论
      </p>
      <h3 id="lab-recent-health-title">在用规则近期体检：最近还管不管用？</h3>

      <div className="ss-cover lab-answer" data-testid="lab-recent-health-answer">
        <p className="ss-cover__summary">
          <strong>
            12 条正在用或正在跟踪的规则里，按事先定好的口径：仍有效 {data.counts['仍有效']} 条、减弱 {data.counts['减弱']} 条、已失效 {data.counts['已失效']} 条。
          </strong>
          仍有效：{byVerdict('仍有效')}。减弱：{byVerdict('减弱')}。已失效：{byVerdict('已失效')}。
          现行综合策略的防守还在（2015 年起最大回撤 {pct(v22w15.S!.mdd)}，大盘 {pct(v22w15.B!.mdd)}），但每年少赚 {Math.abs(v22w15.dCagr!).toFixed(2)} 个百分点，代价比以前大。
          管理期货补位最近几乎只剩零头；美股不借钱的写法 2010 年以后没有一条跑赢持有大盘。
        </p>
      </div>

      <p className="ss-p">
        <strong>做法</strong>：每条规则用它自己的对照（现行规则、持有指数或同平均仓位），算 2010、2015、2020、2023 年起到最新数据的年化、最大回撤和夏普，
        再看滚动 36 个月的超额走势。结论只看 2015 年起与 2020 年起的「优势方向」还在不在（防守型看回撤、进攻型看年化、效率型看夏普），2023 年起只描述。
        这些年份在研究时都看过，所以这是体检，不是样本外检验；文献（McLean–Pontiff 2016、Falck–Rej–Thesmar 2022）说样本外只剩一半左右是常态，所以只看方向不看幅度。
        数据尽量用各研究冻结的输入，美股 ETF 实盘近似用 Yahoo 新取到 2026-11；风格轮动的锁箱段只引用已公布数字，没有重算。
      </p>

      <h4 className="ss-h3">一句话结论</h4>
      <TableWrap label="各规则近期体检结论">
        <table className="cs-table" data-testid="lab-recent-health-summary">
          <thead>
            <tr>
              <th scope="col">规则</th>
              <th scope="col">对照</th>
              <th scope="col" className="num">2015 年起年化（策略 / 对照）</th>
              <th scope="col" className="num">2015 年起最大回撤</th>
              <th scope="col" className="num">2020 年起年化差</th>
              <th scope="col" className="num">2023 年起年化差</th>
              <th scope="col">结论</th>
            </tr>
          </thead>
          <tbody>
            {RULES.map(r => {
              if (r.id === 'l069') {
                const w15 = win(r, '2015')!, w20 = win(r, '2020')!, w23 = win(r, '2023')!
                return (
                  <tr key={r.id}>
                    <th scope="row" className="lab-sticky">{r.name}</th>
                    <td>{r.bench}</td>
                    <td className="num">白银 {pts(w15.slvMean!)}% / {pts(w15.spyMean!)}%（{w15.n} 笔赢 {w15.wins}）</td>
                    <td className="num">—</td>
                    <td className="num">{pts(w20.excessMean!)}（{w20.n} 笔）</td>
                    <td className="num">{pts(w23.excessMean!)}（{w23.n} 笔）</td>
                    <td><strong>{r.verdict}</strong></td>
                  </tr>
                )
              }
              const w15 = win(r, '2015')!, w20 = win(r, '2020')!, w23 = win(r, '2023')
              return (
                <tr key={r.id}>
                  <th scope="row" className="lab-sticky">{r.name}</th>
                  <td>{r.bench}</td>
                  <td className="num">{pct(w15.S!.cagr)} / {pct(w15.B!.cagr)}</td>
                  <td className="num">{pct(w15.S!.mdd)} / {pct(w15.B!.mdd)}</td>
                  <td className="num">{pts(w20.dCagr!)}</td>
                  <td className="num">{!w23 || w23.missing ? '锁箱段另列' : pts(w23.dCagr!)}</td>
                  <td><strong>{r.verdict}</strong></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </TableWrap>
      <p className="lab-legend">年化差单位为个百分点；A 股 15 个指数的两条规则，策略 / 对照栏是各自的中位数，年化差是差值的中位数。</p>
      <ul className="ss-list" data-testid="lab-recent-health-lines">
        {RULES.map(r => (
          <li key={r.id}>
            <strong>{r.name}（{r.verdict}）</strong>：{r.line}
          </li>
        ))}
      </ul>

      <h4 className="ss-h3">最近一次「明显有效」和「明显失效」</h4>
      <TableWrap label="滚动 36 个月的明显有效与明显失效时段">
        <table className="cs-table" data-testid="lab-recent-health-episodes">
          <thead>
            <tr>
              <th scope="col">规则</th>
              <th scope="col">最近一次明显有效</th>
              <th scope="col">最近一次明显失效</th>
              <th scope="col">最新 36 个月</th>
            </tr>
          </thead>
          <tbody>
            {ROLL_RULES.map(r => (
              <tr key={r.id}>
                <th scope="row" className="lab-sticky">{r.name}</th>
                <td>{span(r.rolling!.lastGood)}</td>
                <td>{span(r.rolling!.lastBad)}</td>
                <td>{span(r.rolling!.latest)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="lab-legend">
        括号里是（年化超额 / 回撤差），单位个百分点，回撤差为正表示更浅。「明显有效」= 超额 ≥ 2 个百分点（对现行或 M13 为 1），或防守型回撤浅 ≥ 10（对现行、M13、同平均仓位为 3）且没少赚太多；「明显失效」= 少赚同样幅度又没换来回撤。
        金银比买白银按笔看：最近一次跑赢是 {data.events.filter(e => e.excess > 0).slice(-1)[0].signal}，最近一次跑输是 {data.events.filter(e => e.excess <= 0).slice(-1)[0].signal}。
      </p>

      <h4 className="ss-h3">滚动 36 个月超额的走势（每年 12 月）</h4>
      <TableWrap label="滚动 36 个月年化超额">
        <table className="cs-table" data-testid="lab-recent-health-rolling">
          <thead>
            <tr>
              <th scope="col">规则</th>
              {YEARS.map(y => (
                <th scope="col" className="num" key={y}>{y}</th>
              ))}
              <th scope="col" className="num">最新</th>
            </tr>
          </thead>
          <tbody>
            {ROLL_RULES.map(r => (
              <tr key={r.id}>
                <th scope="row" className="lab-sticky">{r.name}</th>
                {YEARS.map(y => (
                  <td className="num" key={y}>{yearCell(r, y)}</td>
                ))}
                <td className="num">{latestCell(r)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="lab-legend">每格是截至当年 12 月的过去 36 个月，策略年化减对照年化（个百分点）。风格轮动只算到 2023-10；管理期货相关两条只到 2026-05。</p>

      <h4 className="ss-h3">补充：美股 ETF 实盘近似（{data.etf.from} 至 {data.etf.to}）</h4>
      <TableWrap label="美股 ETF 实盘近似">
        <table className="cs-table" data-testid="lab-recent-health-etf">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col" className="num">2021 年起 年化 / 回撤 / 夏普</th>
              <th scope="col" className="num">2023 年起 年化 / 回撤 / 夏普</th>
            </tr>
          </thead>
          <tbody>
            {data.etf.rows.map(r => (
              <tr key={r.id}>
                <th scope="row" className="lab-sticky">{r.label}</th>
                <td className="num">{pct(r['2021'].cagr)} / {pct(r['2021'].mdd)} / {r['2021'].sharpe.toFixed(2)}</td>
                <td className="num">{pct(r['2023'].cagr)} / {pct(r['2023'].mdd)} / {r['2023'].sharpe.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="lab-legend">
        {data.etf.note}。只报告，不参与结论。风格轮动锁箱段（{data.lockbox.hold[0]} 至 {data.lockbox.hold[1]}，引用已公布数字）夏普：除美国发达 R2 {data.lockbox.dxus.R2.toFixed(2)} 对等权 {data.lockbox.dxus.B0.toFixed(2)}，
        新兴 {data.lockbox.em.R2.toFixed(2)} 对 {data.lockbox.em.B0.toFixed(2)}，美国 {data.lockbox.us.R2.toFixed(2)} 对 {data.lockbox.us.B0.toFixed(2)}。
      </p>

      <details className="lab-crypto-appendix">
        <summary>四个起点的明细（年化 / 最大回撤 / 夏普）</summary>
        <TableWrap label="四个起点明细">
          <table className="cs-table" data-testid="lab-recent-health-detail">
            <thead>
              <tr>
                <th scope="col">规则</th>
                <th scope="col">起点</th>
                <th scope="col" className="num">策略</th>
                <th scope="col" className="num">对照</th>
                <th scope="col" className="num">年化差 / 回撤差</th>
              </tr>
            </thead>
            <tbody>
              {RULES.filter(r => r.id !== 'l069').flatMap(r =>
                WKEYS.map(k => {
                  const w = win(r, k)
                  return (
                    <tr key={`${r.id}-${k}`}>
                      <th scope="row" className="lab-sticky">{r.name}</th>
                      <td>{!w || w.missing ? `${k} 年起` : `${w.from} 至 ${w.to}`}</td>
                      {!w || w.missing ? (
                        <td className="num" colSpan={3}>锁箱段，只引用已公布数字</td>
                      ) : (
                        <>
                          <td className="num">{pct(w.S!.cagr)} / {pct(w.S!.mdd)} / {w.S!.sharpe.toFixed(2)}</td>
                          <td className="num">{pct(w.B!.cagr)} / {pct(w.B!.mdd)} / {w.B!.sharpe.toFixed(2)}</td>
                          <td className="num">{pts(w.dCagr!)} / {pts(w.dMdd!)}</td>
                        </>
                      )}
                    </tr>
                  )
                }),
              )}
            </tbody>
          </table>
        </TableWrap>
      </details>

      <details className="lab-crypto-appendix">
        <summary>金银比 + VIX 买白银的 {data.events.length} 笔（固定两个月）</summary>
        <TableWrap label="金银比买白银逐笔">
          <table className="cs-table" data-testid="lab-recent-health-events">
            <thead>
              <tr>
                <th scope="col">信号日</th>
                <th scope="col">卖出日</th>
                <th scope="col" className="num">白银</th>
                <th scope="col" className="num">SPY</th>
                <th scope="col" className="num">超额</th>
              </tr>
            </thead>
            <tbody>
              {data.events.map(e => (
                <tr key={e.signal}>
                  <th scope="row">{e.signal}</th>
                  <td>{e.sell}</td>
                  <td className="num">{pct(e.slv)}</td>
                  <td className="num">{pct(e.spy)}</td>
                  <td className="num">{pts(e.excess)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
        <p className="lab-legend">{l069.line}</p>
      </details>

      <h4 className="ss-h3">保留</h4>
      <ul className="ss-list">
        <li>这是描述，不是检验：近期这些年份研究时都看过，结论只说明方向还在不在；真正没看过的数据是 2026 年 12 月起的前推记录。</li>
        <li>结论规则是机械的：比特币择时 2020 年起每年少赚约 8 个百分点、股债性价比 2023 年起回撤反而略深、谷底回补 2023 年起回撤深 2.1 个百分点，按规则仍算「仍有效」，请同时看 2020、2023 年起两栏。</li>
        <li>板块轮动 2015 年起年化其实略高于大盘，但按事先定的口径看夏普，判「已失效」；2023 年起它落后约 10 个百分点。</li>
        <li>管理期货因子数据只到 2026-05；换成 ETF 实盘近似算到 2026-11，2023 年起管理期货补位反而略拖后腿。</li>
        <li>不改任何研究的原结论，不改综合策略和说明书。第二实现独立重算 {data.replication.items} 项，全部一致。</li>
      </ul>
    </article>
  )
}
