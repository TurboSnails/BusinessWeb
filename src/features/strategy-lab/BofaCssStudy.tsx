import React from 'react'
import { Link } from 'react-router-dom'
import { TableWrap } from '../../components/ui'
import data from './data/bofa-css.json'

/** L-119 美银「临界压力信号」复刻。数字来自 docs/research/bofa-css-2026-12-01/results.json、explore.json（export_ui.py 导出） */

type Horizon = '21' | '63' | '126' | '252'
const HORIZONS: Horizon[] = ['21', '63', '126', '252']

/** 带正负号的百分点，负号用 −；正数不加号 */
const num = (v: number, digits = 2): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(digits)}`
/** p 值：≥ 0.1 两位、0.001–0.1 三位、更小四位 */
const fmtP = (p: number): string => p.toFixed(p >= 0.1 ? 2 : p >= 0.001 ? 3 : 4)
const perf = (s: { cagr: number; mdd: number; sharpe: number }): string => `${num(s.cagr)}% / ${num(s.mdd, 1)}% / ${num(s.sharpe)}`

const { replication: rep, baseRate, events, strategies, current, recent, explore } = data
const [drawdown, nearLow] = baseRate

export default function BofaCssStudy(): JSX.Element {
  const matched = rep.dates.filter(d => d.matched)
  const missed = rep.dates.filter(d => !d.matched)
  return (
    <article className="ss-section lab-study" id="lab-bofa-css" aria-labelledby="lab-bofa-css-title" data-testid="lab-bofa-css">
      <p className="lab-status">
        {data.date} · {data.study} · 预注册 {data.prereg} · 探索 · 不进综合策略
      </p>
      <h3 id="lab-bofa-css-title">美银「临界压力信号」复刻：16 次里 15 次在底部附近，算不算准？</h3>

      <div className="ss-cover lab-answer" data-testid="lab-bofa-css-answer">
        <p className="ss-cover__summary">
          <strong>底部说法没有超过基准率，不进综合策略。</strong>美银说 2013 年以来 {nearLow.of} 次信号里 {nearLow.observed} 次出现在全球股市低点 5% 以内；
          同样长的窗口随便放，平均也有 {nearLow.random.toFixed(1)} 次（p = {fmtP(nearLow.p)}）。
        </p>
        <p className="ss-p">
          真正站得住的只有一条：触发后一个月，全球股市平均比平时多涨 2–3 个百分点，1990 年代和 2013 年后都成立，2000–2012 年不成立；看 3 个月以上就不稳定了。
          拿它做仓位，逆向加仓和触发时避险都不比同平均仓位的恒定持有更好，而且 2013 年前后该用哪种方向正好相反。
        </p>
      </div>

      <h4 className="ss-h3">这个信号是什么</h4>
      <p className="ss-p">
        美银的「全球金融压力指数」由 41 个分项组成：各国股市与外汇的期权波动、信用利差、资金利差、期权偏斜、基金流向等。
        当 10 个交易日内升幅超过 0.5 个标准差的分项占到一定比例，就亮「临界压力信号」。2026-11-25 又亮了一次，41 个里有 11 个，主要是美股看跌期权成交和偏斜。
        美银把它当作「市场接近底部」的提示，并附了 2000–2025 年 {rep.bofaN} 次信号的表格。
      </p>

      <h4 className="ss-h3">我们怎么复刻</h4>
      <ul className="ss-list">
        <li>
          <strong>先核对美银表格</strong>：用 MSCI ACWI 价格指数重算，{rep.auditRows} 行的区间收益、最大回撤、最大反弹全部相差不超过 {rep.auditMaxDiffDd.toFixed(1)} 个百分点，口径是不含股息、开始日收盘到结束日收盘。
        </li>
        <li data-testid="lab-bofa-css-match">
          <strong>用 {rep.components} 个免费日线分项</strong>（VIX、各国股市与汇率波动、信用利差、商业票据利差、SKEW、VIX 期限结构等）照同样的规则数。
          门槛只看日期选定为 {rep.theta}%：2000–2025 年复刻出 {rep.nReplica} 次，前后 10 个交易日内对上美银 {rep.bofaN} 次里的 {rep.hits} 次（F1 = {rep.f1.toFixed(3)}）。
          35% 的 F1 为 {rep.f1Theta35.toFixed(3)}，几乎打平。
        </li>
        <li>
          <strong>对上的</strong>：{matched.map(d => d.start.slice(0, 7)).join('、')}，大多相差 0–3 天。
        </li>
        <li>
          <strong>漏掉的 {missed.length} 次</strong>：{missed.map(d => d.start.slice(0, 7)).join('、')}。2011–2012 年欧债危机那几次漏得最多，因为欧元区资金利差、主权利差、CDS 拿不到免费数据。
        </li>
        <li>
          <strong>对照</strong>：直接用 OFR 金融压力指数（10 日变化超过 {rep.ofrK} 倍标准差），F1 = {rep.ofrF1.toFixed(3)}，与复刻差不多。
        </li>
      </ul>

      <h4 className="ss-h3">美银的两个说法，对照随便挑的窗口</h4>
      <TableWrap label="基准率">
        <table className="cs-table" data-testid="lab-bofa-css-base">
          <thead>
            <tr>
              <th scope="col">说法</th>
              <th scope="col" className="num">美银表格</th>
              <th scope="col" className="num">随机窗口平均</th>
              <th scope="col" className="num">p</th>
            </tr>
          </thead>
          <tbody>
            {baseRate.map(b => (
              <tr key={b.id}>
                <th scope="row">{b.label}</th>
                <td className="num">{b.observed} / {b.of}</td>
                <td className="num">{b.random.toFixed(1)}</td>
                <td className="num">{fmtP(b.p)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li>
          <strong>后一个说法基本是基准率</strong>：这些窗口只有 11–45 个交易日，2013 年以后随便挑三周，大多也碰不到 5% 的回撤。
        </li>
        <li>
          <strong>前一个说法显著（{drawdown.observed} / {drawdown.of} 对 {drawdown.random.toFixed(1)}），但要打折</strong>：2000–2011 年 6 月的日期是美银事后回算的；
          而且窗口的结束日就是信号关闭日，压力还在升时窗口一直开着，回撤和信号本来就是同时发生的。
        </li>
      </ul>

      <h4 className="ss-h3">触发后买入，各持有期收益</h4>
      <p className="ss-p">
        触发次日收盘买入，单位 %（ACWI 价格指数，不含股息）。每格是「触发后平均 / 平时平均」，括号里是随机抽同样多个起点的 p 值；粗体为 p ≤ 0.05。「平时」指同一时期任意一天买入、持有同样长。
      </p>
      <TableWrap label="触发后收益">
        <table className="cs-table" data-testid="lab-bofa-css-events">
          <thead>
            <tr>
              <th scope="col">信号</th>
              <th scope="col">时期</th>
              <th scope="col" className="num">次数</th>
              {HORIZONS.map(h => (
                <th key={h} scope="col" className="num">{h} 日</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {events.map(e => (
              <tr key={`${e.signal}-${e.period}`}>
                <th scope="row">{e.signal}</th>
                <td>{e.period}</td>
                <td className="num">{e.n}</td>
                {HORIZONS.map(h => {
                  const c = e.h[h]
                  const text = `${num(c.mean)} / ${num(c.base)}（${fmtP(c.p)}）`
                  return (
                    <td key={h} className="num">
                      {c.p <= 0.05 ? <strong>{text}</strong> : text}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li>
          <strong>按冻结规则判定：没有超过基准率。</strong>规则要求复刻在 1990 年代和 2013 年后两段，63 日平均与中位都高于平时且 p ≤ 0.10；1990 年代 63 日是 1.92 对 2.48，p 0.65，不过。
        </li>
        <li>
          <strong>事后看到的线索（不作采用依据）</strong>：21 日在 1990 年代和 2013 年后都显著，2000–2012 年为零。它更像「压力急升后一个月左右的反弹」，不是能看 3 个月以上的底部。
        </li>
        <li>2026-11-25 那次美银信号还没满一个月，不计入。</li>
      </ul>

      <h4 className="ss-h3">当成策略：都不比同平均仓位好</h4>
      <p className="ss-p">
        次日收盘成交，单边成本 0.05%，现金按 3 个月国债计息，不含股息。每格是「年化 / 最大回撤 / 夏普」；对照是平均仓位相同、一直不动的恒定持有。
      </p>
      {([
        ['contrarian', '逆向买入：平时 80% ACWI，触发后 63 个交易日内 100%（期间再触发就顺延）'],
        ['riskoff', '风险规避：平时 100%，信号开启期间 50%'],
      ] as const).map(([key, label]) => (
        <TableWrap key={key} label={label}>
          <table className="cs-table" data-testid={`lab-bofa-css-${key}`}>
            <caption>{label}</caption>
            <thead>
              <tr>
                <th scope="col">信号</th>
                <th scope="col">时期</th>
                <th scope="col" className="num">策略</th>
                <th scope="col" className="num">同平均仓位恒定持有</th>
              </tr>
            </thead>
            <tbody>
              {strategies[key].map(s => (
                <tr key={`${s.signal}-${s.period}`}>
                  <th scope="row">{s.signal}</th>
                  <td>{s.period}</td>
                  <td className="num">{perf(s.strategy)}</td>
                  <td className="num">{perf(s.const)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      ))}
      <ul className="ss-list">
        <li>逆向买入只在 2013 年后多赚约 0.5–0.8 个百分点，回撤还深 3 个百分点左右；1990–2026 年等于没做。</li>
        <li>风险规避只在 2000–2012 年有用，而那段美银日期是事后回算的；1990 年代和 2013 年后每年少赚 1–1.7 个百分点。</li>
        <li>两种用法刚好在 2013 年前后对调，事先选哪一种，等于押注下一个十年像哪一段。</li>
      </ul>

      <h4 className="ss-h3">如果触发时加到 1.3 倍呢（L-120，看过结果后才提，只作探索）</h4>
      <p className="ss-p">
        平时 100%，触发后次日收盘加到 1.3 倍、持有 63 个交易日；借款按 3 个月国债 + 1% 付息。预注册 {data.levPrereg}。
      </p>
      <TableWrap label="触发后加到 1.3 倍">
        <table className="cs-table" data-testid="lab-bofa-css-leverage">
          <caption>触发后加到 1.3 倍：年化 / 最大回撤 / 夏普</caption>
          <thead>
            <tr>
              <th scope="col">信号</th>
              <th scope="col">时期</th>
              <th scope="col" className="num">加到 1.3 倍</th>
              <th scope="col" className="num">一直持有 100%</th>
              <th scope="col" className="num">同平均倍数恒定持有</th>
            </tr>
          </thead>
          <tbody>
            {data.leverage.map(s => (
              <tr key={`${s.signal}-${s.period}`}>
                <th scope="row">{s.signal}</th>
                <td>{s.period}</td>
                <td className="num">{perf(s.strategy)}</td>
                <td className="num">{perf(s.hold)}</td>
                <td className="num">{perf(s.const)}（{num(s.avgLev)} 倍）</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li>加杠杆没有带来择时收益：1990 年代输给同平均倍数恒定持有，全期回撤比一直持有深 5.7 个百分点。</li>
        <li>最差的加仓窗口正是最大的危机：2008-09-15 触发后 63 天又跌 27.5%；2020-02 那次让 2013 年后的最大回撤从 −33.9% 加深到 −40.4%。压力急升分不出是底部还是崩盘刚开始。</li>
        <li>借款贵一点或便宜一点，结论都不变。只持有 21 天在复刻上略好（全期 5.89% 对 5.60%），但这是看过结果才挑的，美银官方信号上同样写法反而更差（4.01% 对 4.30%）。</li>
      </ul>

      <h4 className="ss-h3">能不能优化（L-121：换到没算过的 1974–1989 年检验）</h4>
      <p className="ss-p">
        1990–2026 年已经看过，在上面调参数等于挑最好看的一格。这次把复刻往前推到 1974 年（VIX 换成标普已实现波动，股票用 MSCI World），只测两个有道理的改法，预注册 4936bf957。
      </p>
      <ul className="ss-list" data-testid="lab-bofa-css-opt">
        <li>原样：1974–1989 年触发后 3 个月平均比平时多涨 1.1 个百分点，但不显著（p 0.19）；当成「平时八成、触发后满仓 3 个月」，年化 11.00% 对同平均仓位 10.41%，是第一次在没见过的数据上做出正结果。</li>
        <li>等压力退了再买：1 个月反弹更明显，但 3 个月持平，策略不如原样（10.92%），无效。</li>
        <li>只在长期趋势没坏时买（上月月均价不低于十个月均线）：1974–1989 年 11.02%、回撤浅 1.7 个百分点；1990–2026 年 5.33% 对原样 5.09%，回撤浅 3.7。好处是少在熊市里接飞刀，多赚得很少。</li>
        <li>结论：没有值得换上的优化。宏观温度页的读数不变，前推记录里并行记下每次信号当时趋势坏没坏，满 8 次再比较。</li>
      </ul>

      <h4 className="ss-h3">现在的读数</h4>
      <TableWrap label="复刻近几天读数">
        <table className="cs-table" data-testid="lab-bofa-css-recent">
          <thead>
            <tr>
              <th scope="col">日期</th>
              <th scope="col" className="num">升幅超 0.5 个标准差的分项</th>
              <th scope="col" className="num">占比（门槛 {rep.theta}%）</th>
              <th scope="col" className="num">OFR 指数 10 日变化</th>
            </tr>
          </thead>
          <tbody>
            {recent.map(d => (
              <tr key={d.date}>
                <th scope="row">{d.date}</th>
                <td className="num">{d.hitsN} / {d.n}</td>
                <td className="num">{d.share}%</td>
                <td className="num">{num(d.ofr)} 倍标准差</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p" data-testid="lab-bofa-css-current">
        截至 {current.date}，复刻有 {current.n} 个分项里的 {current.hitsN} 个（{current.share}%）在升，差一点到 {rep.theta}%；按 35% 算就算触发。
        在升的是 {current.hits.join('、')}，信用利差没动，与美银说的「这次很窄，主要是期权与波动」一致。OFR 指数 10 日变化最高 {current.ofrMax.toFixed(2)} 倍标准差，也没到 {rep.ofrK}。
      </p>

      <h4 className="ss-h3">探索格（{explore.cells} 格，只作参考）</h4>
      <ul className="ss-list" data-testid="lab-bofa-css-explore">
        <li>门槛 35% / 40% / 45% × 跌幅过滤（无 / 已跌 5% / 已跌 10%）× 持有 21 / 63 / 126 日。</li>
        <li>
          全期逆向买入相对同平均仓位，年化差在 {num(explore.cagrDiff[0])} 到 {num(explore.cagrDiff[1])} 个百分点之间，夏普差在 {num(explore.sharpeDiff[0], 3)} 到 {num(explore.sharpeDiff[1], 3)} 之间，没有一格有实际意义。
        </li>
        <li>
          加「已跌 10%」过滤后，2013 年后 63 日超额升到 {explore.dd10_63_post2013[0].toFixed(1)}–{explore.dd10_63_post2013[1].toFixed(1)} 个百分点，但只剩 {explore.dd10_63_post2013_n[0]}–{explore.dd10_63_post2013_n[1]} 次；2000–2012 年仍接近零或为负。
        </li>
      </ul>

      <h4 className="ss-h3">之后怎么记录</h4>
      <ul className="ss-list">
        <li>每天按本文的复刻规则（门槛 {rep.theta}%、标准差只用当时以前的数据、过去 10 日内触发算开启）计算。</li>
        <li>记下开始日和之后 21 / 63 日的 ACWI 收益，满 8 次再看 21 日超额是否仍为正。</li>
        <li>美银自己的信号（新闻能看到的开始日）同样记录，作为对照。</li>
        <li>每日读数与 2026-12 起的前推记录见<Link to="/monitor?tab=us-market">宏观温度 · 美股市场</Link>的「全球市场有没有突然一起变差」卡片，只作提示，不改仓位。</li>
      </ul>

      <h4 className="ss-h3">局限</h4>
      <ul className="ss-list">
        <li>免费数据缺了美银近一半的分项：欧元区与日本的资金利差、主权利差、CDS、期权偏斜与风险逆转、基金流向。各国期权波动只能用已实现波动代替，它们彼此高度相关，计数容易一起跳。</li>
        <li>价格指数不含股息。策略与对照用同一个指数，比较是公平的，但绝对收益偏低约 2 个百分点 / 年。</li>
        <li>1990 年代复刻的分项较少（13–18 个），只有 19 次；2013 年后复刻只有 11 次。检验力都很低。</li>
      </ul>
      <p className="ss-p">
        预注册、复刻规则、分项清单和全部明细见 docs/research/bofa-css-2026-12-01/（SPEC、RESULTS、INTEGRATION）。数据截至 {data.dataTo}。
        数据：Yahoo Finance（MSCI ACWI 等）、FRED、OFR、Cboe；美银表格来自其公开报告图表。
      </p>
    </article>
  )
}
