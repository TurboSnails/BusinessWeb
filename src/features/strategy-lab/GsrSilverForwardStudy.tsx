import React, { useEffect, useState } from 'react'
import { TableWrap } from '../../components/ui'
import { DataJsonError, isAbortError, loadDataJson } from '../../utils/dataJson'
import history from './data/gsr-vix-event.json'
import half from './data/gsr-half-silver.json'

const pct = (value: number): string => `${value.toFixed(2)}%`
const points = (value: number): string => `${value > 0 ? '+' : ''}${value.toFixed(2)}`
const fixed = history.summaries.find(row => row.id === 'fixed')!
const first = history.summaries.find(row => row.id === 'first')!
const halfFirst = half.summaries.find(row => row.id === 'first')!
const halfWeights = half.weightGrid.filter(row => row.rule === 'first')
const FORWARD_START = '2026-12-01'
const TARGET = 5

/** [日期, VIX, 金银比, 分位, 是否成立, 是否新信号] */
type Reading = [string, number, number, number, 0 | 1, 0 | 1]
interface Trade {
  signal: string
  status: 'pending' | 'open' | 'closed'
  buy?: string
  expiry?: string
  sell?: string
  slvReturn?: number
  spyReturn?: number
  mark?: { date: string; slvReturn: number; spyReturn: number } | null
  skipped?: string[]
}
interface ForwardFile { readings: Reading[]; trades: Trade[] }
type ForwardState = 'loading' | 'unavailable' | ForwardFile

const fwdPct = (value: number | undefined): string => (value == null ? '—' : pct(value * 100))

function ForwardRecord(): JSX.Element {
  const [state, setState] = useState<ForwardState>('loading')
  useEffect(() => {
    const controller = new AbortController()
    loadDataJson<ForwardFile>('gsr-silver-forward/l069.json', { signal: controller.signal })
      .then(data => { if (!controller.signal.aborted) setState({ readings: data.readings ?? [], trades: data.trades ?? [] }) })
      .catch(error => {
        if (controller.signal.aborted || isAbortError(error)) return
        setState(error instanceof DataJsonError && error.status === 404 ? { readings: [], trades: [] } : 'unavailable')
      })
    return () => controller.abort()
  }, [])

  if (state === 'loading') return <p className="ss-p">前推记录读取中…</p>
  if (state === 'unavailable') return <p className="ss-p">前推记录暂时取不到。</p>
  const latest = state.readings.at(-1)
  const closed = state.trades.filter(t => t.status === 'closed')
  return (
    <>
      <p className="ss-p" data-testid="lab-gsr-silver-forward-latest">
        {latest
          ? `最新读数 ${latest[0]}：VIX ${latest[1]}，金银比 ${latest[2]}（近十年分位 ${(latest[3] * 100).toFixed(1)}%），信号${latest[4] ? '成立' : '未成立'}。`
          : `${FORWARD_START} 起每个美股交易日收盘后记录一行，目前还没有读数。`}
        {' '}已结算 {closed.length} 笔，满 {TARGET} 笔时判定。
      </p>
      {state.trades.length > 0 && (
        <TableWrap label="前推交易">
          <table className="cs-table" data-testid="lab-gsr-silver-forward-trades">
            <thead>
              <tr>
                <th scope="col">信号日</th>
                <th scope="col">买入日</th>
                <th scope="col">到期 / 卖出日</th>
                <th scope="col" className="num">白银</th>
                <th scope="col" className="num">标普</th>
                <th scope="col">状态</th>
              </tr>
            </thead>
            <tbody>
              {state.trades.map(t => {
                const r = t.status === 'closed' ? t : t.mark
                return (
                  <tr key={t.signal}>
                    <th scope="row">{t.signal}</th>
                    <td>{t.buy ?? '待买入'}</td>
                    <td>{t.sell ?? t.expiry ?? '—'}</td>
                    <td className="num">{fwdPct(r?.slvReturn)}</td>
                    <td className="num">{fwdPct(r?.spyReturn)}</td>
                    <td>{t.status === 'closed' ? '已结算' : t.mark ? `持仓中（截至 ${t.mark.date}）` : '待买入'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </TableWrap>
      )}
    </>
  )
}

export default function GsrSilverForwardStudy(): JSX.Element {
  return (
    <article className="ss-section lab-study" id="lab-gsr-silver-forward" aria-labelledby="lab-gsr-silver-forward-title" data-testid="lab-gsr-silver-forward">
      <p className="lab-status">2026-11-30 · L-069 · 用户选定 · 前推中</p>
      <h3 id="lab-gsr-silver-forward-title">金银比 + VIX 双高：全部买白银，固定拿两个月</h3>

      <div className="ss-cover lab-answer">
        <p className="ss-cover__summary">
          信号出现后全部买白银，拿满两个月再换回标普 500。历史 {fixed.n} 笔平均赚 {pct(fixed.slv.mean)}，同期全买标普 {pct(fixed.spy.mean)}，
          白银赢 {fixed.silverWins} 笔，平均多 {fixed.meanExcess.toFixed(2)}、中位多 {fixed.medianExcess.toFixed(2)} 个百分点。
          这是收益最高的写法，回撤也最深。2026-12-01 起自动记录新事件来确认。
        </p>
      </div>
      <p className="ss-p">
        <strong>规则</strong>：金银比（金期货 ÷ 银期货）处在最近约十年交易日的最高 10%，同时 VIX 收盘至少 30，首次成立的下个交易日收盘全部买 SLV；
        买入日加两个月（没有对应日期取月末，遇休市顺延）收盘卖出，换回标普 500，中途不提前卖。持仓期间出现的新信号跳过。买卖各扣 0.1%。
      </p>
      <p className="ss-p">
        <strong>要知道的代价</strong>：白银平均窗口回撤 {pct(fixed.slv.meanDrawdown)}（标普 {pct(fixed.spy.meanDrawdown)}），
        最深 {pct(fixed.slv.worstDrawdown)}（2008 年 9 月入场，两个月后卖出时亏 {pct(-fixed.slv.worst)}）。
        去掉最好的一笔（2020 年 7 月入场，白银 +40%），平均超额只剩 {fixed.meanExcludingBest.toFixed(2)} 个百分点。
        这个写法是看过四种卖法、五种白银占比的结果后选定的，历史数字会偏乐观，所以不改综合策略的仓位规则，等前推确认。
      </p>

      <h4 className="ss-h3">这组研究试过什么（归纳）</h4>
      <p className="ss-p">
        从「底部时金银比和 VIX 都很高、反转初期白银涨得比标普快」这个观察出发，前后做了四轮。下表每行是一种写法，最后一行是现在选定的。
      </p>
      <TableWrap label="金银比 + VIX 双高的各种写法与结论">
        <table className="cs-table" data-testid="lab-gsr-silver-forward-digest">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col">结果</th>
              <th scope="col">结论</th>
            </tr>
          </thead>
          <tbody>
            <tr id="lab-gsr-vix">
              <th scope="row">双高后 6 个月美股加到 1.3 倍（L-060，1973–2026 月度）</th>
              <td>年化 13.28%，现行按收益目标配置 11.53%；但 2008 年 10 月信号后标普又跌约三成，最大回撤深 6.9 个百分点</td>
              <td>不通过：回撤超限</td>
            </tr>
            <tr>
              <th scope="row">加出来的 0.3 倍换成白银（L-060）</th>
              <td>年化 14.37%，回撤与现行配置相同，门槛全过</td>
              <td>不能采用：想法是看着历史图形提出的，历史只能证伪</td>
            </tr>
            <tr id="lab-gsr-vix-event">
              <th scope="row">同一窗口全买白银 vs 全买标普（L-066，2005–2026 日线，{first.n} 笔）</th>
              <td>
                三者先到就卖：白银 {pct(first.slv.mean)}、标普 {pct(first.spy.mean)}，白银赢 {first.silverWins} 笔；
                固定两个月：白银 {pct(fixed.slv.mean)}、标普 {pct(fixed.spy.mean)}，白银赢 {fixed.silverWins} 笔
              </td>
              <td>白银历史占优，样本集中在少数危机</td>
            </tr>
            <tr id="lab-gsr-half-silver">
              <th scope="row">同一窗口一半标普、一半白银（L-068）</th>
              <td>
                三者先到：一半一半 {pct(halfFirst.half.mean)}、标普 {pct(halfFirst.spy.mean)}，赢 {halfFirst.halfWins} 笔；
                平均回撤 {pct(halfFirst.half.meanDrawdown)}，比全买标普（{pct(halfFirst.spy.meanDrawdown)}）、全买白银（{pct(halfFirst.slv.meanDrawdown)}）都浅
              </td>
              <td>收益居中、回撤最浅</td>
            </tr>
            <tr>
              <th scope="row">探索：只看 VIX、只看金银比、换成黄金（L-068）</th>
              <td>
                只看 VIX（{half.explore.vixOnly.n} 笔）只比标普多 {half.explore.vixOnly.meanExcess.toFixed(2)} 个百分点；
                只看金银比多 {half.explore.gsrOnly.meanExcess.toFixed(2)}；换黄金中位超额 {points(half.explore.gold.medianExcess)}，赢 {half.explore.gold.halfWins}/{half.explore.gold.n}
              </td>
              <td>金银比这个条件和白银本身都有用</td>
            </tr>
            <tr>
              <th scope="row"><strong>全部买白银，固定两个月（L-069，现在的写法）</strong></th>
              <td>白银 {pct(fixed.slv.mean)}、标普 {pct(fixed.spy.mean)}，赢 {fixed.silverWins}/{fixed.n}；平均回撤 {pct(fixed.slv.meanDrawdown)}，最深 {pct(fixed.slv.worstDrawdown)}</td>
              <td>收益最高、回撤最深；用户选定，前推确认</td>
            </tr>
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li><strong>信号能找到底部附近，但不保证是底</strong>：1973 年以来 15 次 ≥ 15% 的下跌里，双高信号在 9 次的底部附近出现；2000–2002 年互联网泡沫等 6 次没有。2008 年 10 月信号出现后标普又跌了三成。</li>
        <li><strong>该加杠杆还是换资产</strong>：在信号后加杠杆，会被「信号后还要再跌」的那一次放大回撤；同样的仓位换成白银，回撤不会加深，收益更高。</li>
        <li><strong>白银放多少</strong>：白银占 0% / 25% / 50% / 75% / 100% 时，平均收益依次为 {halfWeights.map(r => pct(r.mean)).join(' / ')}，平均回撤依次为 {halfWeights.map(r => pct(r.meanDrawdown)).join(' / ')}。白银越多收益越高，回撤在一半一半时最浅。</li>
        <li><strong>拿多久</strong>：固定两个月比「VIX 回落或指数恢复就卖」平均收益更高，回撤也更深；三者先到的写法中位只拿 {first.medianSessions} 个交易日（约三周）就卖了。</li>
        <li><strong>共同的局限</strong>：全部是研究前已经看过的历史，2005 年以后只有 12 笔，集中在 2008、2020、2022 等几轮危机。所以现在的写法只建前推记录，不改综合策略的仓位规则。</li>
      </ul>

      <h4 className="ss-h3">前推记录（2026-12-01 起）</h4>
      <ForwardRecord />
      <p className="ss-p">
        判定写在前推开始之前：结算满 {TARGET} 笔时，白银相对标普的平均和中位超额都为正、跑赢过半，记为「前推确认」，届时再决定是否写进综合策略；
        否则记为「前推不成立」。按过去约每 1.8 年一笔估算，大约要 8–10 年。哪天出结果页签同步显示这条记录。
      </p>

      <h4 className="ss-h3">历史 12 笔（固定两个月）</h4>
      <TableWrap label="历史上每次信号后全部买白银、固定两个月的结果">
        <table className="cs-table" data-testid="lab-gsr-silver-forward-history">
          <thead>
            <tr>
              <th scope="col">信号日</th>
              <th scope="col">卖出日</th>
              <th scope="col" className="num">白银</th>
              <th scope="col" className="num">标普</th>
              <th scope="col" className="num">白银多（百分点）</th>
              <th scope="col" className="num">白银最大回撤</th>
            </tr>
          </thead>
          <tbody>
            {history.events.map(({ signal, exits: { fixed: f } }) => (
              <tr key={signal}>
                <th scope="row">{signal}</th>
                <td>{f.sell}</td>
                <td className="num">{pct(f.slv.return)}</td>
                <td className="num">{pct(f.spy.return)}</td>
                <td className="num">{points(f.excess)}</td>
                <td className="num">{pct(f.slv.drawdown)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        历史数据与 L-066 相同（{history.start} 至 {history.end}，SLV、SPY 用 Yahoo 复权收盘，SPY 含分红）。前推脚本用同一规则回放这段历史，12 笔的买卖日与收益完全一致。
        各轮研究的完整记录见 docs/research/ 下的 gsr-vix-bottom、gsr-vix-event、gsr-half-silver、gsr-silver-forward 四个目录。
      </p>
    </article>
  )
}
