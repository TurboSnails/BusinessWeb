import React, { useState } from 'react'
import { Segmented } from '../../components/ui/PageTabs'
import simulations from './stressPolicies.json'
import baseline from './stressBacktestData.json'
import './stressBacktest.css'

const policies = [
  ['half','固定半仓'], ['dynamic','动态仓位'], ['trend','半仓 + 趋势'], ['both','动态 + 趋势'],
] as const
type Policy = (typeof policies)[number][0]
type Period = keyof (typeof simulations)['2']
const pct = (n:number) => n.toFixed(2)+'%'
const ratio = (n:number | null) => n == null || !Number.isFinite(n) ? '—' : pct(100*n)

export function PolicyHistory({period}:{period:Period}) {
  const [lag,setLag] = useState<'1'|'2'|'5'>('2')
  const result = simulations[lag][period]
  const {hold} = baseline[period]
  const change = result.dynamic.cagr-result.half.cagr
  return <>
    <Segmented label="七项观察使用延迟" items={[{id:'1',label:'延后 1 日'},{id:'2',label:'延后 2 日'},{id:'5',label:'延后 5 日'}]}
      value={lag} onChange={setLag}/>
    <div className="us-market__data-table-wrap" tabIndex={0} role="region" aria-label="仓位回测对照">
      <table aria-label="V3 仓位模拟">
        <thead><tr><th scope="col">规则</th><th scope="col">年化收益</th><th scope="col">最大回撤</th><th scope="col">平均仓位</th><th scope="col">调仓次数</th></tr></thead>
        <tbody>
          <tr><th scope="row">全程持有 ACWI</th><td>{pct(hold.cagr)}</td><td>{pct(hold.maxDD)}</td><td>100%</td><td>0</td></tr>
          {policies.map(([id,name])=>{
            const r=result[id]
            return <tr key={id}><th scope="row">{name}</th><td>{pct(r.cagr)}</td><td>{pct(r.maxDD)}</td><td>{pct(r.exposure)}</td><td>{r.trades}</td></tr>
          })}
        </tbody>
      </table>
    </div>
    <p aria-live="polite">这一段，动态仓位比固定半仓年化{change>=0?'高':'低'} {Math.abs(change).toFixed(2)} 个百分点。若始终保持动态方案的平均仓位，年化为 {pct(result.dynamic.fixed)}，最大回撤为 {pct(result.dynamic.fixedDD)}。</p>
    <p>同样截至 2026 年 11 月底，半仓加趋势从 2020 年起的最大回撤为 {pct(simulations[lag].late.trend.maxDD)}，从 2021 年起为 {pct(simulations[lag].after2020.trend.maxDD)}。两个起点的全仓回撤分别为 {pct(baseline.late.hold.maxDD)} 和 {pct(baseline.after2020.hold.maxDD)}。</p>
    <p>最近 10 个交易日的压力峰值低于 40% 时全仓。峰值达到 40%、50%、60% 时，动态仓位依次降至 75%、50%、25%。固定半仓只在达到 40% 时减至 50%。</p>
    <p>加上趋势过滤后，只有上月 ACWI 均价低于过去 10 个完整月的月均价平均值时才允许减仓。趋势转弱有时晚于急跌。</p>
    <details><summary>减仓错过了多少上涨？成本变化有何影响？</summary>
      <p>以下分别累加每天因减仓少赚的涨幅和避开的跌幅，单位为百分点。两列均未复利，不能直接相减作为区间收益。三档年化依次按单边 0、10、20 基点计算。</p>
      <div className="us-market__data-table-wrap" tabIndex={0} role="region" aria-label="减仓影响">
        <table aria-label="上涨与下跌分解">
          <thead><tr><th scope="col">规则</th><th scope="col">错过上涨</th><th scope="col">避开下跌</th><th scope="col">三档年化收益</th></tr></thead>
          <tbody>{policies.map(([id,name])=>{
            const r=result[id]
            return <tr key={id}><th scope="row">{name}</th><td>{r.missedUp.toFixed(2)}</td><td>{r.avoidedDown.toFixed(2)}</td><td>{r.fees.map(pct).join(' / ')}</td></tr>
          })}</tbody>
        </table>
      </div>
    </details>
  </>
}

type Reading = {
  date:string; gap:boolean; tally:{hits:number;n:number;share:number}|null; trendOk:boolean|null
  streak:number; peak:number|null; extra:string; extraDate:string; seenAt:string
}
export interface ForwardBook {
  rule:string
  since:string
  rows:Reading[]
  events:{date:string;entry:string|null;r21:number|null;r63:number|null}[]
  paths:Record<Policy|'hold'|'main'|'base',{total:number;maxDD:number;weight:number;trades:number}>|null
}
export function StressForward({book,asOf}:{book?:ForwardBook;asOf:string}) {
  if (book?.rule!=='v3-20261218' || !Array.isArray(book.rows) || !Array.isArray(book.events)) return null
  const {rows, events, paths} = book
  const last=rows.at(-1)
  const gaps=rows.filter(r=>r.gap).length
  const missing=rows.filter(r=>!r.tally).length
  return <details className="us-market__data-table us-stress-study us-stress-forward">
    <summary>V3 独立前推 · {last ? rows.length+' 日记录，'+events.length+' 次新触发' : '等待首个收盘记录'}</summary>
    <div className="us-stress-study__body">
      <p>{book.since} 固定规则，从首次取得的有效收盘开始逐日记录。只作模拟，不改变主版信号或账户仓位。</p>
      {!last ? <p>还没有前推样本。历史模拟不计入此处。</p> : <>
        <p>{rows[0].date} 至 {last.date} · {last.tally ? <>最近一次压力占比 {ratio(last.tally.share)}（{last.tally.hits} / {last.tally.n}），
          {last.peak===null ? '连续观察 '+last.streak+' / 10 日' : '十日峰值 '+ratio(last.peak)}，{last.trendOk?'趋势过滤阻止减仓':'趋势过滤允许减仓'}。</> : '最近一次数据不足，暂停产生新目标。'}</p>
        {last.date!==asOf && <p>前推记录与主版观测日期不一致，请按各自日期查看。</p>}
        {(gaps>0 || missing>0) && <p>收盘断档 {gaps} 处，信号资料不足 {missing} 日。缺少指令时保持原仓，断档可能低估回撤。跨断档的事件回报留空。</p>}
        {paths && <div className="us-market__data-table-wrap" tabIndex={0} role="region" aria-label="独立前推绩效">
          <table aria-label="V3 前推累计表现">
            <thead><tr><th scope="col">模拟规则</th><th scope="col">累计收益</th><th scope="col">最大回撤</th><th scope="col">已执行仓位</th><th scope="col">调仓次数</th></tr></thead>
            <tbody>{([['hold','全程持有 ACWI'],['main','V1 半仓'],['base','V2 半仓'],...policies] as const).map(([id,name])=>{
              const r=paths[id]
              return r && <tr key={id}><th scope="row">{id in simulations[2].late ? 'V3 ' : ''}{name}</th><td>{ratio(r.total)}</td><td>{ratio(r.maxDD)}</td><td>{ratio(r.weight)}</td><td>{r.trades}</td></tr>
            })}</tbody>
          </table>
        </div>}
        {events.length>0 ? <div className="us-market__data-table-wrap" tabIndex={0} role="region" aria-label="前推事件明细">
          <table aria-label="触发后 ACWI 价格回报">
            <thead><tr><th scope="col">新触发</th><th scope="col">起算收盘</th><th scope="col">21 日</th><th scope="col">63 日</th></tr></thead>
            <tbody>{[...events].reverse().map(e=><tr key={e.date}><th scope="row">{e.date}</th><td>{e.entry??'—'}</td><td>{ratio(e.r21)}</td><td>{ratio(e.r63)}</td></tr>)}</tbody>
          </table>
          <p>事件回报从次日收盘起计算 ACWI 涨跌，未到期或缺收盘时留空。</p>
        </div> : <p>尚未观察到从未触发转为触发的完整过程。</p>}
        <p>最近一次记录时间 {last.seenAt.slice(0,16).replace('T',' ')} UTC，新增观察使用截至 {last.extraDate} 的七票，其中 {last.extra.replaceAll('-','').length} 票有效。</p>
      </>}
      <p>扩充版至少 26 项可用，新增七项延后两个交易日且须齐全。连续记录 10 个有效交易日后才生成目标。V1、V2 半仓对照使用同一批有效日期。每次按次日收盘成交，单边成本 0.10%，现金无息。用 ACWI 价格指数，不含分红和税费。</p>
    </div>
  </details>
}
