import { useState } from 'react'
import { Link } from 'react-router-dom'
import { age, number, signed, type Board } from './model'
import { Signal } from './DecisionBrief'
import { dividendReference, type CnContext } from './cnContext'
import PlainFold from '../../components/PlainFold'
import './cnObservation.css'

const spreadText = (value: number) => (value > 0 ? '+' : '') + value.toFixed(Math.abs(value) < .005 ? 4 : 2)

function Dividend({ data, day }: { data: NonNullable<CnContext['dividend']>; day: string }) {
  const { latest: now, history } = data
  const ref = dividendReference(data)
  const late = age(day, now.date) > 5
  const tone = late || !ref ? 'unknown' : ref.weak ? 'watch' : 'neutral'
  const series = [...history, now]
  const max = Math.max(...series.map(p => p.spread), 0)
  const min = Math.min(...series.map(p => p.spread), 0)
  const y = (n: number) => 94 - (n - min) * 83 / (max - min || 1)
  return <>
    <div className="idk-row cn-reading" data-tone={tone}><strong>{spreadText(now.spread)} <small>个百分点</small></strong>
      <Signal tone={tone}>
        {late ? '待更新' : !ref ? '历史不足' : ref.weak ? '低于两条参考线' : '未触发防守参考'}
      </Signal>
    </div>
    <p>还原股息率 {number(now.dy)}% − 10 年期国债 {number(now.bond)}%</p>
    <small>同日数据 {now.date}{ref && ' · 相对过去 60 个月末处于 ' + number(ref.level) + '% 分位'}</small>
    {ref && <>
      <svg viewBox="0 0 320 115" role="img" aria-label="沪深300股息差，前60个月末及最近同日观测">
        <line x1="4" x2="316" y1={y(0)} y2={y(0)} stroke="currentColor" opacity=".2" />
        <line x1="4" x2="316" y1={y(ref.q30)} y2={y(ref.q30)} stroke="var(--cn-q30)" strokeDasharray="4 3" />
        <line x1="4" x2="316" y1={y(ref.ma12)} y2={y(ref.ma12)} stroke="var(--cn-mean)" strokeDasharray="4 3" />
        <polyline fill="none" stroke="var(--accent-ink)" strokeWidth="2" points={series.map((p,i) => `${4 + i*5.2},${y(p.spread)}`).join(' ')} />
        {series.map((p,i) => <circle key={p.date} cx={4+i*5.2} cy={y(p.spread)} r={i===60?4:2} fill="var(--accent-ink)"><title>{p.date} · {signed(p.spread)} 个百分点</title></circle>)}
        <text x="4" y="111">{history[0].date.slice(0,7)}</text><text x="316" y="111" textAnchor="end">{now.date}</text>
      </svg>
      <div className="cn-refs"><span>60 月 30% 分位 {spreadText(ref.q30)}</span><span>12 月均值 {spreadText(ref.ma12)}</span></div>
      <p>{late ? '等待同日数据补齐。' : ref.weak ? '股息相对债券的吸引力减弱，月末复核防守条件。' : '股息差未同时低于两条参考线，月末再核对。'}</p>
    </>}
    <details><summary>计算口径与来源</summary>
      中证 000300 与 H00300 还原过去 252 个交易日分红，减同日中国 10 年国债收益率（中债、东财）。参考线取此前完整月份的最后共同观测，单位为百分点。最新读数只作预览，区别于盈利收益率减国债的股债息差。
      <Link to="/invest/strategy-lab?tab=cn#lab-dividend-spread-cycle">查看月末策略研究 ↗</Link>
    </details>
  </>
}

function Quadrant({ points, day }: { points: CnContext['quadrant']; day: string }) {
  const [selected, select] = useState<number>()
  const last = points.at(-1)!
  const index = Math.min(selected ?? points.length - 1, points.length - 1)
  const [pe, amt, date, rawPe, rawAmt] = points[index]
  const late = age(day, last[2]) > 5
  const tone = late ? 'unknown' : pe > 50 && amt > 50 ? 'watch' : 'neutral'
  const level = (p: number) => p > 50 ? '偏高' : p < 50 ? '偏低' : '居中'
  return <>
    <div className="idk-row cn-reading" data-tone={tone}>
      <strong><small>市盈率 </small>{number(pe)}% <small>× 成交额 </small>{number(amt)}%</strong>
      <Signal tone={tone}>{late ? '待更新' : tone === 'watch' ? '双高分位' : '同日分位'}</Signal>
    </div>
    <p>市盈率 {rawPe.toFixed(4)} 倍 · 成交额 {number(rawAmt)} 亿元</p>
    <small>最新同日 {last[2]} · {points.length} 个历史点{late && ' · 距复核日 ' + age(day,last[2]) + ' 天'}</small>
    <svg viewBox="0 0 320 148" role="img" aria-label="深证成指市盈率与成交额三年滚动分位散点图">
      <rect x="38" y="9" width="262" height="110" fill="var(--cn-base)" />
      <rect x="169" y="9" width="131" height="55" fill="var(--cn-high)" />
      <path d="M169 9V119 M38 64H300" stroke="currentColor" opacity=".4" strokeDasharray="4 3" />
      {[0,50,100].map(n => <g key={n}><text x={38+n*2.62} y="133" textAnchor="middle">{n}%</text><text x="33" y={123-n*1.1} textAnchor="end">{n}%</text></g>)}
      <text x="44" y="21">成交额 ↑</text><text x="295" y="113" textAnchor="end">市盈率 →</text>
      {points.map(([x,y,d],i) => <circle key={d} cx={38+x*2.62} cy={119-y*1.1} r="1.65" fill="var(--accent)" opacity=".32" onClick={()=>select(i)}><title>{d} · {x}% × {y}%</title></circle>)}
      <circle cx={38+pe*2.62} cy={119-amt*1.1} r="5" stroke="var(--bg-card)" strokeWidth="1.6" fill="var(--cn-selected)" />
    </svg>
    <div className="cn-slider">
      <input aria-label="回看深证成指历史位置" aria-valuetext={date} type="range" min={0} max={points.length-1} value={index} onChange={e=>select(Number(e.target.value))}/>
      <button type="button" disabled={index === points.length - 1} onClick={()=>select(undefined)}>回到最新</button>
    </div>
    <p aria-live="polite">{date} · 估值{level(pe)}，成交额{level(amt)}</p>
    <details><summary>分位口径与来源</summary>
      指数全景 399001.SZ，横轴为市盈率（蛋卷），纵轴为成交额（国证）。各自取近 3 年滚动分位，以 50% 为中线，只配对同日真实观测。拖动滑块回看，浅橙底表示两项均高于 50% 分位，橙点为选中日期。
      <a href={import.meta.env.BASE_URL + 'index-panorama/#/index/399001.SZ'}>打开深证成指位置全景 ↗</a>
    </details>
  </>
}

/** 收起时的一句话：分红比国债利息多还是少、有没有碰到要小心的线 */
export function cnObservationPlain(data: CnContext | undefined, day: string): string {
  const end = '只供参考，不用动仓位。'
  if (!data?.dividend) return '分红和国债的数据还没凑齐。' + end
  const { latest: now } = data.dividend
  if (age(day, now.date) > 5) return `分红和国债的数据停在 ${now.date}，先不看。`
  const ref = dividendReference(data.dividend)
  return `买沪深 300 每年拿的分红，比国债利息${now.spread >= 0 ? '多' : '少'} ${number(Math.abs(now.spread))} 个百分点${!ref ? '' : ref.weak ? '，已经碰到要小心的线' : '，没碰到要小心的线'}。${end}`
}

export function CnObservation({ board }: { board: Board }) {
  const data = board.cnContext
  return <PlainFold id="cn-position" title="A 股补充观察" plain={cnObservationPlain(data, board.day)}>
    <div className="cn-observation cn-panels">
      <article><h3>沪深 300 · 股息差</h3>
        {data?.dividend ? <Dividend data={data.dividend} day={board.day}/> : <p>缺少同日股息与国债数据。</p>}
      </article>
      <article><h3>深证成指 · 市盈率 × 成交额历史位置</h3>
        {data?.quadrant.length ? <Quadrant key={data.quadrant.at(-1)?.[2]} points={data.quadrant} day={board.day}/> : <p>暂无可配对的历史分位。</p>}
      </article>
    </div>
  </PlainFold>
}
