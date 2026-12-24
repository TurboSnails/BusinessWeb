import React from 'react'
import { fmtPct } from '../../utils/format'
import { toneOf } from './EtfListTable'
import { hold } from '../../utils/hold'
import type { EtfSummary } from './model'

/** 页顶「一眼看」：今天多少只在涨势、震荡、跌势，近 20 日哪个板块强、哪个弱。只描述走势，不给买卖建议。 */
export default function EtfOverview({ summary, status, onRetry, onPickGroup }: {
  summary: EtfSummary
  status: 'loading' | 'ready' | 'error'
  onRetry(): void
  /** 点板块名：按该板块筛选 */
  onPickGroup(name: string): void
}): JSX.Element {
  if (status === 'loading') {
    return <section className="etf-overview hold-height" style={hold(893, 512)} aria-label="今日概览"><p className="etf-overview__muted">正在读取最新行情…</p></section>
  }
  if (status === 'error' || summary.counted === 0) {
    return (
      <section className="etf-overview" aria-label="今日概览">
        <p className="etf-overview__muted">最新行情暂时没读到，表格里的走势和涨跌会显示「—」。<button type="button" className="etf-linkbtn" onClick={onRetry}>重试</button></p>
      </section>
    )
  }
  const { counted, up, sideways, down, na, groups } = summary
  const maxAbs = Math.max(...groups.map(g => Math.abs(g.avg20)), 0.1)
  const seg = (n: number) => `${(n / counted) * 100}%`
  return (
    <section className="etf-overview" aria-labelledby="etf-overview-title">
      <div className="etf-overview__head">
        <h2 id="etf-overview-title" className="etf-overview__title">今天一眼看</h2>
        <span className="etf-overview__asof">
          {summary.session.kind === 'intraday'
            ? <>数据为 <strong>{summary.asOf} 盘中</strong>（北京时间 {summary.session.time} 取数，不是收盘价）</>
            : <>数据截至 <strong>{summary.asOf}</strong> 收盘</>}
          {summary.otherDates.length > 0 && `；另有 ${summary.otherDates.map(d => `${d.count} 只停在 ${d.date}`).join('、')}（表里价格下方标了日期）`}
          。每个交易日 15:50、21:30 自动更新
        </span>
      </div>

      <p className="etf-overview__lead">
        {counted} 只场内 ETF 里，
        <strong className="etf-tone-up">{up} 只</strong>处在上升趋势，
        <strong className="etf-tone-flat">{sideways} 只</strong>在震荡，
        <strong className="etf-tone-down">{down} 只</strong>处在下降趋势{na > 0 ? `，${na} 只暂不判断` : ''}。
        {summary.otherDates.length > 0 ? '按各自的数据日看，' : '最近一个交易日，'}{summary.todayUp} 只上涨、{summary.todayDown} 只下跌{summary.todayFlat > 0 ? `、${summary.todayFlat} 只持平` : ''}。
      </p>

      <div className="etf-trendbar" role="img" aria-label={`上升趋势 ${up} 只，震荡 ${sideways} 只，下降趋势 ${down} 只`}>
        {up > 0 && <span className="etf-trendbar__seg etf-trendbar__seg--up" style={{ width: seg(up) }} />}
        {sideways > 0 && <span className="etf-trendbar__seg etf-trendbar__seg--sideways" style={{ width: seg(sideways) }} />}
        {down > 0 && <span className="etf-trendbar__seg etf-trendbar__seg--down" style={{ width: seg(down) }} />}
        {na > 0 && <span className="etf-trendbar__seg etf-trendbar__seg--na" style={{ width: seg(na) }} />}
      </div>
      <div className="etf-trendbar__legend" aria-hidden="true">
        <span><i className="etf-dot etf-dot--up" />上升 {up}</span>
        <span><i className="etf-dot etf-dot--sideways" />震荡 {sideways}</span>
        <span><i className="etf-dot etf-dot--down" />下降 {down}</span>
      </div>

      <div className="etf-overview__grid">
        <div className="etf-overview__block">
          <h3>近 20 个交易日，各板块平均涨跌</h3>
          <ul className="etf-groupbars">
            {groups.map(g => {
              const tone = toneOf(g.avg20, 1)
              const width = `${(Math.abs(g.avg20) / maxAbs) * 50}%`
              return (
                <li key={g.name}>
                  <button type="button" className="etf-groupbars__name" onClick={() => onPickGroup(g.name)} title={`只看${g.name}`}>{g.name}</button>
                  <span className="etf-groupbars__track" aria-hidden="true">
                    <span className={`etf-groupbars__bar etf-groupbars__bar--${tone}`} style={g.avg20 >= 0 ? { left: '50%', width } : { right: '50%', width }} />
                  </span>
                  <span className={`etf-groupbars__val etf-chg--${tone}`}>{fmtPct(g.avg20, { digits: 1, signed: true })}</span>
                </li>
              )
            })}
          </ul>
        </div>
        <div className="etf-overview__block">
          <h3>近 20 个交易日涨得最多</h3>
          <ol className="etf-movers">
            {summary.leaders.map(m => (
              <li key={m.code}><span>{m.name}<small>{m.code}</small></span><b className={`etf-chg--${toneOf(m.ret20, 1)}`}>{fmtPct(m.ret20, { digits: 1, signed: true })}</b></li>
            ))}
          </ol>
          <h3>跌得最多</h3>
          <ol className="etf-movers">
            {summary.laggards.map(m => (
              <li key={m.code}><span>{m.name}<small>{m.code}</small></span><b className={`etf-chg--${toneOf(m.ret20, 1)}`}>{fmtPct(m.ret20, { digits: 1, signed: true })}</b></li>
            ))}
          </ol>
        </div>
      </div>
      <p className="etf-overview__muted">不计场外债基（按披露净值）和货币 ETF（不看走势）。走势只说明价格往哪个方向走，不代表贵不贵，也不是买卖建议。</p>
    </section>
  )
}

/** 「怎么看」：把均线、MACD、RSI 说成大白话 */
export function EtfHowToRead(): JSX.Element {
  return (
    <details className="etf-howto">
      <summary>怎么看这张表？（30 秒看懂走势标签和指标）</summary>
      <dl>
        <dt>上升趋势 / 震荡 / 下降趋势</dt>
        <dd>看周线定中期方向、日线做确认：周线的均线向上排开、日线没转弱，算<b className="etf-tone-up">上升趋势</b>；周线向下排开、日线没转强，算<b className="etf-tone-down">下降趋势</b>；其他都算<b className="etf-tone-flat">震荡</b>。旁边的「短期转强 / 短期回调」等是日线和周线不一致时的提示。点「为什么」能看到依据。</dd>
        <dt>均线、均线多头 / 空头</dt>
        <dd>均线就是最近 5 天、10 天、20 天收盘价的平均。价格在三条均线上面、短的均线在长的上面，叫「多头排列」，说明一直在涨；反过来叫「空头排列」，说明一直在跌；交错在一起就是震荡。</dd>
        <dt>MACD 偏多 / 偏空</dt>
        <dd>比较短期和长期平均价的差，看上涨或下跌的力气在变大还是变小。偏多＝近来涨的劲头占上风，偏空＝跌的劲头占上风。它反应比均线快，也更容易来回变。</dd>
        <dt>RSI 超买 / 超卖</dt>
        <dd>0 到 100 的分数，看最近 14 根 K 线里涨的力量占多少。70 以上叫「超买」，意思是短期涨得急；30 以下叫「超卖」，短期跌得急。超买不等于马上会跌，超卖也不等于马上会涨。</dd>
        <dt>日 / 周 / 月，「未完」</dt>
        <dd>同一套指标分别按日 K、周 K、月 K 算。周期还没走完（比如本周还没到周五）会标「未完」，数值会随行情变。</dd>
        <dt>颜色</dt>
        <dd>按 A 股习惯：<b className="etf-tone-up">红色是涨</b>，<b className="etf-tone-down">绿色是跌</b>。</dd>
        <dt>研究笔记</dt>
        <dd>摘自这只 ETF 研究笔记里的结论，前面标着笔记日期和距今天数。那是写笔记时的看法，会过期；今天的走势看左边的标签。</dd>
        <dt>宽基「规模 / 成交」</dt>
        <dd>点开可看规模、单日成交、年费率与同指数候选对照。入选日是当初写入清单的历史时点；规模日、成交日是本次快照，和技术面日期、笔记日期不是一回事。只展示数据，不改选品。</dd>
      </dl>
    </details>
  )
}
