import React from 'react'
import { Link } from 'react-router-dom'
import { TableWrap } from '../../components/ui'
import data from './data/gsr-half-silver.json'

const pct = (value: number): string => `${value.toFixed(2)}%`
const points = (value: number): string => `${value > 0 ? '+' : ''}${value.toFixed(2)}`
const share = (weight: number): string => `${Math.round(weight * 100)}%`
const primary = data.summaries.find(row => row.id === 'first')!
const fixed = data.summaries.find(row => row.id === 'fixed')!
const grid = (rule: string) => data.weightGrid.filter(row => row.rule === rule)
const EXPLORE = [
  { key: 'vixOnly', label: '只看 VIX ≥ 30（不看金银比）' },
  { key: 'gsrOnly', label: '只看金银比最高 10%（不看 VIX）' },
  { key: 'gold', label: '双高信号，白银换成黄金' },
] as const

export default function GsrHalfSilverStudy(): JSX.Element {
  return (
    <article className="ss-section lab-study" id="lab-gsr-half-silver" aria-labelledby="lab-gsr-half-silver-title" data-testid="lab-gsr-half-silver">
      <p className="lab-status">2026-11-30 · {data.ledger} · {data.verdict}</p>
      <h3 id="lab-gsr-half-silver-title">金银比 + VIX 双高：一半标普、一半白银，只看这一笔</h3>

      <div className="ss-cover lab-answer">
        <p className="ss-cover__summary">
          三者先到就卖，一半一半平均赚 {pct(primary.half.mean)}，全买标普赚 {pct(primary.spy.mean)}，
          {primary.n} 笔里赢了 {primary.halfWins} 笔，平均多 {primary.meanExcess.toFixed(2)} 个百分点。
          平均回撤 {pct(primary.half.meanDrawdown)}，比全买标普（{pct(primary.spy.meanDrawdown)}）和全买白银（{pct(primary.slv.meanDrawdown)}）都浅。
        </p>
      </div>
      <p className="ss-p">
        信号和窗口与 L-066 完全相同：金银比在最近约十年交易日的最高 10%，同时 VIX 至少 30，首次触发后的下个交易日收盘，
        一半资金买 SPY、一半买 SLV，中途不再平衡。卖出看三个条件：满两个月；VIX 收盘低于 25；标普收盘回到信号前 63 个交易日的最高价（指数恢复，代替「PE 恢复」）。
        提前条件满足后次日收盘卖出，买卖各扣 0.1%，无杠杆。只看这一笔窗口内的收益和回撤，卖出后换回标普不计入。
      </p>
      <p className="ss-p">
        固定拿满两个月，一半一半平均赚 {pct(fixed.half.mean)}，标普 {pct(fixed.spy.mean)}，赢 {fixed.halfWins}/{fixed.n}。
        三者先到的写法去掉超额最大的一笔，平均仍多 {primary.meanExcludingBest.toFixed(2)} 个百分点。
        最差的一笔是 2008 年 9 月入场：一半一半亏 {pct(-primary.half.worst)}，标普亏 {pct(-primary.spy.worst)}，白银救不了系统性下跌。
      </p>

      <TableWrap label="四种退出规则下一半一半与全买标普、全买白银的对照">
        <table className="cs-table" data-testid="lab-gsr-half-silver-summary">
          <thead>
            <tr>
              <th scope="col">退出规则</th>
              <th scope="col" className="num">一半一半平均</th>
              <th scope="col" className="num">全买标普平均</th>
              <th scope="col" className="num">全买白银平均</th>
              <th scope="col" className="num">比标普多（平均 / 中位，百分点）</th>
              <th scope="col" className="num">跑赢标普</th>
              <th scope="col" className="num">平均回撤（一半一半 / 标普 / 白银）</th>
            </tr>
          </thead>
          <tbody>
            {data.summaries.map(row => (
              <tr key={row.id}>
                <th scope="row">{row.label}</th>
                <td className="num">{pct(row.half.mean)}</td>
                <td className="num">{pct(row.spy.mean)}</td>
                <td className="num">{pct(row.slv.mean)}</td>
                <td className="num">{points(row.meanExcess)} / {points(row.medianExcess)}</td>
                <td className="num">{row.halfWins}/{row.n}</td>
                <td className="num">{pct(row.half.meanDrawdown)} / {pct(row.spy.meanDrawdown)} / {pct(row.slv.meanDrawdown)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">三者先到就卖的逐笔结果</h4>
      <TableWrap label="同一窗口一半一半、标普与白银的逐笔对照">
        <table className="cs-table" data-testid="lab-gsr-half-silver-trades">
          <thead>
            <tr>
              <th scope="col">信号日</th>
              <th scope="col">卖出日</th>
              <th scope="col" className="num">一半一半</th>
              <th scope="col" className="num">标普</th>
              <th scope="col" className="num">白银</th>
              <th scope="col" className="num">比标普多（百分点）</th>
              <th scope="col" className="num">一半一半最大回撤</th>
            </tr>
          </thead>
          <tbody>
            {data.events.map(({ signal, exits: { first } }) => (
              <tr key={signal}>
                <th scope="row">{signal}</th>
                <td>{first.sell}</td>
                <td className="num">{pct(first.half.return)}</td>
                <td className="num">{pct(first.spy.return)}</td>
                <td className="num">{pct(first.slv.return)}</td>
                <td className="num">{points(first.excess)}</td>
                <td className="num">{pct(first.half.drawdown)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">探索：白银放多少（只看方向，不能据此采用）</h4>
      <TableWrap label="不同白银占比下的平均收益与回撤">
        <table className="cs-table" data-testid="lab-gsr-half-silver-weights">
          <thead>
            <tr>
              <th scope="col">白银占比</th>
              <th scope="col" className="num">三者先到：平均收益</th>
              <th scope="col" className="num">三者先到：平均回撤</th>
              <th scope="col" className="num">固定两个月：平均收益</th>
              <th scope="col" className="num">固定两个月：平均回撤</th>
              <th scope="col" className="num">最差一笔</th>
            </tr>
          </thead>
          <tbody>
            {grid('first').map((row, i) => {
              const two = grid('fixed')[i]
              return (
                <tr key={row.weight}>
                  <th scope="row">{share(row.weight)}</th>
                  <td className="num">{pct(row.mean)}</td>
                  <td className="num">{pct(row.meanDrawdown)}</td>
                  <td className="num">{pct(two.mean)}</td>
                  <td className="num">{pct(two.meanDrawdown)}</td>
                  <td className="num">{pct(row.worst)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        白银越多，平均收益越高，因为这 12 笔里白银平均跑赢。回撤却是一半一半最浅：两者在窗口里并不同涨同跌，混在一起互相抵消。
        收益和回撤合起来看，一半一半是比较均衡的折中，但这个排序本身也来自同一批 12 笔。
      </p>

      <h4 className="ss-h3">探索：换信号、换资产（一半一半、三者先到）</h4>
      <TableWrap label="放宽信号或换成黄金后的结果">
        <table className="cs-table" data-testid="lab-gsr-half-silver-explore">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col" className="num">笔数</th>
              <th scope="col" className="num">组合平均</th>
              <th scope="col" className="num">标普平均</th>
              <th scope="col" className="num">比标普多（平均 / 中位，百分点）</th>
              <th scope="col" className="num">跑赢</th>
            </tr>
          </thead>
          <tbody>
            {EXPLORE.map(({ key, label }) => {
              const row = data.explore[key]
              return (
                <tr key={key}>
                  <th scope="row">{label}</th>
                  <td className="num">{row.n}</td>
                  <td className="num">{pct(row.half.mean)}</td>
                  <td className="num">{pct(row.spy.mean)}</td>
                  <td className="num">{points(row.meanExcess)} / {points(row.medianExcess)}</td>
                  <td className="num">{row.halfWins}/{row.n}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        只看 VIX、不看金银比时，窗口变成 {data.explore.vixOnly.n} 笔，白银的优势几乎消失（平均只多 {data.explore.vixOnly.meanExcess.toFixed(2)} 个百分点），
        说明金银比这个条件有用：金银比高意味着白银相对便宜，之后更容易补涨。换成黄金，中位超额为 {points(data.explore.gold.medianExcess)}，
        跑赢只有 {data.explore.gold.halfWins}/{data.explore.gold.n}，效果主要是白银特有的。
      </p>
      <p className="ss-p">
        数据覆盖 {data.start} 至 {data.end}，SPY、SLV 用 Yahoo Finance 复权收盘价，SPY 计入分红；黄金用 COMEX 期货收盘，未计展期与费用。
        这 12 笔集中在 2008、2020、2022 等几轮危机，而且都是研究前就看过的历史，只能说方向一致，需要新事件确认。
        <Link to="?tab=vol#lab-gsr-vix-event">全买白银对比全买标普见 L-066</Link>。
      </p>
    </article>
  )
}
