import { Link } from 'react-router-dom'
import type { Point } from '../us-market/model'
import { profitCycle } from './profitCycle'
import l150 from '../strategy-lab/data/profit-cycle-cn.json'

const pct = (v: number) => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
const signed = (v: number, unit: string) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}${unit}`

/** 盈利周期读数：PPI 方向 × 沪深300 盈利同比的四个阶段，附 L-150 回测结论与没放进来的指标。只描述，不是买卖信号。 */
export default function ProfitCycleNote({ ppiChange6, epsYoy }: { ppiChange6?: Point[]; epsYoy?: Point[] }) {
  const r = profitCycle(ppiChange6 ?? [], epsYoy ?? [])
  return <section className="us-market__card cn-profit" aria-label="盈利周期读数" data-testid="cn-profit-cycle">
    <h3>盈利周期读数</h3>
    {r ? <>
      <p className="cn-profit__phase" data-phase={r.phase}><strong>{r.phase}</strong><span>{r.month} · PPI 同比 6 个月变化 {signed(r.ppiChange6, ' 个百分点')} · 沪深300 每股盈利同比 {signed(r.epsYoy, '%')}</span></p>
      <p className="us-market__muted">四个阶段：价格回升且盈利增长为「盈利扩张」，价格回升但盈利还在降为「修复早期」，价格回落但盈利还在涨为「盈利见顶」，两项都在降为「盈利下行」。</p>
    </> : <p className="us-market__muted">PPI 与沪深300 盈利同比还没有同一个月的读数。</p>}
    <p className="cn-profit__verdict" data-testid="cn-profit-verdict">这只是描述，不是买卖信号。回测（{l150.ledger}，{l150.verdict}）：{l150.window[0].slice(0, 4)}–{l150.window[1].slice(0, 4)} 年按「盈利下行」半仓，年化 {pct(l150.main.C.cagr)} 对一直持有 {pct(l150.main.H.cagr)}，最大回撤 {pct(l150.main.C.mdd)} 对 {pct(l150.main.H.mdd)}——信号多在大跌之后才出现（股价领先盈利），2008 年全程没触发。</p>
    <p className="us-market__muted">ROIC、ROIC − WACC、自由现金流没有放进来：没有按公布时点可靠汇总的免费数据，WACC 还要自己假设；看公司时比看大盘更有用。</p>
    <Link className="us-market__link" to="/invest/strategy-lab?tab=cn#lab-profit-cycle-cn">查看 L-150 回测</Link>
  </section>
}
