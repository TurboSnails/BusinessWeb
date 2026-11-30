import React from 'react'
import { TableWrap } from '../../components/ui'
import data from './data/execution-audit-cn.json'

/** L-108 A 股前推规则的实盘可执行性审计（审计 / 描述，0 次试验）。数字来自 docs/research/execution-audit-cn-2026-11-30/results.json（export_ui.py 导出，第二实现一致） */

type Scen = { ann: number; mdd: number; ctrlAnn: number; ctrlMdd: number; dAnn: number; dMdd: number; beat?: number; flip: boolean }
type Row = { window: string; label: string; n?: number; scen: Record<'S0' | 'S1' | 'S2', Scen> }
type Rule = {
  key: string; title: string; source: string; control: string; defensive: boolean; range: string; mainWindow: string
  discount: number; label: string; mainSource: string; flipS1: boolean; rows: Row[]
}
type Decomp = { key: string; window: string; s0: number; s1: number; d1: number | null; d2: number | null; d3: number; d4: number }

const RULES = data.rules as Rule[]
const DECOMP = data.decomp as Decomp[]
const pct = (v: number, d = 2): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(d)}%`
const pts = (v: number | null, d = 2): string => (v === null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(d)}`)
const rule = (k: string): Rule => RULES.find(r => r.key === k)!
const s = (k: string, w: string, sc: 'S0' | 'S1' | 'S2'): Scen => rule(k).rows.find(r => r.window === w)!.scen[sc]
const SC_LABEL = { S0: '原回测', S1: '现实', S2: '规模 ×10' } as const
const flipsS1 = data.flips.filter(f => f.scenario === 'S1')
const flipsS2 = data.flips.filter(f => f.scenario === 'S2')

export default function ExecutionAuditCnStudy(): JSX.Element {
  const a1 = s('A1', 'y2023', 'S0'), a1r = s('A1', 'y2023', 'S1')
  const a2 = s('A2', 'full', 'S0'), a2r = s('A2', 'full', 'S1'), a2b = s('A2', 'full', 'S2')
  const a3 = s('A3', 'full', 'S0'), a3r = s('A3', 'full', 'S1')
  const a4 = s('A4', 'full', 'S0'), a4r = s('A4', 'full', 'S1')
  return (
    <article className="ss-section lab-study" id="lab-execution-audit-cn" aria-labelledby="lab-execution-audit-cn-title" data-testid="lab-execution-audit-cn">
      <p className="lab-status">
        {data.date} · {data.study} · 预注册 {data.prereg} · 审计（描述），计 {data.trials} 次试验 · 不设门槛、不改任何原结论
      </p>
      <h3 id="lab-execution-audit-cn-title">A 股前推规则实盘能不能照做：涨跌停、停牌、费用、冲击要打多少折？</h3>

      <div className="ss-cover lab-answer" data-testid="lab-execution-audit-cn-answer">
        <p className="ss-cover__summary">
          <strong>{flipsS1.length === 0 ? '4 条规则相对对照的优势方向都不变' : '4 条规则相对对照的优势方向都没有变坏'}；折扣都在每年 0.7 个百分点以内，转债双低反而比原假设便宜。</strong>
          按实盘成交重算（涨跌停封死和停牌就顺延、佣金万 2.5 最低 5 元、按成交额估冲击、指数换成实际能买的沪深 300 ETF）：
          ETF 择时年化中位 {pct(a1.ann)} → {pct(a1r.ann)}（2023 年起），转债双低 {pct(a2.ann)} → {pct(a2r.ann)}，跌停潮半仓 {pct(a3.ann)} → {pct(a3r.ann)}，五月卖出 {pct(a4.ann)} → {pct(a4r.ann)}。
          {flipsS1.length > 0 && <> 唯一一处方向改变是同一 ETF 择时规则放在沪深 300 上的 2023 年起一段，从略输持有变成略赢（变好）：一直持有要付全额基金费用。</>}
          但资金放大 10 倍后，转债双低只剩 {pct(a2b.ann)}、回撤比指数深，ETF 择时每年少约 3 个百分点——这些回测是按小资金成立的。
        </p>
      </div>

      <p className="ss-p">
        <strong>做法</strong>：4 条正在前推 / 影子运行的规则（另加一条「五月卖出」作对照组）按原研究冻结的规则和数据原样重放，先复现已公布的数字（ETF 择时超额 {data.reproduction.a1.map(v => pts(v)).join(' / ')}、转债双低 {pct(data.reproduction.a2[0])} / {pct(data.reproduction.a2[1])}、跌停潮半仓 {pct(data.reproduction.a3[0])} / {pct(data.reproduction.a3[1])}、五月卖出 {pct(data.reproduction.a4[0])} / {pct(data.reproduction.a4[1])}，都与原文一致），
        再把理想化的成交换成实盘会遇到的：<strong>原来的固定成本被现实成本替换，不是叠加</strong>，所以折扣可能是负的。
        佣金 {data.params.commission}，印花税 {data.params.stamp}，价差 {data.params.spread}，冲击 = {data.params.impact}；基准规模：{data.params.sizeS1}。
        第二套独立实现核对 {data.replication.checked} 个数字，{data.replication.mismatches} 处不一致。
      </p>

      <h4 className="ss-h3">每条规则：打多少折、为什么、方向变不变</h4>
      <TableWrap label="各规则折扣">
        <table className="cs-table" data-testid="lab-execution-audit-cn-summary">
          <thead>
            <tr>
              <th scope="col">规则</th><th scope="col">主窗口</th><th scope="col" className="num">原回测 → 现实（年化）</th>
              <th scope="col" className="num">折扣（个百分点 / 年）</th><th scope="col">主要来源</th><th scope="col">相对对照的方向</th>
            </tr>
          </thead>
          <tbody>
            {RULES.map(r => {
              const w = r.mainWindow === '2023 年起' ? 'y2023' : 'full'
              const a = s(r.key, w, 'S0'), b = s(r.key, w, 'S1')
              return (
                <tr key={r.key}>
                  <th scope="row" className="lab-sticky">{r.title}<br /><span className="lab-legend">{r.source}</span></th>
                  <td>{r.mainWindow}</td>
                  <td className="num">{pct(a.ann)} → <strong>{pct(b.ann)}</strong></td>
                  <td className="num">{pts(r.discount)}（{r.label}）</td>
                  <td>{r.mainSource}</td>
                  <td>{r.flipS1 ? <strong className="lab-tag lab-tag--fail">⚠ 有一段方向改变（变好）</strong> : '不变'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </TableWrap>
      <p className="lab-legend">折扣 = 原回测年化 − 现实年化（ETF 择时为 76 只的中位数）；负数表示现实成本低于原假设。「方向」看相对对照的年化差（防守型规则也看回撤差）是否换了符号。</p>

      <h4 className="ss-h3">分段明细（2015 / 2020 / 2023 年起）</h4>
      {RULES.map(r => (
        <TableWrap key={r.key} label={`${r.title}分段`}>
          <table className="cs-table" data-testid={`lab-execution-audit-cn-rule-${r.key}`}>
            <caption>{r.title}（对照：{r.control}；{r.range}）</caption>
            <thead>
              <tr>
                <th scope="col">窗口</th><th scope="col">情景</th><th scope="col" className="num">规则年化 / 回撤</th>
                <th scope="col" className="num">对照年化 / 回撤</th><th scope="col" className="num">{r.key === 'A1' ? '超额中位' : '年化差'}</th><th scope="col" className="num">回撤差（正 = 更浅）</th>
              </tr>
            </thead>
            <tbody>
              {r.rows.flatMap(row => (['S0', 'S1', 'S2'] as const).map(sc => {
                const v = row.scen[sc]
                return (
                  <tr key={`${row.window}-${sc}`}>
                    <th scope="row">{sc === 'S0' ? `${row.label}${row.n !== undefined ? `（${row.n} 只）` : ''}` : ''}</th>
                    <td>{SC_LABEL[sc]}</td>
                    <td className="num">{pct(v.ann)} / {pct(v.mdd, 1)}</td>
                    <td className="num">{pct(v.ctrlAnn)} / {pct(v.ctrlMdd, 1)}</td>
                    <td className="num">{pts(v.dAnn)}{v.flip && sc === 'S1' && <strong className="lab-tag lab-tag--fail"> ⚠ 摩擦后方向改变（变好）</strong>}{v.flip && sc === 'S2' && <span className="lab-legend"> 规模放大 10 倍后翻转</span>}</td>
                    <td className="num">{pts(v.dMdd, 1)}</td>
                  </tr>
                )
              }))}
            </tbody>
          </table>
        </TableWrap>
      ))}
      <p className="lab-legend">
        ETF 择时的 2015 年起只有 3 只 ETF（名单多是 2020 年后上市的），而且原回测就跑输持有，不宜单独解读。跌停潮半仓的数据只到 2023-10（之后是锁箱），2023 年那 10 个月没有触发，和持有相同。
        转债双低是进攻型规则，方向只看年化差；对照指数本身不可交易、不扣成本。
      </p>

      <h4 className="ss-h3">折扣拆开看</h4>
      <TableWrap label="折扣分解">
        <table className="cs-table" data-testid="lab-execution-audit-cn-decomp">
          <thead>
            <tr>
              <th scope="col">规则（窗口）</th><th scope="col" className="num">原回测</th><th scope="col" className="num">指数 → 基金净值</th>
              <th scope="col" className="num">净值 → 场内价</th><th scope="col" className="num">固定成本 → 现实成本</th><th scope="col" className="num">涨跌停 / 停牌顺延</th><th scope="col" className="num">现实</th>
            </tr>
          </thead>
          <tbody>
            {DECOMP.map(d => (
              <tr key={`${d.key}-${d.window}`}>
                <th scope="row">{rule(d.key).title}（{d.window}）</th>
                <td className="num">{pct(d.s0)}</td><td className="num">{pts(d.d1)}</td><td className="num">{pts(d.d2)}</td>
                <td className="num">{pts(d.d3)}</td><td className="num">{pts(d.d4)}</td><td className="num"><strong>{pct(d.s1)}</strong></td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <ul className="ss-list" data-testid="lab-execution-audit-cn-notes">
        <li><strong>跌停潮半仓、五月卖出</strong>：折扣几乎都来自「指数 → ETF」（基金管理费、托管费、跟踪误差），一直持有的对照也同样少这么多，所以相对优势不变。沪深 300 ETF 从没在调仓日封板或停牌，平均每边成交成本不到 0.1%。</li>
        <li><strong>ETF 择时</strong>：76 只里不少是小 ETF，{data.trades[0].over10} 笔下单超过当天成交额的 10%，平均每边成本 {data.trades[0].costBp} bp，高于原假设的 10 bp；涨跌停只让 {data.trades[0].deferred} 笔顺延。溢价折价已经在场内价里（成交日溢价绝对值中位 {data.premiumA1.absMedPct}%），「同一天买了又卖」{data.t1SameDay} 笔，T+1 没有影响。</li>
        <li><strong>转债双低</strong>：按金额加权每边成本 {data.trades[1].costBp} bp，低于原来的 15 bp；真正的代价是<strong>停牌卖不掉</strong>——原回测在停牌日按沿用的旧价「卖出」，普利转债 2025-04-01 停牌、04-28 复牌才卖得掉，让 2025 年少了约 3.6 个百分点（{data.a2Years.find(y => y.year === 2025)!.s0}% → {data.a2Years.find(y => y.year === 2025)!.s1}%）。持有低价债要防停牌。</li>
      </ul>

      <h4 className="ss-h3">读前推记录时怎么用</h4>
      <p className="ss-p">
        原结论一律不改。前推页面记的是指数或场内收盘价：跌停潮半仓（记沪深 300 全收益指数）实盘大约每年少 0.6 个百分点、相对持有不变；ETF 择时影子实盘约少 0.4–0.6 个百分点；转债双低实盘与记录差不多，但遇到停牌债会比记录差。
        {flipsS2.length === 0 ? '规模放大 10 倍也没有方向翻转，' : ''}不过冲击成本按平方根增长，资金越大折扣越大，S2 下 ETF 择时与转债双低每年都少 3 个百分点以上。
      </p>

      <h4 className="ss-h3">保留</h4>
      <ul className="ss-list">
        <li>冲击成本用的是机构成交研究里的平方根模型（系数取 1），没有 A 股 ETF / 转债的逐笔盘口核对；「规模 ×10」只是看量级。</li>
        <li>转债双低原回测用到了「最后交易日」这一事后信息，前推已改为公告日口径（历史近似 12.34% / −21.46%），本审计不叠加这一项。</li>
        <li>转债小额调仓按最低 5 元佣金照收，实盘跳过小额调仓会更便宜。现金腿利率保持原口径。</li>
        <li>两套实现一致只说明代码没写错，不说明成本模型就是真实成本。</li>
      </ul>
    </article>
  )
}
