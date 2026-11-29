import React from 'react'
import { TableWrap } from '../../components/ui'
import { fmtPct } from './LabTable'
import data from './data/etf-timing-lowvol.json'

const strategies = [
  { key: 'R0', label: '原版' },
  { key: 'RLV', label: '红利低波版' },
  { key: 'hold', label: '一直持有标的' },
  { key: 'lowvol', label: '一直持有红利低波' },
  { key: 'S', label: '同仓位静态混合' },
] as const

const [early, later, full] = data.windows
const [crash2008, crash2015, crash2018, lateCrash] = data.crashes
const periods = [
  { label: 'A 段', ...early },
  { label: 'B 段', ...later },
  { label: '全期', ...full },
]

function formatStats({ annual, dd }: { annual: number; dd: number }): string {
  return `${fmtPct(annual)} / ${fmtPct(dd)}`
}

export default function EtfTimingLowvolStudy(): JSX.Element {
  const { n, lateCrashReturn } = data

  return (
    <article className="ss-section lab-study" id="lab-etf-timing-lowvol" aria-labelledby="lab-etf-timing-lowvol-title" data-testid="lab-etf-timing-lowvol">
      <p className="lab-status">2026-11-29 · 探索 · L-062</p>
      <h2 id="lab-etf-timing-lowvol-title">朋友 ETF「择时 + 只认金叉」空仓时改持红利低波</h2>
      <div className="ss-cover lab-answer">
        <p className="ss-cover__summary" data-testid="lab-etf-timing-lowvol-scope">这是在看过的数据上的探索，不能据此采用。</p>
        <p className="ss-p" data-testid="lab-etf-timing-lowvol-answer">不持有标的时把现金换成红利低波，长期收益更高，但大跌时原版的防守大多消失，整体表现接近一直持有红利低波。</p>
      </div>
      <p className="ss-p">
        原版在没有持有标的（规则跟踪的指数）时留现金，红利低波版则持有红利低波指数，每次换仓买卖两边各扣 0.1%。
        「同仓位静态混合」把资金按固定比例分给标的和红利低波，每月第一个交易日收盘时调回。标的的资金比例等于规则持有标的的时间占比。
      </p>

      <h3 className="ss-h3">三个时期的收益和最大回撤</h3>
      <p className="ss-p">年化收益是把一段时期的收益折算成每年等效的增长率。最大回撤是在这段时间里，从某个收盘高点到之后低点的最大跌幅。两项数字各自把 {n} 个指数的结果排序，取中间一个（中位数）。</p>
      <TableWrap label="三个时期的年化收益和最大回撤中位数" className="lab-wrap">
        <table className="cs-table lab-table" data-testid="lab-etf-timing-lowvol-windows">
          <thead>
            <tr>
              <th scope="col" className="lab-sticky">比较方法</th>
              {periods.map(period => (
                <th key={period.id} scope="col" className="num">
                  {period.label}<span className="lab-th-sub">{period.dates.join(' 至 ')}</span><span className="lab-th-sub">年化收益 / 最大回撤</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {strategies.map(({ key, label }) => (
              <tr key={key}>
                <th scope="row" className="lab-sticky">{label}</th>
                {periods.map(period => <td key={period.id} className="num">{formatStats(period.medians[key])}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        全期与同仓位静态混合相比，红利低波版同时做到年化收益至少一样高、四次大跌每次都跌得一样浅或更浅的，只有 {data.vsStaticAll}/{n} 个指数。
        这次探索里，收益改善主要来自持有了更多红利低波，按信号挑时点的额外好处很少见。
      </p>

      <h3 className="ss-h3">四次大跌的跌幅中位数</h3>
      <p className="ss-p">每次跌幅取该段内的最大回撤。同仓位静态混合使用全期的固定比例。</p>
      <TableWrap label="四次大跌的跌幅中位数" className="lab-wrap">
        <table className="cs-table lab-table" data-testid="lab-etf-timing-lowvol-crashes">
          <thead>
            <tr>
              <th scope="col" className="lab-sticky">大跌时期</th>
              {strategies.map(({ key, label }) => <th key={key} scope="col" className="num">{label}</th>)}
            </tr>
          </thead>
          <tbody>
            {data.crashes.map(crash => (
              <tr key={crash.id}>
                <th scope="row" className="lab-sticky">{crash.id.replace('-', '–')}<span className="lab-th-sub">{crash.dates.join(' 至 ')}</span></th>
                {strategies.map(({ key }) => <td key={key} className="num">{fmtPct(crash.medians[key])}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h3 className="ss-h3">和事先写下的预期对照</h3>
      <ul className="ss-list" data-testid="lab-etf-timing-lowvol-expectations">
        <li><strong>A 段对上。</strong>预期 2008 年会跌得更深，A 段年化收益会更高。2008 年有 {crash2008.deeper}/{n} 个指数跌得更深，跌幅中位数从 {fmtPct(crash2008.medians.R0)} 加深到 {fmtPct(crash2008.medians.RLV)}。A 段有 {data.annualHigherA}/{n} 个指数的年化收益更高。</li>
        <li><strong>B 段的 2021–24 年对上一半。</strong>收益对上了。从这次大跌起止日算收益，有 {lateCrashReturn.higher}/{n} 个指数的收益更高，中位数从 {fmtPct(lateCrashReturn.original)} 升到 {fmtPct(lateCrashReturn.lowvol)}。回撤没对上，有 {lateCrash.deeper}/{n} 个指数的回撤反而更深，中位数从 {fmtPct(lateCrash.medians.R0)} 加深到 {fmtPct(lateCrash.medians.RLV)}。</li>
        <li><strong>B 段的 2015 和 2018 年对上。</strong>预期两次大跌的防守都会变弱。2015 年有 {crash2015.deeper}/{n} 个指数跌得更深，2018 年有 {crash2018.deeper}/{n} 个。</li>
        <li><strong>全期对上。</strong>预期年化收益更高、最大回撤更深。年化收益更高的有 {data.annualHigherAll}/{n} 个指数，最大回撤更深的有 {data.ddDeeperAll}/{n} 个。</li>
      </ul>

      <details className="lab-crypto-appendix">
        <summary>展开 {n} 个指数的明细</summary>
        {periods.map(period => (
          <React.Fragment key={period.id}>
            <h3 className="ss-h3">{period.label}逐个指数</h3>
            <TableWrap label={`${period.label}各指数的年化收益和最大回撤`} className="lab-wrap">
              <table className="cs-table lab-table" data-testid={`lab-etf-timing-lowvol-details-${period.id}`}>
                <thead>
                  <tr>
                    <th scope="col" className="lab-sticky">指数<span className="lab-th-sub">持有标的的时间占比</span></th>
                    {strategies.map(({ key, label }) => (
                      <th key={key} scope="col" className="num">{label}<span className="lab-th-sub">年化收益 / 最大回撤</span></th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {period.perIndex.map(row => (
                    <tr key={row.code}>
                      <th scope="row" className="lab-sticky">{row.name}（{row.code}）<span className="lab-th-sub">{fmtPct(row.holdingShare, 0)}</span></th>
                      {strategies.map(({ key }) => <td key={key} className="num">{formatStats(row.strategies[key])}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          </React.Fragment>
        ))}
      </details>

      <h3 className="ss-h3">这些结果的局限</h3>
      <ul className="ss-list">
        <li>这些指数的走势在此前的研究中已经看过，历史结果只用来描述这段行情。两套独立实现复核一致，核对的是计算结果。</li>
        <li>红利低波指数发布于 2013 年 12 月，之前的涨跌是事后按规则回算的，这叫回填。A 段全部使用红利低波的回填数据。</li>
        <li>指数衡量一篮子股票的表现，ETF 是投资者实际可以买卖的基金。实盘基金有费用，走势可能和跟踪的指数有差异，成交也可能和回测采用的收盘价不同。</li>
      </ul>

      <h3 className="ss-h3">2026-12-01 起并行记录</h3>
      <p className="ss-p">
        从这一天起，在同一批 ETF 上按同一套买卖信号并行记录原版和红利低波版。红利低波版在没有持有标的时按红利低波 ETF（512890）记录。
        每个交易日追加快照，只记录表现，不判定是否采用。2027 年 5 月和 11 月复核原版时，一并列出两条记录的收益与回撤。
        是否采用要在 2027-02-26 之后另写预注册，也就是先写好检验方法，再用起始日之后逐日留下的数据作判断。现行仓位规则照常执行。
      </p>
    </article>
  )
}
