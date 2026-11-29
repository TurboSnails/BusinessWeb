import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { TableWrap } from '../../components/ui'
import { DataJsonError, isAbortError, loadDataJson } from '../../utils/dataJson'
import history from './data/gsr-vix-event.json'

const pct = (value: number): string => `${value.toFixed(2)}%`
const points = (value: number): string => `${value > 0 ? '+' : ''}${value.toFixed(2)}`
const fixed = history.summaries.find(row => row.id === 'fixed')!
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

      <h4 className="ss-h3">前推记录（2026-12-01 起）</h4>
      <ForwardRecord />
      <p className="ss-p">
        判定写在前推开始之前：结算满 {TARGET} 笔时，白银相对标普的平均和中位超额都为正、跑赢过半，记为「前推确认」，届时再决定是否写进综合策略；
        否则记为「前推不成立」。按过去约每 1.8 年一笔估算，大约要 8–10 年。监控页签同步显示这条记录。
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
        <Link to="?tab=vol#lab-gsr-half-silver">一半一半的写法见 L-068</Link>，<Link to="?tab=vol#lab-gsr-vix-event">四种卖法的对照见 L-066</Link>。
      </p>
    </article>
  )
}
