import React from 'react'
import { Link } from 'react-router-dom'
import { TableWrap } from '../../components/ui'
import data from './data/gsr-vix-event.json'

const pct = (value: number): string => `${value.toFixed(2)}%`
const points = (value: number): string => `${value > 0 ? '+' : ''}${value.toFixed(2)}`
const primary = data.summaries.find(row => row.id === 'first')!

export default function GsrVixEventStudy(): JSX.Element {
  return (
    <article className="ss-section lab-study" id="lab-gsr-vix-event" aria-labelledby="lab-gsr-vix-event-title" data-testid="lab-gsr-vix-event">
      <p className="lab-status">2026-11-29 · {data.ledger} · 历史占优，待确认</p>
      <h3 id="lab-gsr-vix-event-title">金银比 + VIX 双高，买白银还是标普 500？</h3>

      <div className="ss-cover lab-answer">
        <p className="ss-cover__summary">
          三者先到就卖，白银平均赚 {pct(primary.slv.mean)}，标普平均赚 {pct(primary.spy.mean)}。
          同样日期进出，白银在 {primary.n} 笔里赢了 {primary.silverWins} 笔，平均多赚 {primary.meanExcess.toFixed(2)} 个百分点。
        </p>
      </div>
      <p className="ss-p">
        金银比处在最近约十年交易日的最高 10%，同时 VIX 至少 30，首次触发后的下个交易日收盘分别买入等额的 SLV 和 SPY。
        VIX 收盘低于 25 算恐慌回落，标普收盘回到信号前 63 个交易日的最高收盘价算指数恢复，两者均次日收盘卖出。
        最迟持有两个自然月，买卖各扣 0.1%，无杠杆。
      </p>
      <p className="ss-p">
        信号扫描覆盖 {data.start} 至 {data.end}，每种退出规则下两边共用同一天买入、同一天卖出，只统计实际交易窗口。
        {primary.meanExcludingBest != null && `三者先到的写法去掉相对收益最好的一笔，白银平均仍多赚 ${primary.meanExcludingBest.toFixed(2)} 个百分点。`}
        该写法下白银平均最大回撤 {pct(primary.slv.meanDrawdown)}，标普 {pct(primary.spy.meanDrawdown)}，白银最深的一次到 {pct(primary.slv.worstDrawdown)}。
      </p>

      <TableWrap label="四种退出规则下白银与标普 500 的配对结果">
        <table className="cs-table" data-testid="lab-gsr-vix-event-summary">
          <thead>
            <tr>
              <th scope="col">退出规则</th>
              <th scope="col" className="num">白银平均净收益</th>
              <th scope="col" className="num">标普平均净收益</th>
              <th scope="col" className="num">白银平均超额（百分点）</th>
              <th scope="col" className="num">白银中位超额（百分点）</th>
              <th scope="col" className="num">白银跑赢</th>
              <th scope="col" className="num">平均最大回撤（白银 / 标普）</th>
            </tr>
          </thead>
          <tbody>
            {data.summaries.map(row => (
              <tr key={row.id}>
                <th scope="row">{row.label}</th>
                <td className="num">{pct(row.slv.mean)}</td>
                <td className="num">{pct(row.spy.mean)}</td>
                <td className="num">{points(row.meanExcess)}</td>
                <td className="num">{points(row.medianExcess)}</td>
                <td className="num">{row.silverWins}/{row.n}</td>
                <td className="num">{pct(row.slv.meanDrawdown)} / {pct(row.spy.meanDrawdown)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">三者先到就卖的逐笔结果</h4>
      <TableWrap label="同一窗口白银和标普 500 的逐笔对照">
        <table className="cs-table" data-testid="lab-gsr-vix-event-trades">
          <thead>
            <tr>
              <th scope="col">信号日</th>
              <th scope="col">买入日</th>
              <th scope="col">共同卖出日与原因</th>
              <th scope="col" className="num">白银净收益</th>
              <th scope="col" className="num">标普净收益</th>
              <th scope="col" className="num">白银超额（百分点）</th>
              <th scope="col" className="num">最大回撤（白银 / 标普）</th>
            </tr>
          </thead>
          <tbody>
            {data.events.map(({ signal, buy, firstExitReason, exits: { first } }) => (
              <tr key={signal}>
                <th scope="row">{signal}</th>
                <td>{buy}</td>
                <td>{first.sell} · {firstExitReason}</td>
                <td className="num">{pct(first.slv.return)}</td>
                <td className="num">{pct(first.spy.return)}</td>
                <td className="num">{points(first.excess)}</td>
                <td className="num">{pct(first.slv.drawdown)} / {pct(first.spy.drawdown)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        两个交易标的用 Yahoo Finance 复权收盘价，SPY 计入分红。VIX 用 Cboe（FRED）日收盘。
        这 12 笔集中在少数几轮危机，白银的历史优势仍需新事件确认。<Link to="?tab=vol#lab-gsr-vix">查看原研究 L-060</Link>。
      </p>
    </article>
  )
}
