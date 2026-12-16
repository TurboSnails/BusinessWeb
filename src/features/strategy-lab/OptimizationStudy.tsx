import React, { useState } from 'react'
import { TableWrap } from '../../components/ui'
import raw from '../../../docs/research/strategy-optimization-2026-12-16/corrected.json'

type Group = keyof typeof raw.screen
type Row = { ann: number; dd: number; vs: Record<string, { dR: number; dD: number; passed: boolean }> }
type Scenario = { group: string; start: string; end: string; stress: boolean; rows: Record<string, Row> }
// 各组的写法键不同，JSON 联合类型会把其他组的键推断成可选的 undefined。
export const optimizationCases = raw.cases as unknown as Scenario[]
const groups: Group[] = ['lowvol', 'etf', 'macro', 'bonds', 'refill']
const options: Record<Group, { title: string; base: string; stress: string; note: string }> = {
  lowvol: { title: '红利低波与宽基择时各半', base: 'timing', stress: '择时成本翻倍',
    note: '初始资金一半持有红利低波 ETF（512890），另一半按规则④择时。之后各自运行，权重随净值变化。用红利配被动宽基作对照，可以单独看择时的贡献。' },
  etf: { title: '四宽基只用一半资金择时', base: 'timing', stress: '择时成本翻倍',
    note: '已核对 510500 的 2022 年分拆。规则④将资金等分给 510300、510500、512100、159915，分别按牛市金叉买入、死叉卖出。改成一半资金一直持有后，四个场景均未同时过线。' },
  macro: { title: '宏观仓位向七成靠拢', base: 'base', stress: '信号延迟一月',
    note: '将 v2.2 仓位与固定七成取平均。2020 年起有所改善，但拉长窗口后最大回撤加深。为让延迟场景有可用信号，两组都从 1973 年 3 月起算。' },
  bonds: { title: '转债双低减少换券', base: 'original', stress: '千万元及较高价差',
    note: `保留仍排前 30 的上月目标券，再按双低顺序补齐 20 只。月均替换从 ${raw.monthlyReplacements.original} 只降至 ${raw.monthlyReplacements.buffer} 只。仅 2023 年起的千万元压力场景过线。普通场景为百万元账户，全池等权受最低佣金影响大。` },
  refill: { title: '谷底回补只补一半', base: 'R2', stress: '信号延迟一月',
    note: '原 R2 在触发时补满股票，管理期货最多占 15%。候选只补一半缺口，管理期货上限不变。除持有和原 R2 外，还要对宏观 v2.2 过线。' },
}
const names: Record<string, string> = {
  timing: '规则④', lv: '单持红利低波', lvHold: '红利与被动宽基各半', lvTiming: '红利与规则④各半',
  fixed: '恒定七成', base: '宏观 v2.2', soft: '平滑仓位', index: '中证转债', original: '双低前 20',
  buffer: '前 30 保留', pool: '全池等权', refill: '只加回补', mf: '只加管理期货', R2: '原 R2',
}
const pct = (n: number) => n.toFixed(2).replace('-', '−') + '%'
const pair = (r: Row) => `${pct(r.ann)} / ${pct(r.dd)}`
const label = (group: Group, key: string) => {
  if (key === 'half') return group === 'refill' ? '回补一半' : '一半择时'
  if (key === 'hold') return group === 'etf' || group === 'lowvol' ? '持有四宽基' : '持有美股大盘'
  return names[key]
}

export default function OptimizationStudy(): JSX.Element {
  const [group, setGroup] = useState<Group>('lowvol')
  const [index, setIndex] = useState(0)
  const list = optimizationCases.filter(c => c.group === group)
  const selected = list[index]
  const config = options[group]
  const screen = raw.screen[group]
  const candidate = selected.rows[screen.key]
  const recent = optimizationCases.find(c => c.group === 'lowvol' && !c.stress && c.start.startsWith('2025'))!
  const rolling = raw.rolling.find(r => !r.stress)!
  return (
    <article className="ss-section lab-study" id="lab-optimization" aria-labelledby="lab-optimization-title" data-testid="lab-optimization">
      <p className="lab-status">2026-12-16 · L-151 · 探索性回测 · 不改仓位规则</p>
      <h3 id="lab-optimization-title">第三阶段策略优化：五组改动，哪些值得继续验证？</h3>
      <div className="ss-cover lab-answer">
        <p className="ss-cover__summary">
          <strong>只有红利低波与四宽基择时各半，在四个主场景中都胜过原规则和持有基准。</strong>
          但从 2025 年起，普通成本下年化落后规则④ {Math.abs(recent.rows.lvTiming.vs.timing.dR).toFixed(3)} 个百分点，超过 1 个百分点的护栏。
          滚动三年看，{rolling.windows} 个窗口中对规则④过线 {rolling.passes.timing} 次，对单持红利低波只过线 {rolling.passes.lv} 次。相邻窗口重叠，不能当成独立验证。
        </p>
      </div>
      <h4 className="ss-h3">主窗口对照</h4>
      <p className="ss-p">每格依次为年化收益和最大回撤。美股用月末净值，国内用日收盘净值，只在同一行比较。</p>
      <TableWrap label="五组改动的主窗口结果">
        <table className="cs-table" data-testid="optimization-main">
          <thead><tr><th>改动</th><th>期间</th><th>原规则</th><th>改动后</th><th>过线场景</th></tr></thead>
          <tbody>{groups.map(g => {
            const c = optimizationCases.find(x => x.group === g && !x.stress)!
            const s = raw.screen[g]
            return <tr key={g}><th>{options[g].title}</th><td>{c.start.slice(0, 7)} 至 {c.end.slice(0, 7)}</td>
              <td>{pair(c.rows[options[g].base])}</td><td>{pair(c.rows[s.key])}</td><td>{s.passes}/{s.cases}</td></tr>
          })}</tbody>
        </table>
      </TableWrap>
      <h4 className="ss-h3">切换策略和场景</h4>
      <div className="lab-chips" role="group" aria-label="选择优化方向">
        {groups.map(g => <button type="button" className="lab-chip" key={g} aria-pressed={g === group}
          onClick={() => { setGroup(g); setIndex(0) }}>{options[g].title}</button>)}
      </div>
      <p className="ss-p">{config.note}</p>
      <label className="sm-select">回测场景
        <select value={index} onChange={e => setIndex(Number(e.target.value))}>
          {list.map((c, i) => <option value={i} key={i}>{c.start.slice(0, 4)} 年起 · {c.stress ? config.stress : '普通'}{c.start.startsWith('2025') ? '（追加）' : ''}</option>)}
        </select>
      </label>
      <p className="ss-p" aria-live="polite" data-testid="optimization-verdict">
        {selected.start} 至 {selected.end}，{label(group, screen.key)}对{screen.refs.map(k => label(group, k)).join('、')}
        <strong>{screen.refs.every(k => candidate.vs[k].passed) ? '全部过线' : '未能全部过线'}</strong>。{selected.start.startsWith('2025') ? '追加诊断不计入主场景。' : ''}
      </p>
      <TableWrap label="各写法的年化与回撤">
        <table className="cs-table" data-testid="optimization-detail">
          <thead><tr><th>写法</th><th>年化</th><th>最大回撤</th><th>候选对该写法</th></tr></thead>
          <tbody>{Object.entries(selected.rows).map(([key, r]) => <tr key={key}><th>{label(group, key)}</th>
            <td>{pct(r.ann)}</td><td>{pct(r.dd)}</td>
            <td>{key === screen.key ? '候选' : !candidate.vs[key] ? '仅展示' : candidate.vs[key].passed ? '过线' : '不过线'}</td></tr>)}</tbody>
        </table>
      </TableWrap>
      <p className="ss-p">过线要求年化差大于回撤加深的百分点，且年化最多少 1 个百分点。判定用未取整数字。每组按不同时段和压力条件比较，共 24 个主场景，另有两个 2025 年起的追加场景。</p>
      <p className="ss-p">ETF 信号收盘确认，次日开盘成交，单边成本 0.1%，压力场景为 0.2%。分段沿用原持仓，未重新等分。未模拟 ETF 停牌和开盘无法成交。这里的固定初始各半与 L-110 动态底仓不同，前推记录不能共用。</p>
    </article>
  )
}
