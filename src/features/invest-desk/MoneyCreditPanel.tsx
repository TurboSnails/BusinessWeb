import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { Signal } from './DecisionBrief'
import { number, signed } from './model'
import { difference, gapState, type MoneyCredit } from './moneyCredit'
import PlainFold from '../../components/PlainFold'
import './moneyCredit.css'

const items = {
  gap: ['M1 − M2 剪刀差', '个百分点', 'M1 同比减 M2 同比。负值表示 M1 增长较慢，连续两个月同向变化才标为持续。仅展示 2025 年起的新口径。'],
  impulse: ['社融脉冲（代理）', '个百分点', '近 12 个月新增社融减去此前 12 个月新增社融，再除以上年名义 GDP。负值表示新增融资同比减少。'],
  firm: ['企事业单位中长期贷款', '%', '金融机构对企事业单位发放的人民币中长期贷款余额同比。结合订单和投资数据判断融资需求。'],
  home: ['居民中长期贷款', '%', '住户人民币中长期贷款余额同比，包含消费和经营贷款。负值表示余额较去年同期下降。'],
  ppi: ['PPI 同比', '%', '工业生产者出厂价格同比。观察价格变化是否与信用改善同步，利润还取决于销量和成本。'],
} as const
type Key = keyof typeof items
const keys = Object.keys(items) as Key[]
type Rows = MoneyCredit['months']
const delta = (n?: number) => n === undefined ? '—' : signed(n)
const tooOld = (last:string, day:string) => Date.parse(day) - Date.parse(last+'-01') > 90*86400000
const month = (s:string) => s.replace('-',' 年 ') + ' 月'

function summary(rows:Rows) {
  const credit = difference(rows,'impulse',3)
  const firm = difference(rows,'firm',3)
  const home = difference(rows,'home',3)
  if (credit === undefined || firm === undefined || home === undefined) return '信用数据待补齐，暂不判断融资趋势。'
  const direction = (v:number) => v > 0 ? '回升' : v < 0 ? '回落' : '持平'
  const loans = Math.sign(firm) === Math.sign(home) ? `两类贷款增速均${direction(firm)}` :
    `企事业单位贷款增速${direction(firm)}，居民贷款增速${direction(home)}`
  return `与 3 个月前相比，社融脉冲${direction(credit)}，${loans}。`
}

/** 收起时的一句话：和三个月前比，企业和居民借钱借得多了还是少了 */
export function moneyCreditPlain(data: MoneyCredit | undefined, day: string): string {
  const end = '只供参考，不用动仓位。'
  if (!data) return '这个月的数据还没有。' + end
  const last = data.months.at(-1)!.month
  if (data.failed || tooOld(last, day)) return `数据停在 ${month(last)}，先不看。`
  const firm = difference(data.months, 'firm', 3), home = difference(data.months, 'home', 3)
  if (firm === undefined || home === undefined) return '借钱的数据还没凑齐。' + end
  const word = (v: number) => v > 0 ? '快了' : v < 0 ? '慢了' : '没变'
  return `和 3 个月前比，企业借钱变${word(firm)}，居民借钱变${word(home)}。${end}`.replace(/变没变/g, '没变')
}

function Chart({ rows, field }: { rows:Rows; field:Key }) {
  const [cursor, move] = useState<number>()
  const [label, unit, description] = items[field]
  const i = cursor ?? rows.length-1
  const row = rows[i]
  const values = rows.flatMap(r => r[field] === undefined ? [] : [r[field]])
  const high = Math.max(...values,0)
  const low = Math.min(...values,0)
  const x = (j:number) => 9 + j * 382 / Math.max(rows.length-1,1)
  const y = (v:number) => 115 - (v-low) / (high-low || 1) * 102
  const text = row[field] === undefined ? '暂无数据' : number(row[field])+unit
  return <div className="mc-chart">
    <div className="mc-line"><b>{label}</b><small>{row.month}</small></div>
    <div className="mc-line" aria-live="polite"><strong>{text}</strong>
      {field === 'gap' && <small>M1 {row.m1 === undefined ? '—' : row.m1+'%'} · M2 {row.m2 === undefined ? '—' : row.m2+'%'}</small>}</div>
    <svg role="img" aria-label={label+' 近两年月度走势'} viewBox="0 0 400 128" preserveAspectRatio="none">
      <path d={`M9 ${y(0)} H391`} stroke="currentColor" strokeDasharray="3 4" opacity=".35"/>
      {rows.map((r,j) => {
        const v = r[field], prev = rows[j-1]?.[field]
        if (v === undefined) return null
        return <g key={r.month} onClick={()=>move(j)}>
          {prev !== undefined && <line x1={x(j-1)} x2={x(j)} y1={y(prev)} y2={y(v)} stroke="currentColor" strokeWidth="2.3"/>}
          <circle cx={x(j)} cy={y(v)} r={j===i?5:2.4} fill="currentColor"/>
          <title>{r.month} · {v}{unit}</title>
        </g>
      })}
    </svg>
    <input type="range" aria-label={'回看'+label} min={0} max={rows.length-1} value={i}
      aria-valuetext={row.month+' '+text} onChange={e=>move(e.target.valueAsNumber)}/>
    <div className="mc-line"><small>{rows[0].month}</small>
      <button type="button" disabled={cursor === undefined || i === rows.length-1} onClick={()=>move(undefined)}>回到最新</button>
      <small>{rows.at(-1)?.month}</small></div>
    <p>{description}</p>
  </div>
}

export function MoneyCreditPanel({data,day}:{data?:MoneyCredit;day:string}) {
  const [field,select] = useState<Key>('gap')
  const fold = (children: React.ReactNode) => <PlainFold id="cn-money-credit" title="货币与信用" plain={moneyCreditPlain(data, day)}>{children}</PlainFold>
  if (!data) return fold(<p>暂无可用的月度数据，仓位规则不受影响。</p>)
  const rows = data.months
  const last = rows.at(-1)!
  const first = rows.findIndex(r => r[field] !== undefined)
  const late = tooOld(last.month, day)
  const status = gapState(rows)
  const warning = late || data.failed
  return fold(<div className="mc">
    <small>{month(last.month)} · 独立观察，不调整仓位</small>
    <div className="mc-lead">
      <Signal tone={warning?'unknown':status.tone}>{warning?'数据待更新':'剪刀差 · '+status.label}</Signal>
      <p>{warning?'部分来源未更新，请先核对数据日期。':summary(rows)}</p>
    </div>
    <div className="mc-grid">
      <div>
        <div className="mc-row mc-head"><span>指标</span><span>当月</span><span>近 3 月</span><span>近 6 月</span></div>
        {keys.map(k=>{
          const d3 = difference(rows,k,3), d6 = difference(rows,k,6)
          const value = last[k]
          return <button type="button" key={k} className="mc-row" aria-pressed={k===field} onClick={()=>select(k)}>
            <span>{items[k][0]}</span><b>{value === undefined?'—':number(value)+(items[k][1]==='%'?'%':'')}</b>
            {[d3,d6].map((d,i)=><span key={i} data-tone={warning || !d?'unknown':d>0?'support':'watch'}>{delta(d)}</span>)}
          </button>
        })}
        <small>剪刀差、社融脉冲和变化量均为百分点。贷款为余额同比。点选指标查看走势，虚线为零。</small>
      </div>
      <Chart key={field+last.month} rows={first > 0 ? rows.slice(first) : rows} field={field}/>
    </div>
    <details><summary>读数来源与判断依据</summary>
      <p>各项按同一日历月对齐，缺值留空。剪刀差连续两个月扩大且为负时提示风险，连续扩大且为正时提示改善。价格与信贷只作交叉观察。</p>
      <div className="mc-sources">
        <a href="https://data.eastmoney.com/cjsj/moneysupply.html">货币供应量 ↗</a>
        {data.flow && <a href={data.flow}>央行社融增量 ↗</a>}
        {data.loans && <a href={data.loans}>央行人民币贷款 ↗</a>}
        <a href="https://data.eastmoney.com/cjsj/gdp.html">名义 GDP ↗</a>
        <a href="https://data.eastmoney.com/cjsj/ppi.html">工业品价格 ↗</a>
        <Link to="/invest/strategy-lab#lab-money-credit-cn">查看择时回测 →</Link>
      </div>
    </details>
  </div>)
}
