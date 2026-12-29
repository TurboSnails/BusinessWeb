// 短线情绪分：今天的分与阶段、五组分、近 60 天走势、每项读数，以及回测结论（只描述，不预测）。
import { useEffect, useRef, useState } from 'react'
import { Callout, Card, TableWrap } from '../../components/ui'
import More from './More'
import type { Composite, MoodVerdict, Reading } from './model'

const STAGE_TEXT: Record<string, string> = {
  低迷: '分数在低位，还没有明显回升',
  修复: '还在低位，但已从最低点回升 10 分以上',
  活跃: '分数在高位，还在往上或没明显回落',
  退潮: '还在高位，但已从最高点回落 10 分以上',
}
const RATIO = new Set(['zt', 'dt', 'seal', 'lb', 'promo'])
const minus = (s: string): string => s.replace('-', '−')
const signed = (x: number, d: number): string => minus(`${x > 0 ? '+' : ''}${x.toFixed(d)}`)

export function itemValue(key: string, v: number | null): string {
  if (v === null) return '—'
  if (key === 'top') return `${v} 板`
  if (key === 'amtChg') return `${signed(v * 100, 1)}%`
  if (RATIO.has(key)) return `${(v * 100).toFixed(key === 'seal' || key === 'promo' ? 1 : 2)}%`
  return `${signed(v, 2)}%`
}

function useWidth(initial: number): [React.RefObject<HTMLDivElement>, number] {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(initial)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ob = new ResizeObserver(([e]) => { if (e.contentRect.width > 0) setWidth(e.contentRect.width) })
    ob.observe(el)
    return () => ob.disconnect()
  }, [])
  return [ref, width]
}

function History({ rows }: { rows: Composite['history'] }): JSX.Element {
  const [ref, W] = useWidth(720)
  const [at, setAt] = useState<number | null>(null)
  const H = 190, L = 28, R = 34, T = 12, B = 22
  const last = rows.length - 1
  const x = (i: number): number => L + (i / Math.max(last, 1)) * (W - L - R)
  const y = (v: number): number => T + (1 - v / 100) * (H - T - B)
  const pick = at === null ? null : rows[Math.min(at, last)]
  const ticks = [0, Math.round(last / 2), last]
  const move = (px: number): void => setAt(Math.max(0, Math.min(last, Math.round(((px - L) / (W - L - R)) * last))))
  return (
    <div className="st-chart" ref={ref}>
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" tabIndex={0}
        aria-label={`近 ${rows.length} 个交易日的短线情绪分，从 ${rows[0][1]} 到 ${rows[last][1]}。左右方向键逐日查看`}
        onPointerMove={e => move(e.clientX - e.currentTarget.getBoundingClientRect().left)}
        onPointerLeave={() => setAt(null)} onBlur={() => setAt(null)}
        onKeyDown={e => {
          if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
          e.preventDefault()
          setAt(Math.max(0, Math.min(last, (at ?? last) + (e.key === 'ArrowLeft' ? -1 : 1))))
        }}>
        {[0, 40, 60, 100].map(v => <g key={v}>
          <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className={v === 40 || v === 60 ? 'st-chart-mark' : 'st-chart-grid'} />
          <text x={L - 6} y={y(v) + 4} textAnchor="end">{v}</text>
        </g>)}
        {ticks.map((i, k) => <text key={k} x={x(i)} y={H - 4} textAnchor={k === 0 ? 'start' : k === 2 ? 'end' : 'middle'}>{rows[i][0].slice(5)}</text>)}
        <polyline points={rows.map((r, i) => `${x(i).toFixed(1)},${y(r[1]).toFixed(1)}`).join(' ')} className="st-chart-line" />
        <circle cx={x(last)} cy={y(rows[last][1])} r={4} className="st-chart-dot" />
        <text x={x(last) + 8} y={y(rows[last][1]) + 4} className="st-chart-now">{rows[last][1].toFixed(0)}</text>
        {pick && at !== null && <g>
          <line x1={x(at)} x2={x(at)} y1={T} y2={H - B} className="st-chart-cross" />
          <circle cx={x(at)} cy={y(pick[1])} r={4} className="st-chart-dot" />
        </g>}
      </svg>
      <p className="st-note" aria-live="polite">{pick ? `${pick[0]}：${pick[1]} 分，${pick[2]}` : '60 分以上转高位，40 分以下转低位。移到线上看每一天。'}</p>
    </div>
  )
}

export default function MoodScore({ r, verdict }: { r: Reading; verdict: MoodVerdict | null }): JSX.Element {
  const c = r.composite
  if (!c) return <p className="st-pending">读数的天数还不够，算不出情绪分。</p>
  const days = (g: string): number => Math.min(...c.items.filter(x => x.group === g).map(x => x.days))
  const m = c.metrics
  return (
    <>
      {verdict && <p className="st-lead">{verdict.summary}</p>}
      <div className="st-mood">
        <div className="st-mood-now">
          <span>短线情绪分（0–100）</span>
          <strong>{c.score.toFixed(0)}<em>{c.stage}</em></strong>
          <p>{STAGE_TEXT[c.stage]}。{c.stageDays > 1 ? `已经 ${c.stageDays} 个交易日。` : '今天刚变。'}</p>
          <small>{c.asOf} 收盘，近 3 天平均{c.prev === null ? '' : `，前一天 ${c.prev.toFixed(0)}`}{c.today === null ? '' : `；只看当天是 ${c.today.toFixed(0)}`}</small>
          {c.asOf !== r.asOf && <small>{r.asOf} 的成交额或前五名单还没到齐，先显示上一个算得全的日子。</small>}
        </div>
        <ul className="st-bars" aria-label="五组分（当天）">
          {c.groups.map(g => <li key={g.name}>
            <span>{g.name}</span>
            <svg aria-hidden="true" height="8"><rect width="100%" height="8" rx="4" /><rect className="is-on" width={`${g.score ?? 0}%`} height="8" rx="4" /></svg>
            <strong>{g.score === null ? '—' : g.score.toFixed(0)}</strong>
          </li>)}
        </ul>
      </div>
      <Card as="section" title={`近 ${c.history.length} 个交易日`}><History rows={c.history} /></Card>

      <More foldId="mood-items" title="每一项今天是多少">
      <Card as="section" title="每一项今天是多少" description="位置：在过去的日子里从低到高排在哪，0 最冷、100 最热。跌停越多位置越低。"><div className="st-block">
        <TableWrap label="情绪分每一项">
          <table className="ui-table st-table st-items">
            <thead><tr><th scope="col">组</th><th scope="col">读数</th><th scope="col" className="num">今天</th><th scope="col" className="num">位置</th><th scope="col" className="num">比了几天</th></tr></thead>
            <tbody>{c.items.map(x => <tr key={x.key}><td>{x.group}</td><th scope="row">{x.label}</th><td className="num">{itemValue(x.key, x.value)}</td><td className="num">{x.rank === null ? '—' : x.rank.toFixed(0)}</td><td className="num">{x.days}</td></tr>)}</tbody>
          </table>
        </TableWrap>
        {m && <p className="st-note">每日分析当天的原数：涨停 {m.ztCount ?? '—'} 家，炸板 {m.ztOpen ?? '—'} 家，封板率 {m.ztSealRate ?? '—'}%，跌停 {m.dtCount ?? '—'} 家，连板 {m.lbCount ?? '—'} 家，最高 {m.maxBoard ?? '—'} 板，晋级率 {m.lbRate ?? '—'}%。算分时用日线重算，炸板会比它多几家，所以封板率和晋级率略有出入。</p>}
        {c.top5 && <p className="st-note">成交额前五：{c.top5.amount.map(([n, v]) => `${n} ${signed(v, 1)}%`).join('、')}。换手率前五：{c.top5.turnover.map(([n, v]) => `${n} ${signed(v, 1)}%`).join('、')}。</p>}
      </div></Card>

      <Callout tone="warn">天数比回测短：回测每项都和过去 250 个交易日比，这里涨跌停、封板、连板只有 {days('涨跌停')} 天，前五名单只有 {days('龙头')} 天，成交额 {days('量能')} 天。数据变长后，同一天的分数会有小变化。</Callout>
      </More>

      {verdict && <Card as="section" title="拿它做买卖，历史上有没有用" actions={<span className="st-verdict">{verdict.verdict}</span>} description="2010 年到 2023 年 9 月的 A 股。先定好算法和规则，再算收益，只算一次。"><div className="st-block">
        <dl className="st-answers">{verdict.answers.map(x => <div key={x.q}><dt>{x.q}</dt><dd>{x.a}</dd></div>)}</dl>
        <TableWrap label="四个阶段之后的平均收益">
          <table className="ui-table st-table st-stage">
            <thead><tr><th scope="col">当天阶段</th><th scope="col" className="num">天数</th><th scope="col" className="num">全市场，之后 3 天</th><th scope="col" className="num">追人气股，拿 3 天</th><th scope="col" className="num">追首板，拿 1 天</th></tr></thead>
            <tbody>{verdict.stages.map(s => <tr key={s.name}><th scope="row">{s.name}</th><td className="num">{s.days}</td>{[s.market3, s.popular3, s.first1].map((v, i) => <td key={i} className={`num ${v > 0 ? 'st-up' : 'st-down'}`}>{signed(v, 2)}%</td>)}</tr>)}</tbody>
          </table>
        </TableWrap>
        <p className="st-note">都从第二天开盘算起；后两列扣了成本，全市场那列没扣。人气股指近 20 天涨停过、成交额排前一成的股票。「越冷亏得越少」是看完结果才发现的，不能反过来当买入信号。</p>
      </div></Card>}
    </>
  )
}
