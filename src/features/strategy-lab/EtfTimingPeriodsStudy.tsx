import React from 'react'
import { TableWrap } from '../../components/ui'
import { fmtPct } from './LabTable'
import data from './data/etf-timing-periods.json'

/** L-063 朋友 ETF「择时 + 只认金叉」分时段回测汇总：只描述、不判定。数字来自 docs/research/etf-timing-periods-2026-11-29/results.json（export-ui.mjs 导出） */

interface Cell { rule: number; hold: number; ruleDd: number; holdDd: number }

const pct = (x: number): string => fmtPct(x, 1)
/** 两个年化之差，单位「个百分点」，带正负号 */
const pp = (x: number): string => fmtPct(x, 1, true).replace('%', '')
const years = (id: string): string => id.replace('-', '–')

const GROUPS: Record<string, { label: string; note?: string }> = {
  all: { label: '全部', note: '预热后有至少一年可回测数据' },
  aShare: { label: '其中 A 股类', note: '宽基、行业、主题' },
  nonA: { label: '其中海外、港股相关、商品', note: '包括跟踪沪深港黄金产业股票的 517520' },
  hs: { label: 'Train 沪深300择时优选', note: '看着回测成绩挑出来的名单' },
  cyb: { label: 'Train 创业板择时优选', note: '看着回测成绩挑出来的名单' },
  watch: { label: 'Train 观察池', note: '为了不漏掉行业而放进去观察的' },
  none: { label: 'Train 没选的', note: '三份名单都没进' },
}
const ROW_GROUP: Record<string, string> = { hs: '沪深300择时优选', cyb: '创业板择时优选', watch: '观察池', none: '没选' }

export default function EtfTimingPeriodsStudy(): JSX.Element {
  const { indices, etfs } = data
  const five = etfs.fiveYear
  const per = Object.fromEntries(indices.periods.map(p => [p.id, p]))
  const grp = Object.fromEntries(five.groups.map(g => [g.id, g]))
  const seg = Object.fromEntries(etfs.periods.map(p => [p.label, p]))
  const whole = per['2011-2026']
  const bull = seg['牛市']
  const bear = seg['慢熊']
  const since2019 = seg['2019 年起合计']
  const last5 = seg['近五年合计']
  const lowvol = five.rows.find(x => x.code === '512890')
  const late = five.rows.filter(x => x.from > five.window[0]).length
  const top = indices.rows.slice(0, 5).map(x => x.name).join('、')
  const bottom = indices.rows.slice(-5).map(x => x.name).join('、')
  return (
    <article className="ss-section lab-study" id="lab-etf-timing-periods" aria-labelledby="lab-etf-timing-periods-title" data-testid="lab-etf-timing-periods">
      <p className="lab-status">{data.date} · {data.id} · 只描述，不判定 · 不改仓位规则</p>
      <h2 id="lab-etf-timing-periods-title">朋友 ETF「择时 + 只认金叉」：分时段回测汇总</h2>
      <div className="ss-cover lab-answer" data-testid="lab-etf-timing-periods-answer">
        <p className="ss-cover__kicker">这是什么</p>
        <p className="ss-cover__summary">
          这是同一条规则在不同年代的表现汇总；全部是看过的数据，其中 2019 年以后是规则设计期，只作描述，不能据此采用。
        </p>
        <p className="ss-p">
          <strong>一句话结论：</strong>回撤在每个时期都明显更浅；收益取决于行情——有涨有跌时不输甚至更好，单边牛市明显少赚，连起来看大致打平、回撤约减半。
        </p>
        <p className="ss-p">
          用数字说：把 2011 年到 2026 年连起来看，{indices.count} 个指数按规则操作的年化收益（平均每年赚多少）中位数是 {pct(whole.ruleMed)}，买入后一直持有是 {pct(whole.holdMed)}，差不多；最大回撤（从最高点跌到之后最低点的幅度）中位数是 {pct(whole.ruleDdMed)}，一直持有是 {pct(whole.holdDdMed)}，大约一半。分开看差别很大：2011–2018 年有涨有跌，{per['2011-2018'].n} 个指数里 {per['2011-2018'].higher} 个规则更高；2019 年以后只有 {per['2019-2026'].higher} 个更高；2005–2010 年那轮大牛市里只有 {per['2005-2010'].higher} 个更高。
        </p>
      </div>
      <p className="ss-p">
        <strong>规则是什么：</strong>先看大环境——沪深 300 相对红利股走强（两者的比值高于它自己最近 20 天的平均）才算「可以进场」，这一步叫择时。可以进场时，某只 ETF 的 MACD 出现金叉（一种常用的「走势由弱转强」信号）就在下一个交易日买入；出现死叉（由强转弱）当天卖出；大环境不好时不买新的。其余时间空仓拿现金。买和卖各扣 0.1% 的成本。
      </p>
      <p className="ss-p">
        <strong>表里几个词：</strong>「一直持有」是买入后不动，用来做对照。「中位数」是把所有品种从高到低排队后正中间的那个数，一半品种比它高、一半比它低，不会被个别特别好或特别差的品种带偏。「规则设计期」指规则是 2026 年 11 月看着近几年行情定下来的，所以 2019 年以后表现好不能算证据；「规则没见过」指定规则时没参考过的年代，只有那里的表现才算得上检验。
      </p>

      <h3 className="ss-h3">表一：{indices.count} 个指数，四个时期</h3>
      <TableWrap label="15 个中证全收益指数四个时期的规则与一直持有" className="lab-wrap">
        <table className="cs-table lab-table" data-testid="lab-etf-timing-periods-indices">
          <thead>
            <tr>
              <th scope="col" className="lab-sticky">时期<span className="lab-th-sub">当时的行情</span></th>
              <th scope="col" className="num">规则年化<span className="lab-th-sub">中位数</span></th>
              <th scope="col" className="num">一直持有年化<span className="lab-th-sub">中位数</span></th>
              <th scope="col" className="num">规则更高<span className="lab-th-sub">几个指数</span></th>
              <th scope="col" className="num">至多低 1 个百分点<span className="lab-th-sub">含规则更高的</span></th>
              <th scope="col" className="num">最大回撤<span className="lab-th-sub">规则 / 一直持有，中位数</span></th>
            </tr>
          </thead>
          <tbody>
            {indices.periods.map(p => (
              <tr key={p.id}>
                <th scope="row" className="lab-sticky">{p.from} 至 {p.to}<span className="lab-rule">{p.note}（{p.source}）</span></th>
                <td className="num">{pct(p.ruleMed)}</td>
                <td className="num">{pct(p.holdMed)}</td>
                <td className="num">{p.higher} / {p.n}</td>
                <td className="num">{p.within1} / {p.n}</td>
                <td className="num">{pct(p.ruleDdMed)} / {pct(p.holdDdMed)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        这里用的是中证全收益指数（把分红也算进去的指数），包括沪深 300、中证 500、中证 1000、上证 50、中证红利和 10 个行业。四个时期里，{indices.count} 个指数的最大回撤全部是规则更浅（{indices.periods.map(p => `${p.shallower} / ${p.n}`).join('、')}）。「至多低 1 个百分点」是放宽一点的算法：规则年化比一直持有高，或者最多只低 1 个百分点，都算「没输多少」。
      </p>

      <h3 className="ss-h3">表二：ETF 近五年（{five.window[0]} 至 {five.window[1]}），按分组</h3>
      <TableWrap label="ETF 近五年按分组的规则与一直持有" className="lab-wrap">
        <table className="cs-table lab-table" data-testid="lab-etf-timing-periods-groups">
          <thead>
            <tr>
              <th scope="col" className="lab-sticky">分组</th>
              <th scope="col" className="num">只数</th>
              <th scope="col" className="num">规则年化<span className="lab-th-sub">中位数</span></th>
              <th scope="col" className="num">一直持有年化<span className="lab-th-sub">中位数</span></th>
              <th scope="col" className="num">规则更高<span className="lab-th-sub">几只</span></th>
              <th scope="col" className="num">最大回撤<span className="lab-th-sub">规则 / 一直持有，中位数</span></th>
              <th scope="col" className="num">在场时间<span className="lab-th-sub">中位数</span></th>
            </tr>
          </thead>
          <tbody>
            {five.groups.map(g => (
              <tr key={g.id}>
                <th scope="row" className="lab-sticky">{GROUPS[g.id].label}{GROUPS[g.id].note ? <span className="lab-rule">{GROUPS[g.id].note}</span> : null}</th>
                <td className="num">{g.n}</td>
                <td className="num">{pct(g.ruleMed)}</td>
                <td className="num">{pct(g.holdMed)}</td>
                <td className="num">{g.higher} / {g.n}</td>
                <td className="num">{pct(g.ruleDdMed)} / {pct(g.holdDdMed)}</td>
                <td className="num">{fmtPct(g.inMarketMed, 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        「在场时间」是持有 ETF 的交易日占全部交易日的比例，{fmtPct(grp.all.inMarketMed, 0)} 就是四天里大约只有一天持有。「Train」是本站的「Train 策略」页，上面有按这条规则回测后挑出来的两份「择时优选」名单和一份观察池；「没选的」是三份名单都没进的 ETF。{grp.all.n} 只里有 {late} 只上市较晚，到 {five.window[0]} 还没满 120 个交易日，就从它上市后第 121 个交易日算起；算下来不足一年的不计。
      </p>

      <h3 className="ss-h3">表三：A 股类 ETF，分时段</h3>
      <TableWrap label="A 股类 ETF 分时段的规则与一直持有" className="lab-wrap">
        <table className="cs-table lab-table" data-testid="lab-etf-timing-periods-segments">
          <thead>
            <tr>
              <th scope="col" className="lab-sticky">时段<span className="lab-th-sub">行情</span></th>
              <th scope="col" className="num">只数</th>
              <th scope="col" className="num">规则<span className="lab-th-sub">中位数</span></th>
              <th scope="col" className="num">一直持有<span className="lab-th-sub">中位数</span></th>
              <th scope="col" className="num">这一行是</th>
              <th scope="col" className="num">规则更高<span className="lab-th-sub">几只</span></th>
              <th scope="col" className="num">最大回撤<span className="lab-th-sub">规则 / 一直持有，中位数</span></th>
            </tr>
          </thead>
          <tbody>
            {etfs.periods.map(p => (
              <tr key={p.label}>
                <th scope="row" className="lab-sticky">{p.label}<span className="lab-rule">{p.from} 至 {p.to}</span></th>
                <td className="num">{p.n}</td>
                <td className="num">{pct(p.ruleMed)}</td>
                <td className="num">{pct(p.holdMed)}</td>
                <td className="num">{p.unit === 'total' ? '区间总收益' : '年化'}</td>
                <td className="num">{p.higher} / {p.n}</td>
                <td className="num">{pct(p.ruleDdMed)} / {pct(p.holdDdMed)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        注意两点。第一，不足一年的时段（「急跌」那一行）报的是这一段从头到尾的总收益，不是年化，不能和其他行的年化直接比。第二，各行的只数不一样，因为只算在该时段开始前已经上市满 120 个交易日的 ETF：2019 年初符合条件的只有 {bull.n} 只，到 2026 年有 {seg['急跌'].n} 只。最后两行在各自区间起点固定 ETF 名单，再用整段净值计算。
      </p>

      <details className="lab-crypto-appendix" data-testid="lab-etf-timing-periods-detail-indices">
        <summary>逐个指数的明细（{indices.rows.length} 个指数 × 四个时期）</summary>
        <p className="ss-p">每格第一行是年化收益「规则 / 一直持有」，第二行是最大回撤「规则 / 一直持有」。按 2011–2026 年合计那一段「规则年化减一直持有年化」从高到低排列。</p>
        <TableWrap label="逐个指数四个时期的年化与最大回撤" className="lab-wrap">
          <table className="cs-table lab-table" data-testid="lab-etf-timing-periods-index-rows">
            <thead>
              <tr>
                <th scope="col" className="lab-sticky">指数</th>
                {indices.periods.map(p => <th key={p.id} scope="col" className="num">{years(p.id)}<span className="lab-th-sub">规则 / 一直持有</span></th>)}
              </tr>
            </thead>
            <tbody>
              {indices.rows.map(row => (
                <tr key={row.code}>
                  <th scope="row" className="lab-sticky">{row.name}</th>
                  {indices.periods.map(p => {
                    const c = (row.periods as Record<string, Cell>)[p.id]
                    return <td key={p.id} className="num">{pct(c.rule)} / {pct(c.hold)}<span className="lab-th-sub">回撤 {pct(c.ruleDd)} / {pct(c.holdDd)}</span></td>
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </details>
      <details className="lab-crypto-appendix" data-testid="lab-etf-timing-periods-detail-etfs">
        <summary>逐只 ETF 的明细（近五年，{five.rows.length} 只）</summary>
        <p className="ss-p">按「规则年化减一直持有年化」从高到低排列；这个差的单位是百分点，+10.0 表示规则每年多 10 个百分点。名称下面写了它在 Train 的哪一组；上市不满五年的另外注明从哪一天算起。</p>
        <TableWrap label="逐只 ETF 近五年的年化、最大回撤与在场时间" className="lab-wrap">
          <table className="cs-table lab-table" data-testid="lab-etf-timing-periods-etf-rows">
            <thead>
              <tr>
                <th scope="col" className="lab-sticky">ETF<span className="lab-th-sub">代码 · Train 分组</span></th>
                <th scope="col" className="num">规则年化</th>
                <th scope="col" className="num">一直持有年化</th>
                <th scope="col" className="num">规则 − 持有<span className="lab-th-sub">百分点</span></th>
                <th scope="col" className="num">最大回撤<span className="lab-th-sub">规则 / 一直持有</span></th>
                <th scope="col" className="num">在场时间</th>
              </tr>
            </thead>
            <tbody>
              {five.rows.map(x => (
                <tr key={x.code}>
                  <th scope="row" className="lab-sticky">
                    {x.name}
                    <span className="lab-rule">{x.code} · {ROW_GROUP[x.group]}{x.code === '517520' ? ' · 沪深港黄金产业股票' : x.nonA ? ' · 海外、港股相关、商品' : ''}{x.from > five.window[0] ? ` · ${x.from} 起算` : ''}</span>
                  </th>
                  <td className="num">{pct(x.rule)}</td>
                  <td className="num">{pct(x.hold)}</td>
                  <td className="num">{pp(x.rule - x.hold)}</td>
                  <td className="num">{pct(x.ruleDd)} / {pct(x.holdDd)}</td>
                  <td className="num">{fmtPct(x.inMarket, 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </details>

      <h3 className="ss-h3">怎么读</h3>
      <ul className="ss-list" data-testid="lab-etf-timing-periods-read">
        <li><strong>起点很重要。</strong>同样是 A 股类 ETF：从 2021 年底的高点起算，近五年规则年化中位数 {pct(last5.ruleMed)}，一直持有是 {pct(last5.holdMed)}，{last5.n} 只里 {last5.higher} 只规则更高；从 2019 年初的低点起算，规则 {pct(since2019.ruleMed)}，一直持有 {pct(since2019.holdMed)}，{since2019.n} 只里只有 {since2019.higher} 只更高。2021 年底起算先经历了近三年的下跌。两段纳入的 ETF 也不同，表里的差距同时反映起点和样本变化。</li>
        <li><strong>规则平均只有四分之一的时间在场。</strong>近五年 ETF 的在场时间中位数是 {fmtPct(grp.all.inMarketMed, 0)}，其余时间空仓拿现金（回测里现金不算利息）。所以这轮单边上涨里它明显少赚（2019–2021 年牛市：规则 {pct(bull.ruleMed)}，一直持有 {pct(bull.holdMed)}），行情下跌时它也少亏（2021–2024 年慢熊：规则 {pct(bear.ruleMed)}，一直持有 {pct(bear.holdMed)}）。回撤更浅有很大一部分也来自多数时间空仓，不等于每次都躲得准——这是 2005–2010 年那次确认检验（L-056）已经指出的。</li>
        <li><strong>Train 优选组在这次回测里也更亮眼。</strong>两份「择时优选」名单的规则年化中位数是 {pct(grp.hs.ruleMed)} 和 {pct(grp.cyb.ruleMed)}，没选的 {grp.none.n} 只是 {pct(grp.none.ruleMed)}——名单是看着回测成绩挑出来的，数字自然更高。不过没选的 {grp.none.n} 只里也有 {grp.none.higher} 只（三分之二）规则比一直持有更高，所以近五年的好成绩不全是挑出来的。</li>
        <li><strong>赢在 A 股的成长、周期、中小盘。</strong>{grp.aShare.n} 只 A 股类 ETF 里 {grp.aShare.higher} 只规则更高；指数里从 2011 年算起规则领先最多的是{top}，落后最多的是{bottom}。海外、港股相关、商品组的年化中位数略低于持有（{grp.nonA.n} 只里 {grp.nonA.higher} 只更高，规则 {pct(grp.nonA.ruleMed)}，一直持有 {pct(grp.nonA.holdMed)}）。{lowvol ? `红利低波这类本身就稳的品种，用规则反而少赚（${lowvol.name}：规则 ${pct(lowvol.rule)}，一直持有 ${pct(lowvol.hold)}）。` : null}</li>
        <li><strong>证据的分量。</strong>这条规则是 2026 年 11 月看着近几年行情定下来的，所以 2019 年以后的数字都不算检验。规则没见过的只有两段：2011–2018 年（{per['2011-2018'].n} 个指数里 {per['2011-2018'].higher} 个规则更高）与 2005–2010 年（{per['2005-2010'].n} 个里 {per['2005-2010'].higher} 个）。一段更好、一段更差，所以收益上下不了结论；两段里回撤都是规则更浅。</li>
      </ul>

      <h3 className="ss-h3">局限</h3>
      <ul className="ss-list" data-testid="lab-etf-timing-periods-limits">
        <li><strong>2026-11-30 更正（L-095）。</strong>东财前复权是减法复权，按分红比例复权后近五年规则年化中位约低 1 个百分点（8.7% → 7.7%），持有与回撤不变，「规则更高」64 → 63 只；结论不变。</li>
        <li><strong>先算后登记。</strong>ETF 部分的数字是 2026-11-29 先算出来、再登记的，没有像正式检验那样事先写好判定标准；分段的日子（2021-11-29、2024-09-23、2026-06-30）是看着行情定的，只为说明这五年是「跌—涨—跌」。</li>
        <li><strong>ETF 历史短，彼此又很像。</strong>多数 ETF 2019 年以后才上市，2019 年以前有数据的只有十来只；A 股 ETF 常常一起涨跌，{etfs.count} 只远不等于 {etfs.count} 份独立的证据。</li>
        <li><strong>指数和 ETF 两部分算法不同，不能逐个数字相比。</strong>指数以次日收盘价买入，择时用中证红利指数。ETF 以次日开盘价买入，择时用红利 ETF（510880）。死叉当天收盘卖出，当天刚买入则顺延到次日。</li>
        <li><strong>回测略偏乐观。</strong>「死叉当天收盘卖」要在收盘前就判断出死叉；买卖成本按单边 0.1% 算，对成交不活跃的小 ETF 可能不够。</li>
        <li><strong>数字会有小变动。</strong>ETF 用的是东方财富的前复权价格（把分红折算进去的价格），以后每次分红都会让历史价格跟着调整，重新取数后数字会略有不同；研究目录里保存了取数当时的快照。</li>
      </ul>

      <h3 className="ss-h3">数据来源</h3>
      <ul className="ss-list" data-testid="lab-etf-timing-periods-sources">
        <li>ETF：东方财富前复权日线，共 84 只，截至 {five.window[1]}；其中 3 只是择时基准（沪深300ETF、红利ETF、创业板ETF），不进表，其余 {etfs.count} 只进表。规则的计算程序和每天影子运行（按规则记账、不真买卖）用的是同一份。</li>
        <li>指数：{indices.count} 个中证全收益指数，直接引用 L-056（2005–2010 年）与 L-004（2011 年起，到 {whole.to}）已有的结果，这次没有重算。</li>
        <li>Train 分组：取自「Train 策略」页的沪深300择时优选、创业板择时优选和观察池三份名单。</li>
      </ul>

      <h3 className="ss-h3">处理</h3>
      <ul className="ss-list">
        <li>只描述，不判定，不改变已有结论：L-004 仍是「部分通过」，L-056 的预注册等级仍是「部分确认」（页面归不通过）。</li>
        <li>不改仓位规则，不输出买卖指令。</li>
        <li>ETF 择时影子运行照常，2027-05 中期复核。</li>
        <li>历史统计，不构成买卖建议。</li>
      </ul>
      <p className="ss-p lab-rule">登记簿 {data.id} · 脚本、输入快照与结果在 docs/research/etf-timing-periods-2026-11-29/。</p>
    </article>
  )
}
