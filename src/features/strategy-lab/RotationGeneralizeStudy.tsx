import React from 'react'
import { TableWrap } from '../../components/ui'
import data from './data/rotation-generalize.json'

/** L-099 L-092 动量轮动规则换池检验（两个进攻型候选 + 全部 4 只组合探索）。数字来自 docs/research/rotation-generalize-2026-11-30/results.json（export_ui.py 导出，第二实现一致） */

const pct = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const { C1, C2, x4, l092 } = data
const GATE_IDS = ['O1', 'O2', 'O3', 'O4', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6'] as const
const gate = (c: typeof C1, id: string) => c.gates.find(g => g.id === id)!
const seg = (c: typeof C1, key: string) => c.segments.find(s => s.key === key)!

interface Stat { cagr: number; mdd: number; sharpe?: number; switchesPerYear?: number }

const MAIN_ROWS: Array<{ key: string; label: string; s: Stat }> = [
  { key: 'C1', label: C1.label, s: C1.C },
  { key: 'C1H', label: '　对照：一直持有 SPY', s: C1.H },
  { key: 'C1EW', label: '　对照：五只各 20%，每月调回', s: C1.EW },
  { key: 'C2', label: C2.label, s: C2.C },
  { key: 'C2H', label: '　对照：一直持有沪深 300 全收益', s: C2.H },
  { key: 'C2EW', label: '　对照：四只各 25%，每月调回', s: C2.EW },
  { key: 'L092', label: '参照：L-092 原池（沪深 300 / 创业板 / 纳指 / 黄金）', s: l092 },
]

export default function RotationGeneralizeStudy(): JSX.Element {
  const s15a = seg(C1, 'since2015')
  const s15b = seg(C2, 'since2015')
  const s23a = seg(C1, 'since2023')
  const s23b = seg(C2, 'since2023')
  return (
    <article className="ss-section lab-study" id="lab-rotation-generalize" aria-labelledby="lab-rotation-generalize-title" data-testid="lab-rotation-generalize">
      <p className="lab-status">
        {data.date} · {data.study} · 预注册 {data.prereg} · C1 {C1.verdict}、C2 {C2.verdict} · 结论：{data.generalize} · 不改任何仓位规则
      </p>
      <h3 id="lab-rotation-generalize-title">「ETF 动量轮动」换一组资产还灵吗？规则一个参数不改，换到事先定好的池子上</h3>

      <div className="ss-cover lab-answer" data-testid="lab-rotation-generalize-answer">
        <p className="ss-cover__summary">
          <strong>不灵。L-092 那四只 ETF 的好成绩，主要来自池子挑得好，不是这条规则在别处也能复制。</strong>
          同样「每天挑 25 日走势最强的一只、都弱就换国债」，放到美国的 SPY / QQQ / EFA / GLD 上，{C1.window.start} 至 {C1.window.end} 年化 {pct(C1.C.cagr)}，
          不如一直持有 SPY 的 {pct(C1.H.cagr)}；放到按「每类上市最早」机械选出的 A 股池（上证 50、恒生、黄金）上，年化 {pct(C2.C.cagr)}，只比持有沪深 300（{pct(C2.H.cagr)}）多一点，2015 年起反而落后。
          把 21 只人民币资产的全部 {x4.nCombos.toLocaleString('en-US')} 种 4 只组合都跑一遍，L-092 原池（{pct(l092.cagr)}）排第 {x4.l092Rank} 名。
          两个候选都「不通过」，按事先写定的规则判「{data.generalize}」。
        </p>
      </div>

      <p className="ss-p">
        <strong>为什么测</strong>：L-092 发现社区原样写法在沪深 300、创业板、纳指、黄金四只上 2006–2026 年化 25.7%，十道门槛全过，已放「通过检验」页；但最大的疑点是这四只是社区事后挑的。
        <strong>怎么测</strong>：打分、回看天数、每天换、第二天收盘成交、每次换仓 0.2% 成本全部照搬，只换资产池。两个池子都在算任何收益之前写定：
        美元池按角色一一对应（本国大盘、本国成长板、海外股票、黄金，兜底本国中期国债），A 股池按「宽基 / 跨境 / 黄金 / 国债每类取上市最早的一只 ETF」机械选出，不看表现。
        文献上，跨资产动量的主流证据是 12 个月，单独 1 个月最弱、在股指上不显著（Moskowitz 等 2012），日度快信号 1995 年后明显衰减（Baltas &amp; Kosowski），所以「25 日最好」本来就更像那个池子的特性。
      </p>

      <h4 className="ss-h3">主要结果</h4>
      <TableWrap label="确认候选与对照">
        <table className="cs-table" data-testid="lab-rotation-generalize-main">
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
                <td className="num">{r.s.sharpe === undefined ? '—' : r.s.sharpe.toFixed(2)}</td>
                <td className="num">{r.s.switchesPerYear === undefined ? '—' : `${r.s.switchesPerYear.toFixed(1)} 次`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">
        美元池事后最好的一只是 {C1.best.name}（一直持有 {pct(C1.best.cagr)}），轮动反而常在它和黄金、海外股票之间来回追涨杀跌；
        A 股机械池的回撤确实浅得多（{pct(C2.C.mdd)} 对 {pct(C2.H.mdd)}，主要是 2008 年躲开了熊市），但它事先选的是「进攻型」，年化没多出 2 个百分点就不算过，防守好处不能事后改判。
      </p>

      <TableWrap label="逐条门槛">
        <table className="cs-table" data-testid="lab-rotation-generalize-gates">
          <thead>
            <tr>
              <th scope="col">门槛（进攻型）</th>
              <th scope="col">C1 美元同构池</th>
              <th scope="col">C2 A 股机械选池</th>
            </tr>
          </thead>
          <tbody>
            {GATE_IDS.map(id => {
              const a = gate(C1, id)
              const b = gate(C2, id)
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

      <h4 className="ss-h3">最近是否有效</h4>
      <TableWrap label="分段表现">
        <table className="cs-table" data-testid="lab-rotation-generalize-segments">
          <thead>
            <tr>
              <th scope="col">时段</th>
              <th scope="col" className="num">C1 / 持有 SPY</th>
              <th scope="col" className="num">C2 / 持有沪深 300</th>
            </tr>
          </thead>
          <tbody>
            {C1.segments.map(s => {
              const b = seg(C2, s.key)
              return (
                <tr key={s.key}>
                  <th scope="row">{s.label}</th>
                  <td className="num">{pct(s.C.cagr)} / {pct(s.H.cagr)}</td>
                  <td className="num">{pct(b.C.cagr)} / {pct(b.H.cagr)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p" data-testid="lab-rotation-generalize-recent">
        2015 年起 C1 {pct(s15a.C.cagr)} 对 SPY {pct(s15a.H.cagr)}，C2 {pct(s15b.C.cagr)} 对沪深 300 {pct(s15b.H.cagr)}；
        2023 年起 C1 {pct(s23a.C.cagr)} 对 {pct(s23a.H.cagr)}，C2 {pct(s23b.C.cagr)} 对 {pct(s23b.H.cagr)}。两个池子都是 2006–2015 年好、最近十年落后。
      </p>

      <h4 className="ss-h3">所有可能的 4 只组合里，L-092 原池排第几（探索）</h4>
      <ul className="ss-list" data-testid="lab-rotation-generalize-combos">
        <li>
          事先写定 21 只人民币资产（6 个 A 股宽基、10 个行业、纳指 / 标普 / 恒指 / 国企、黄金），国债固定兜底，全部 {x4.nCombos.toLocaleString('en-US')} 种 4 只组合都按同一规则跑：
          年化中位数 {pct(x4.ann['50'])}（持有沪深 300 {pct(x4.H.cagr)}），{x4.shareO1}% 的组合能多 2 个百分点，{x4.shareGtEW}% 跑赢自己池子的等权。
          <strong>L-092 原池第 {x4.l092Rank} 名（第 {x4.l092Pct} 百分位）</strong>；随机抽 1,000 组时它在第 {x4.random.l092Pct} 百分位。
        </li>
        <li>
          <strong>最近不行</strong>：2015 年起组合中位数只有 {pct(x4.since2015.median)}（持有 {pct(x4.since2015.H)}），只有 {x4.since2015.shareGtEW}% 跑赢自己池子的等权；L-092 原池同期 {pct(x4.since2015.l092)}，仍排第一。
        </li>
        <li>
          年化最高的 10 个组合全都含「创业板」那一格；把 L-092 原池的纳指换成标普 500 仍有 {pct(data.explore.find(e => e.key === 'X9_l092_spx')!.cagr)}。L-092 的成绩靠的是「创业板 + 美股 + 黄金」这一种组合在 A 股大起大落里轮得顺。
        </li>
      </ul>

      <h4 className="ss-h3">回看天数：只有 L-092 原池在 25 日出现尖峰（只报告，不选参数）</h4>
      <TableWrap label="回看期敏感性">
        <table className="cs-table" data-testid="lab-rotation-generalize-lookback">
          <thead>
            <tr>
              <th scope="col">池子</th>
              {data.lookback.looks.map(L => <th scope="col" className="num" key={L}>{L} 日</th>)}
            </tr>
          </thead>
          <tbody>
            {data.lookback.rows.map(r => (
              <tr key={r.key}>
                <th scope="row">{r.label}</th>
                {r.cagr.map((v, i) => <td className="num" key={i}>{pct(v)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <p className="ss-p">其他池子都是回看越长越好、120–250 日最好，和文献一致；10 日在所有池子上都很差（换手太多）。</p>

      <h4 className="ss-h3">其他探索（只作参考，不能据此采用）</h4>
      <TableWrap label="探索网格">
        <table className="cs-table" data-testid="lab-rotation-generalize-explore">
          <thead>
            <tr>
              <th scope="col">写法</th>
              <th scope="col" className="num">年化</th>
              <th scope="col" className="num">最大回撤</th>
              <th scope="col" className="num">对照年化</th>
            </tr>
          </thead>
          <tbody>
            {data.explore.map(r => (
              <tr key={r.key}>
                <th scope="row">{r.id} {r.label}</th>
                <td className="num">{pct(r.cagr)}</td>
                <td className="num">{pct(r.mdd)}</td>
                <td className="num">{pct(r.hCagr)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>

      <h4 className="ss-h3">结论与局限</h4>
      <ul className="ss-list">
        <li><strong>不改任何规则</strong>。L-092 仍是「历史未证伪」（它的历史没有被推翻），但这次说明它的成绩高度依赖那一个池子：换成事先写定的池子不成立，在所有组合里它是第一名，属于典型的事后挑选。照做前要把预期大幅打折。</li>
        <li>A 股机械池回撤更浅、时点检验也显著（{gate(C2, 'R3').text}），如果想把它当防守工具，需要另写预注册检验，不能用这次的数字直接采用。</li>
        <li>代理：恒指用盈富基金含分红并多扣 0.8% 年费（偏保守）；国企指数只在探索里用「价格 + 每年 3% 股息」近似；美国池全程用真实 ETF 复权价格。</li>
      </ul>
      <p className="ss-p">
        文献、诊断、预注册、逐条门槛和探索明细见 docs/research/rotation-generalize-2026-11-30/（LITERATURE、IDEAS、SPEC、CLARIFY-1、RESULTS、INTEGRATION）。第二实现不用主实现的代码，独立重算 {data.replication.items} 个数字，与主实现一致（最大差 {data.replication.maxDiff}）。
        数据：Yahoo Finance（美国 ETF 复权价格、标普 500 全收益、恒指 / 国企指数）；中证指数（全收益指数、货币基金指数）；东方财富（ETF 上市日、港股 ETF、创业板R、上证国债、Au99.99）；FRED（汇率、国库券利率）；HKMA（HIBOR）。
      </p>
    </article>
  )
}
