import React from 'react'
import { TableWrap } from '../../components/ui'
import data from './data/sentiment-us.json'

const pct = (value: number): string => `${value < 0 ? '−' : ''}${(Math.abs(value) * 100).toFixed(2)}%`
const allocations = [
  ['B', '现行综合策略（不借钱）'],
  ['C1', 'C1 五项指标合成的情绪'],
  ['C2', 'C2 按历史预测能力加权的情绪'],
  ['H', '持有美股大盘（含股息）'],
  ['CONST_C1', '固定股票比例（与 C1 平均相同）'],
  ['CONST_C2', '固定股票比例（与 C2 平均相同）'],
] as const
const comparison = ['B', 'C1', 'C2'] as const
const candidates = ['C1', 'C2'] as const

export default function SentimentUsStudy(): JSX.Element {
  return (
    <article className="ss-section lab-study" id="lab-sentiment-us" aria-labelledby="lab-sentiment-us-title">
      <p className="lab-status">
        {data.study} · C1 {data.verdicts.C1} · C2 {data.verdicts.C2}
      </p>
      <h3 id="lab-sentiment-us-title">美股投资者过度乐观时减仓，能少亏吗？</h3>
      <div className="ss-cover lab-answer">
        <p className="ss-cover__summary">
          <strong>两种防守写法都未通过。</strong> 2022 年，情绪过热时减仓把全年亏损从 {pct(data.events['2022'].B)} 降到了 {pct(data.events['2022'].C1)}。
          两种写法都错过了 1987 年和 2020 年的急跌。全期最大回撤与现行相同，都是 {pct(data.main.B.mdd)}。
        </p>
      </div>
      <p className="ss-p">
        两种写法都用五项市场数据衡量乐观程度，包括新股发行和首日涨幅。第一种用指标之间的共同变化加权，第二种按它们过去与次月大盘涨跌的关系加权。
        当情绪达到截至当月的历史高位，进入最乐观的约 20%，就在读数月后的第二个月把股票比例调低一档，其余资金留在现金。
      </p>
      <h4 className="ss-h3">全期表现（{data.window[0]} 至 {data.window[1]}，{data.months} 个月）</h4>
      <TableWrap label="投资者情绪规则的全期表现">
        <table className="cs-table">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col" className="num">年化收益</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">夏普</th>
              <th scope="col" className="num">平均股票比例</th>
            </tr>
          </thead>
          <tbody>
            {allocations.map(([key, label]) => {
              const stats = data.main[key]
              return (
                <tr key={key}>
                  <th scope="row">{label}</th>
                  <td className="num">{pct(stats.cagr)}</td>
                  <td className="num">{pct(stats.mdd)}</td>
                  <td className="num">{stats.sharpe.toFixed(3)}</td>
                  <td className="num">{pct(stats.equity)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">事先定下的九道门槛</h4>
      <p className="ss-p">成对数字依次为年化收益差、回撤改善，单位是百分点。回撤改善为正表示跌得更少。</p>
      <TableWrap label="投资者情绪规则的逐条门槛">
        <table className="cs-table">
          <thead>
            <tr><th scope="col">门槛</th><th scope="col">C1</th><th scope="col">C2</th></tr>
          </thead>
          <tbody>
            {data.gates.map(gate => (
              <tr key={gate.id}>
                <th scope="row">{gate.label}</th>
                {candidates.map(key => (
                  <td key={key}>{gate[key].pass ? '通过' : '未通过'}（{gate[key].detail}）</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">近期表现（截至 {data.window[1]}）</h4>
      <TableWrap label="投资者情绪规则的近期表现">
        <table className="cs-table">
          <thead>
            <tr><th scope="col">起点</th><th scope="col">现行</th><th scope="col">C1</th><th scope="col">C2</th></tr>
          </thead>
          <tbody>
            {data.recent.map(row => (
              <tr key={row.start}>
                <th scope="row">{row.start}</th>
                {comparison.map(key => (
                  <td key={key}>{pct(row[key].cagr)} / {pct(row[key].mdd)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        近期表依次列出年化收益和最大回撤。两种写法在各自论文发表后，回撤差仍接近零。
        {data.publication.map(row => ` ${row.candidate} 从 ${row.start} 起，相对现行的年化差和回撤改善为 ${row.detail} 个百分点。`)}
      </p>
      <p className="ss-p">
        这项研究用的是后来整理的历史数据。实际发布和修订的时点可能影响减仓日期。两种方法对 2000–02 年和 2022 年的缓跌有帮助，急跌期间能否防住仍缺乏证据。
      </p>
    </article>
  )
}
