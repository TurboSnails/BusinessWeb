import React, { useState } from 'react'
import { Segmented } from '../../components/ui/PageTabs'
import { PolicyHistory } from './StressPolicies'
import study from './stressBacktestData.json'
import './stressBacktest.css'

const periods = [
  {id:'all',label:'2013 年起'}, {id:'early',label:'2013–2019'},
  {id:'late',label:'2020 年起'}, {id:'after2020',label:'2021 年起'},
] as const
type Period = (typeof periods)[number]['id']
const models = [
  ['v1','主版'], ['v2','扩充版'], ['four','扩充版 + 4 项'], ['seven','扩充版 + 7 项'], ['v1seven','主版 + 7 项'],
] as const
const percent = (n:number)=>n.toFixed(2)+'%'

export function StressBacktest() {
  const [period,setPeriod]=useState<Period>('late')
  const [view,setView]=useState<'risk'|'policy'|'event'>('risk')
  const events=view==='event'
  const result=study[period]
  const candidate=result.models.seven
  const compareEnd=result.to<'2025-12-31'?result.to:'2025-12-31'
  return <details className="us-market__data-table us-stress-study">
    <summary>历史回测 · 加入 7 项观察后，防守效果如何？</summary>
    <div className="us-stress-study__body">
      <p>扩充版加七项后，2020 年以来的模拟回撤缩小，但年化收益仍低于全程持有。2013–2019 年回撤反而更深。实验结果不参与实时信号和仓位计算。</p>
      <div className="us-stress-study__tools">
        <Segmented<Period> label="回测区间" items={[...periods]} value={period} onChange={setPeriod}/>
        <Segmented label="回测内容" items={[{id:'risk',label:'减仓表现'},{id:'policy',label:'动态仓位与趋势'},{id:'event',label:'信号匹配'}]}
          value={view} onChange={setView}/>
      </div>
      <p>{result.from} 至 {events?compareEnd:result.to} · {events?
        '美银清单内的信号起点，前后 10 个交易日内一对一匹配。晚报也算匹配。':
        view==='policy' ? 'V3 用扩充版加七项。按次日收盘调仓，现金无息，单边成本 0.10%。以下均为历史模拟。' :
        '信号有效时股票仓位降至 50%，平时 100%。次日收盘调整，现金无息，每次按交易金额扣 0.10%。'}</p>
      {view==='policy' ? <PolicyHistory period={period}/> : <>
      <div className="us-market__data-table-wrap" tabIndex={0} role="region" aria-label="回测数据">
        <table aria-label={events?'信号日期匹配':'ACWI 防守模拟'}>
          <thead><tr><th scope="col">方案</th>
            {events ? <><th scope="col">匹配 / 美银次数</th><th scope="col">额外信号</th><th scope="col">漏掉</th></> :
              <><th scope="col">年化收益</th><th scope="col">最大回撤</th><th scope="col">平均仓位</th></>}
          </tr></thead>
          <tbody>
            {!events && <tr><th scope="row">全程持有 ACWI</th><td>{percent(result.hold.cagr)}</td><td>{percent(result.hold.maxDD)}</td><td>100%</td></tr>}
            {models.map(([id,name])=>{
              const m=result.models[id]
              return <tr key={id} className={id==='seven'?'us-stress-study__candidate':undefined}>
                <th scope="row">{name}</th>
                {events ? <><td>{m.hits} / {m.official}</td><td>{m.extra}</td><td>{m.official-m.hits}</td></> :
                  <><td>{percent(m.cagr)}</td><td>{percent(m.maxDD)}</td><td>{percent(m.exposure)}</td></>}
              </tr>
            })}
          </tbody>
        </table>
      </div>
      <p aria-live="polite">{events ? '日期清单只核对到 2025 年底。额外信号指未对应上清单的触发，不代表一定误报。' :
        <>扩充版加七项触发后，有 {candidate.n} 次可观察满 21 个交易日，ACWI 平均回报 {percent(candidate.r21)}，同期任意起点平均 {percent(result.unconditional[21])}。若始终持有相同平均仓位，年化收益为 {percent(candidate.fixed)}。</>}</p>
      </>}
      <details>
        <summary>为何保留原规则？查看延迟与分母对照</summary>
        <p>以下对照固定使用 2020 年初至 2026 年 11 月底。仅增加分母、让新增七项始终不报急升，年化收益也达到 {percent(study.denominatorOnly.cagr)}，最大回撤为 {percent(study.denominatorOnly.maxDD)}。少触发本身就可能带来改善。</p>
        <ul>{study.sensitivity.map(s=><li key={s.lag}>新增数据延后 {s.lag} 个交易日使用，年化 {percent(s.cagr)}，最大回撤 {percent(s.maxDD)}。</li>)}</ul>
        <p>前四项为两只基金的份额变化、两只欧元公司债基金相对政府债的回报差。七项版再加入德国企业债利差、欧元货币市场压力贡献和美联储互换余额。均按压力上升方向计票，默认延后两个交易日，40% 触发线与 10 日延续期不变。</p>
        <p>采用 MSCI ACWI 价格指数，不含股息和税费。历史数据可能修订，交易日延迟为模拟假设。已看过此前研究的行情，分段回测不能替代新数据的前推验证。</p>
      </details>
    </div>
  </details>
}
