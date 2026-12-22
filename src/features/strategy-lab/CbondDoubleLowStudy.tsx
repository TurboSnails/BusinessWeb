import React from 'react'
import { TableWrap } from '../../components/ui'
import data from './data/cbond-double-low.json'
import { siteFileUrl } from '../../utils/dataJson'
import CbondForwardRecord from './CbondForwardRecord'
import RecheckNote from './RecheckNote'

/** L-093 A 股可转债「双低」轮动（进攻型，对照中证转债）。数字来自 docs/research/cbond-double-low-2026-11-30/results.json（export_ui.py 导出，第二实现一致） */

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const { C1, C2, EW, H, H300 } = data.main
const GATE_IDS = ['O1', 'O2', 'O3', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6'] as const
const gateRow = (cand: 'C1' | 'C2', id: string) => data.gates[cand].rows.find(r => r.id === id)!
const rep = data.report

interface MainStat { cagr: number; mdd: number; sharpe: number; ddPeak: string; ddTrough: string; firstHalf: number; secondHalf: number; turnover?: number }

const MAIN_ROWS: Array<{ key: string; label: string; s: MainStat }> = [
  { key: 'C1', label: 'C1 双低原样：价格 + 溢价率最低的 20 只，每月换', s: C1 },
  { key: 'C2', label: 'C2 双低 + 风险过滤：先剔除价格低于 90 元、正股低于 2 元的', s: C2 },
  { key: 'EW', label: '参考：全部转债等权（同样每月调、同样扣成本）', s: EW },
  { key: 'H', label: '对照：持有中证转债指数', s: H },
  { key: 'H300', label: '参考：持有沪深 300（含分红）', s: H300 },
]

export default function CbondDoubleLowStudy(): JSX.Element {
  return (
    <article className="ss-section lab-study" id="lab-cbond-double-low" aria-labelledby="lab-cbond-double-low-title" data-testid="lab-cbond-double-low">
      <p className="lab-status">
        {data.date} · {data.study} · 预注册 {data.prereg} · C1、C2 都是「{data.gates.C1.verdict}」——按门槛不算通过，未过 {data.gates.C1.failed.join('、')} · 不改任何仓位规则
      </p>
      <h3 id="lab-cbond-double-low-title">可转债「双低」轮动：挑又便宜、溢价又低的转债，能不能明显跑赢转债指数？</h3>
      <RecheckNote id="L-093" />
      <p className="ss-p"><a href={siteFileUrl("invest/cbond-double-low-guide")}>查看可转债双低操作指南</a></p>

      <div className="ss-cover lab-answer" data-testid="lab-cbond-double-low-answer">
        <p className="ss-cover__summary">
          <strong>多赚很明显，但有一段回撤比指数深太多，按事先写定的门槛只算「部分成立」，不算通过。</strong>
          {data.window.start} 至 {data.window.end}，把已经退市、强赎、到期、违约的转债都算进去，扣成本、晚一天成交：
          双低原样年化 {pct(C1.cagr)}、最大回撤 {pct(C1.mdd)}；加风险过滤 {pct(C2.cagr)} / {pct(C2.mdd)}；持有中证转债指数 {pct(H.cagr)} / {pct(H.mdd)}。
          多赚、回撤差不多、夏普更高三条都过了，换成本、晚一个月、去掉最好一年、和随机挑债比也都过；
          只有前半段（2018–2022 年中）的回撤比指数深 {Math.abs(rep.r1.C1.half1[1]).toFixed(1)} / {Math.abs(rep.r1.C2.half1[1]).toFixed(1)} 个百分点，超过允许的 6 个。
        </p>
      </div>

      <p className="ss-p">
        <strong>为什么测</strong>：「双低」是集思录上最流行的转债策略——每月买「价格 + 转股溢价率」最低的一篮子转债：价格低有债底托着，溢价率低又能跟着正股涨。
        社区和券商的回测大多只用还在交易的转债（漏掉退市、违约的）、当天收盘既排序又成交、不算冲击成本，而且多停在 2021 年转债牛市；2022 年起又有交易新规、第一批违约、退市新规恐慌。
        <strong>怎么测</strong>：东方财富数据中心保留了全部 1,068 只转债（含已摘牌和退债）的逐日价格与溢价率，用新浪行情抽 60 只核对、和站内同花顺快照核对都一致。
        月末排序、下一个交易日收盘成交，单边成本 0.15%；违约转债按退市后退债的第一笔成交价计亏损（例如搜特从 18 元记到 3.4 元）。
        对照是中证转债指数，两个写法事先都按「进攻型」判：年化至少多 2 个百分点，最大回撤不能深 3 个百分点以上。
      </p>

      <h4 className="ss-h3">两个确认候选</h4>
      <TableWrap label="确认候选与中证转债对比">
        <table className="cs-table" data-testid="lab-cbond-double-low-main">
          <thead>
            <tr>
              <th scope="col">写法（{data.window.start} 至 {data.window.end}）</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">夏普</th>
              <th scope="col" className="num">2018–2022 年中</th>
              <th scope="col" className="num">2022 年中至今</th>
            </tr>
          </thead>
          <tbody>
            {MAIN_ROWS.map(r => (
              <tr key={r.key}>
                <th scope="row">{r.label}</th>
                <td className="num">{pct(r.s.cagr)}</td>
                <td className="num">{pct(r.s.mdd)}（{r.s.ddPeak.slice(0, 7)} → {r.s.ddTrough.slice(0, 7)}）</td>
                <td className="num">{r.s.sharpe.toFixed(2)}</td>
                <td className="num">{pct(r.s.firstHalf)}</td>
                <td className="num">{pct(r.s.secondHalf)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        读法：双低原样每年比指数多约 {(C1.cagr - H.cagr).toFixed(1)} 个百分点，2022 年下半年交易新规之后仍多约 {(C1.secondHalf - H.secondHalf).toFixed(1)} 个百分点。
        「全部转债等权」已经比指数高 {(EW.cagr - H.cagr).toFixed(1)} 个百分点（指数按规模加权、大银行转债权重大），双低在此之上又多 {(C1.cagr - EW.cagr).toFixed(1)} 个百分点。
        相对股票回撤浅约 19 个百分点，但指数和等权组合也一样浅——那是转债有债底，不是双低的功劳。
      </p>

      <TableWrap label="逐条门槛">
        <table className="cs-table" data-testid="lab-cbond-double-low-gates">
          <thead>
            <tr>
              <th scope="col">门槛</th>
              <th scope="col">C1 双低原样</th>
              <th scope="col">C2 双低 + 风险过滤</th>
            </tr>
          </thead>
          <tbody>
            {GATE_IDS.map(id => {
              const a = gateRow('C1', id)
              const b = gateRow('C2', id)
              return (
                <tr key={id}>
                  <th scope="row">{a.label}</th>
                  <td>{`${a.pass ? '过' : '不过'}：${a.text}`}</td>
                  <td>{`${b.pass ? '过' : '不过'}：${b.text}`}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li>
          <strong>没过的那一条</strong>：2020 年 11 月永煤违约之后，2021 年 1 月低价、小规模转债集中踩踏，双低组合恰好持有这类债，三个多月跌了约两成；
          中证转债以大盘债为主，那时几乎没跌。这就是双低最真实的风险——便宜的债会在指数不跌时单独出事。
        </li>
        <li>
          <strong>回撤「差不多」有一半靠运气</strong>：全期回撤能和指数打平，部分原因是指数自己在 2026 年 1–11 月跌了 {pct(H.mdd)}；双低自己最深的一次是 2022-02 至 2024-06 的 {pct(C1.mdd)}。只算到 2025 年底，指数最深只跌了 {pct(rep.to2025.H.mdd)}，双低是 {pct(rep.to2025.C1.mdd)}，深 {(rep.to2025.H.mdd - rep.to2025.C1.mdd).toFixed(1)} 个百分点，「差不多」那一条就过不了。
        </li>
        <li>
          <strong>挑债确实有用</strong>：每月从同一批转债里随机挑 20 只、扣同样成本，1,000 次的年化中位数只有 {pct(rep.placebo.C1.median)}，双低比 99% 以上的随机组合都好；
          随机组合换手更多、成本更高，不算成本再比一次，双低仍好过 99%（{pct(rep.placeboNoCost.C1.cand)} 对中位 {pct(rep.placeboNoCost.C1.median)}）。
        </li>
        <li>
          <strong>信号衰减很快</strong>：名单晚用一个月，年化从 {pct(C1.cagr)} 掉到 {pct(rep.lag.C1.cagr)}；当天收盘成交（社区回测的常见做法）则是 {pct(rep.sameDay.C1.cagr)}。超额大半在排序后的第一个月兑现。
        </li>
      </ul>

      <h4 className="ss-h3">几段关键行情</h4>
      <TableWrap label="关键行情逐段">
        <table className="cs-table" data-testid="lab-cbond-double-low-segments">
          <thead>
            <tr>
              <th scope="col">时段</th>
              <th scope="col" className="num">双低原样</th>
              <th scope="col" className="num">加风险过滤</th>
              <th scope="col" className="num">全部等权</th>
              <th scope="col" className="num">中证转债</th>
              <th scope="col" className="num">沪深 300</th>
            </tr>
          </thead>
          <tbody>
            {data.segments.map(s => (
              <tr key={s.label}>
                <th scope="row">{s.label}（{s.start} 至 {s.end}）</th>
                <td className="num">{pct(s.C1)}</td>
                <td className="num">{pct(s.C2)}</td>
                <td className="num">{pct(s.EW)}</td>
                <td className="num">{pct(s.H)}</td>
                <td className="num">{pct(s.H300)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li>2018 年熊市和 2024 年初小盘踩踏，双低都比指数多跌（踩踏时只比全部等权少跌一半）；2022 年新规 + 熊市里反而少跌。</li>
        <li>2024 年退市新规恐慌期间双低段内也更深，但 9 月下旬低价券反弹更猛，2024 年全年 {pct(data.years.find(y => y.year === 2024)!.C1)}，指数 {pct(data.years.find(y => y.year === 2024)!.H)}——便宜是因为有风险，这是同一件事的两面。</li>
        <li data-testid="lab-cbond-double-low-recent">最近：2023 年起累计 {pct(data.segments[5].C1)}，指数 {pct(data.segments[5].H)}；但 2026 年至今双低 {pct(data.years.find(y => y.year === 2026)!.C1)}，和指数 {pct(data.years.find(y => y.year === 2026)!.H)} 差不多，转债整体还在下跌中。</li>
      </ul>

      <h4 className="ss-h3">风险过滤有没有用</h4>
      <ul className="ss-list" data-testid="lab-cbond-double-low-report">
        <li>
          双低原样持有过 {rep.creditHits.C1.bonds.length} 只后来出事的转债（{rep.creditHits.C1.bonds.join('、')}），合计 {rep.creditHits.C1.months} 个「只·月」，对累计净值的拖累约 {pct(rep.creditHits.C1.logContrib)}；
          20 只等权分散，加上这些债大多在出事前就因排名变化被换掉，损失可见但不大。
        </li>
        <li>过滤把踩雷拖累降到 {pct(rep.creditHits.C2.logContrib)}，但也挡掉了 2024 年 9 月后反弹最猛的低价券，年化少 {(C1.cagr - C2.cagr).toFixed(1)} 个百分点、回撤没有更浅。在这段历史里，过滤不比原样好。</li>
        <li>数据核对：用同一份数据按规模加权自建的全市场组合年化 {pct(rep.selfCapW.coupon.cagr)}，官网中证转债 {pct(H.cagr)}，每日涨跌相关 {rep.selfCapW.coupon.corr}——数据没有因漏掉退市券而偏高。</li>
      </ul>

      <h4 className="ss-h3">探索：{data.explore.length} 种写法（只作参考，不能据此采用）</h4>
      <TableWrap label="探索网格">
        <table className="cs-table" data-testid="lab-cbond-double-low-explore">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">夏普</th>
              <th scope="col" className="num">2022 年起年化</th>
            </tr>
          </thead>
          <tbody>
            {data.explore.map(r => (
              <tr key={r.key}>
                <th scope="row">{r.label}</th>
                <td className="num">{pct(r.cagr)}</td>
                <td className="num">{pct(r.mdd)}</td>
                <td className="num">{r.sharpe.toFixed(2)}</td>
                <td className="num">{pct(r.from2022)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li>只买 10 只回撤深到 −35% 以上，30–50 只更稳；过滤的代价主要来自「价格不低于 90 元」，「正股不低于 2 元」单独用几乎不损收益。</li>
        <li>更看重溢价率、按全市场双低水平择时这两格看起来最好，但都是 {data.explore.length} 格里挑出来的，要用只能另立预注册、只看以后的数据。</li>
      </ul>

      <h4 className="ss-h3">结论与局限</h4>
      <ul className="ss-list">
        <li><strong>不改任何规则</strong>。可转债不在综合策略范围内；若想实际使用，下一步是前推记录（由你决定），而且要接受「指数不跌时单独踩踏」的风险。</li>
        <li><strong>样本只有 9 年、一个完整周期</strong>，超额集中在 2019–2021 年和 2024 年 9 月之后；双低 2017–2018 年就在社区流行，这段对规则本身不是样本外。相对指数的统计强度（t 约 2.4）仍低于多重检验建议的 3。</li>
        <li><strong>成本可能被低估</strong>：单边 0.15% 是写死的，踩踏时低价小券的买卖价差远大于平时；成本翻倍仍过，但没有逐只成交额，算不了能装多少钱。</li>
        <li>评级是事后数据不能用，过滤只能用价格代替；停牌期间按旧价记账；违约债按退债首笔成交记损失，没算后续回收。</li>
      </ul>
      <p className="ss-p">
        预注册、文献、诊断、逐条门槛和探索明细见 docs/research/cbond-double-low-2026-11-30/（LITERATURE、IDEAS、SPEC、CLARIFY-1、RESULTS、INTEGRATION）。第二实现不用主实现的代码，独立重算 {data.replication.items} 个判定数字，与主实现一致（最大差 {data.replication.maxDiff}）。
        数据：东方财富数据中心（转债逐日价格与溢价率、中证转债）；中证指数公司（中证转债、沪深 300 全收益）；新浪财经（核对）；全国银行间同业拆借中心 Shibor（经 AkShare）。
      </p>

      <h4 className="ss-h3" id="lab-cbond-forward-title">C1 前推记录（2026-11-30 起）</h4>
      <p className="ss-p">
        按你的决定，把双低原样放到以后的新数据上记录，看它在没见过的行情里是否还有效：每月最后一个交易日收盘后，用东方财富数据中心当天的转债价格和溢价率排出 20 只，
        名单必须在下一个交易日收盘成交前写下，过了时限就记为漏记、这个月不调仓，不事后补；之后每天记账，对照中证转债。
        为了不用到「事后才知道」的信息，「快到最后交易日的不买」改成看已经公告的到期日、强赎登记日和摘牌日。
        判定写在记录开始之前，门槛与上面相同：年化至少多 2 个百分点、最大回撤不深 3 个百分点以上、夏普不低于指数。满 3 年判一次，三条都过算「前推确认」，没跑赢指数算「前推不成立」，其余满 5 年再判。
        事先要说清楚：用同样的规则回放历史，从每个月末起算满 3 年，71 次里只有 8 次三条都过，大多数卡在回撤比指数深——所以最可能的结局是「多赚了、但回撤不达标」。不改任何仓位规则。
      </p>
      <CbondForwardRecord />
    </article>
  )
}
