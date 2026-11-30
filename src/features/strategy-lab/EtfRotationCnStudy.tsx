import React from 'react'
import { TableWrap } from '../../components/ui'
import data from './data/etf-rotation-cn.json'

/** L-092 国内社区「ETF 动量轮动」复核（两个进攻型候选）。数字来自 docs/research/etf-rotation-cn-2026-11-30/results.json（export_ui.py 导出，第二实现一致） */

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const gap = (a: number, b: number): string => Math.abs(a - b).toFixed(2)
const { C1, C2, H, EW5, F, M_C1: M1 } = data.main
const GATE_IDS = ['O1', 'O2', 'O3', 'O4', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6'] as const
const gateRow = (cand: 'C1' | 'C2', id: string) => data.gates[cand].rows.find(r => r.id === id)!
const rep = data.report
const n1 = data.gates.C1.nums
const seg = (key: string) => data.segments.find(s => s.key === key)!
const s2015 = seg('since2015')
const s2020 = seg('since2020')
const s2023 = seg('since2023')
const ex = (key: string) => data.explore.find(r => r.key === key)!
const prem2026 = rep.premium.byYear.find(y => y.year === '2026')!
const ASSET_NAMES = ['沪深 300', '创业板（2011 年中前为中证 500）', '纳指 100', '黄金', '国债']

interface Stat { cagr: number; mdd: number; sharpe: number; switchesPerYear?: number }

const MAIN_ROWS: Array<{ key: string; label: string; s: Stat }> = [
  { key: 'C1', label: 'C1 社区原样：25 日走势斜率 × 平滑度，每天挑最强一只', s: C1 },
  { key: 'C2', label: 'C2 文献版：过去 12 个月（跳过最近 1 个月）最强一只，每月一换', s: C2 },
  { key: 'EW5', label: '对照：五只各 20%，每月调回', s: EW5 },
  { key: 'M1', label: '对照：按 C1 的平均持有比例一直静态配置', s: M1 },
  { key: 'F', label: `对照：朋友 ETF 择时（沪深 300，平均仓位 ${F.exposure.toFixed(0)}%）`, s: F },
  { key: 'H', label: '持有沪深 300 全收益', s: H },
]

export default function EtfRotationCnStudy(): JSX.Element {
  return (
    <article className="ss-section lab-study" id="lab-etf-rotation-cn" aria-labelledby="lab-etf-rotation-cn-title" data-testid="lab-etf-rotation-cn">
      <p className="lab-status">
        {data.date} · {data.study} · 预注册 {data.prereg} · C1 {data.gates.C1.verdict}、C2 {data.gates.C2.verdict} · 不改任何仓位规则
      </p>
      <h3 id="lab-etf-rotation-cn-title">社区最火的「ETF 动量轮动」：每天挑最强的一只 ETF，真的能大幅跑赢沪深 300 吗？</h3>

      <div className="ss-cover lab-answer" data-testid="lab-etf-rotation-cn-answer">
        <p className="ss-cover__summary">
          <strong>在历史上，社区原样写法确实大幅跑赢，而且挑不出毛病；但这些数据都被看过，最近几年的领先在缩小，纳指 ETF 的溢价又是新风险。</strong>
          {data.window.start} 至 {data.window.end}，在沪深 300、创业板、纳指、黄金四只里每天挑 25 日走势最强的一只（都转弱就持国债），
          年化 {pct(C1.cagr)}、最大回撤 {pct(C1.mdd)}；一直持有沪深 300 是 {pct(H.cagr)} / {pct(H.mdd)}，五只等权是 {pct(EW5.cagr)} / {pct(EW5.mdd)}。
          事先写定的十道门槛全过，判「历史未证伪」——这是站内 A 股第一次有进攻型写法过关，但它<strong>不是样本外确认</strong>。
          文献更站得住的 12 个月写法 C2 年化 {pct(C2.cagr)}，但随机挪动换仓时点也能做到差不多，判「部分成立」。
        </p>
      </div>

      <p className="ss-p">
        <strong>为什么测</strong>：聚宽、雪球、GitHub 上有大量「ETF 动量轮动」的公开代码，宣传「10 年 13–26 倍」。我们收集了 10 个版本：几乎都没算滑点、没算纳指 ETF 的溢价，资产池是事后挑的（纳指、黄金正好是过去十年最强的），回看天数也是试出来的。
        学术上，跨资产动量有证据，但用的是 12 个月；A 股个股还以短期反转著称，20–25 日动量本来被看作风险。
        <strong>怎么测</strong>：用指数把历史拉长到 2006 年（创业板指 2010 年才有，之前用中证 500 代替）；纳指只用北京时间收盘前已知的美国前一天收盘；第 t 天收盘出信号、第 t+1 天收盘才换；每次换仓扣 0.2%，另扣 ETF 管理费。
        对照除了持有沪深 300，还有「五只等权」和「按同样比例静态持有」，用来排除「好处只是分散、只是多拿了纳指和黄金」。预注册在算任何收益之前提交。
      </p>

      <h4 className="ss-h3">主要结果（{data.window.start} 至 {data.window.end}）</h4>
      <TableWrap label="确认候选与对照">
        <table className="cs-table" data-testid="lab-etf-rotation-cn-main">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">夏普</th>
              <th scope="col" className="num">每年换仓</th>
            </tr>
          </thead>
          <tbody>
            {MAIN_ROWS.map(r => (
              <tr key={r.key}>
                <th scope="row">{r.label}</th>
                <td className="num">{pct(r.s.cagr)}</td>
                <td className="num">{pct(r.s.mdd)}</td>
                <td className="num">{r.s.sharpe.toFixed(2)}</td>
                <td className="num">{r.s.switchesPerYear === undefined ? '—' : `${r.s.switchesPerYear.toFixed(1)} 次`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p" data-testid="lab-etf-rotation-cn-share">
        C1 的时间分配：{C1.timeShare.map((v, i) => `${ASSET_NAMES[i]} ${v.toFixed(0)}%`).join('、')}。
        按这个比例一直静态持有只有 {pct(M1.cagr)}，随机挪动换仓时点后年化中位数只有 {pct(n1.placeboMedian)}——
        也就是说，C1 多出来的收益主要来自「什么时候拿什么」，不是来自资产池本身。最大回撤出现在 2008 年 3 月至 2010 年 7 月（持有沪深 300 同期跌了七成）。
      </p>

      <TableWrap label="逐条门槛">
        <table className="cs-table" data-testid="lab-etf-rotation-cn-gates">
          <thead>
            <tr>
              <th scope="col">门槛（进攻型）</th>
              <th scope="col">C1 社区原样</th>
              <th scope="col">C2 文献版</th>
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

      <h4 className="ss-h3">最近是否还有效</h4>
      <TableWrap label="分段表现">
        <table className="cs-table" data-testid="lab-etf-rotation-cn-segments">
          <thead>
            <tr>
              <th scope="col">时段</th>
              <th scope="col" className="num">C1 年化 / 回撤</th>
              <th scope="col" className="num">C2 年化 / 回撤</th>
              <th scope="col" className="num">五只等权</th>
              <th scope="col" className="num">持有沪深 300</th>
            </tr>
          </thead>
          <tbody>
            {data.segments.map(s => (
              <tr key={s.key}>
                <th scope="row">{s.label}</th>
                <td className="num">{pct(s.C1.cagr)} / {pct(s.C1.mdd)}</td>
                <td className="num">{pct(s.C2.cagr)} / {pct(s.C2.mdd)}</td>
                <td className="num">{pct(s.EW5.cagr)} / {pct(s.EW5.mdd)}</td>
                <td className="num">{pct(s.H.cagr)} / {pct(s.H.mdd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p" data-testid="lab-etf-rotation-cn-recent">
        2015 年起 C1 年化 {pct(s2015.C1.cagr)}，持有 {pct(s2015.H.cagr)}；2020 年起 {pct(s2020.C1.cagr)} 对 {pct(s2020.H.cagr)}；
        2023 年起 {pct(s2023.C1.cagr)} 对 {pct(s2023.H.cagr)}，但对五只等权（{pct(s2023.EW5.cagr)}）只多 {gap(s2023.C1.cagr, s2023.EW5.cagr)} 个百分点，领先在缩小。
        逐年看 C1 在 {data.yearly.length} 个年份里只有 {data.yearly.filter(y => y.C1 < 0).length} 年亏钱，今年（截至 11 月 27 日）{pct(data.yearly[data.yearly.length - 1].C1)}。
      </p>

      <h4 className="ss-h3">真能照着做吗：执行问题</h4>
      <ul className="ss-list" data-testid="lab-etf-rotation-cn-report">
        <li>
          <strong>换成真实 ETF 价格</strong>（2013-09 起，510300、159915、513100、518880、511010）：C1 年化 {pct(rep.etf.C1a.cagr)}、回撤 {pct(rep.etf.C1a.mdd)}；连信号也用 ETF 自己的价格算是 {pct(rep.etf.C1b.cagr)} / {pct(rep.etf.C1b.mdd)}；
          同期持有沪深 300 ETF {pct(rep.etf.hold510300.cagr)} / {pct(rep.etf.hold510300.mdd)}。指数代理没有把结果吹大。
        </li>
        <li data-testid="lab-etf-rotation-cn-premium">
          <strong>纳指 ETF 溢价与额度</strong>：513100 因 QDII 额度用完，2025 年 {rep.premium.suspendedDays['2025']} 个交易日、2026 年 {rep.premium.suspendedDays['2026']} 个交易日暂停申购，
          2026 年平均溢价 {pct(prem2026.mean)}、最高 {pct(prem2026.max)}。C1 持有纳指的日子里 {pct(rep.premium.C1.gt5)} 溢价超过 5%。
          2013 年以来 C1 持有纳指期间二级市场累计涨 {pct(rep.premium.C1.market)}，基金净值只涨 {pct(rep.premium.C1.nav)}——真实 ETF 版本有一部分收益来自溢价扩大，这不会一直重复，溢价回落时还会反噬。
        </li>
        <li><strong>时差</strong>：纳指收盘在北京时间凌晨，A 股收盘时只能看到美国前一天；回测已按此对齐。再晚一天换仓年化 {pct(n1.r2Cagr)}，按 14:50 下单近似当天收盘成交是 {pct(rep.closeT.C1.cagr)}。</li>
        <li><strong>换手</strong>：C1 每年换仓约 {C1.switchesPerYear?.toFixed(0)} 次，成本已按每次 0.2% 扣掉；成本翻倍仍有 {pct(n1.r5Cagr)}。单只全仓，年化波动约 24%，比持有沪深 300 还高。</li>
        <li>创业板位置全程用中证 500（不换创业板指）：C1 {pct(rep.alt500.C1.cagr)} / {pct(rep.alt500.C1.mdd)}，C2 {pct(rep.alt500.C2.cagr)} / {pct(rep.alt500.C2.mdd)}，五只等权 {pct(rep.alt500.EW5.cagr)}。</li>
      </ul>

      <h4 className="ss-h3">探索：{data.explore.length} 种写法（只作参考，不能据此采用）</h4>
      <TableWrap label="探索网格">
        <table className="cs-table" data-testid="lab-etf-rotation-cn-explore">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">夏普</th>
              <th scope="col" className="num">每年换仓</th>
            </tr>
          </thead>
          <tbody>
            {data.explore.map(r => (
              <tr key={r.key}>
                <th scope="row">{r.id} {r.label}</th>
                <td className="num">{pct(r.cagr)}</td>
                <td className="num">{pct(r.mdd)}</td>
                <td className="num">{r.sharpe.toFixed(2)}</td>
                <td className="num">{r.switchesPerYear?.toFixed(1)} 次</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list">
        <li>去掉纳指（{pct(ex('X5_no_ndx').cagr)}）、去掉黄金（{pct(ex('X5_no_gold').cagr)}）、只在沪深 300 与创业板之间二八轮动（{pct(ex('X9_er_ba').cagr)}）都仍远高于持有：好处不只来自事后挑中纳指和黄金，A 股指数自己的 1 个月左右趋势贡献很大。</li>
        <li>回看天数敏感：20 日 {pct(ex('X1_L20').cagr)}、60 日 {pct(ex('X1_L60').cagr)}、120 日 {pct(ex('X1_L120').cagr)}；简单涨幅 21 日 {pct(ex('X2_roc21').cagr)}、25 日 {pct(ex('X2_roc25').cagr)}。25 日斜率 × 平滑度不是最好的一格，但挑最好的一格就是数据挖掘。</li>
      </ul>

      <h4 className="ss-h3">结论与局限</h4>
      <ul className="ss-list">
        <li><strong>不改任何规则</strong>。C1 是「历史未证伪」：沪深 300、纳指、黄金、国债的历史都被站内其他研究看过，资产池又是社区事后挑的，所以历史数字只能说明「没被推翻」，不能当作未来收益。下一步若要采用，应先做前推记录（由你决定）。</li>
        <li><strong>和学术预期相反</strong>：文献支持 12 个月动量、担心 A 股短期反转，结果却是 25 日写法强、12 个月写法弱。可能的解释是 A 股指数层面（不是个股）在 2006–2025 年的大牛大熊里有很强的 1 个月趋势；这种市场结构会不会延续，历史回答不了。</li>
        <li><strong>纳指 ETF 的溢价</strong>是当下最大的执行风险：额度紧张时追高买入要多付 10–25%，回测（尤其指数代理版）没有这部分成本。</li>
        <li>与站内 L-034（美元计价跨国动量）、L-036（美国口径多资产趋势 + 动量）不同：这次是人民币计价、A 股投资者能买到的五只 ETF，并检验了社区的日度短回看写法。</li>
      </ul>
      <p className="ss-p">
        文献与 10 个社区版本、诊断、预注册、逐条门槛和探索明细见 docs/research/etf-rotation-cn-2026-11-30/（LITERATURE、IDEAS、SPEC、RESULTS、INTEGRATION）。第二实现不用主实现的代码，独立重算 {data.replication.items} 个判定数字，与主实现一致（最大差 {data.replication.maxDiff}）。
        数据：中证指数（沪深 300 / 中证 500 全收益、中证红利、货币基金指数）；东方财富（创业板R、上证国债指数、上金所 Au99.99、ETF 行情与 513100 净值）；Yahoo Finance（纳斯达克 100、QQQ 分红）；FRED（人民币汇率）。
      </p>
    </article>
  )
}
