import { useMemo, useState } from 'react'
import { ChevronDown, Layers, ScanSearch } from 'lucide-react'
import { Link } from 'react-router-dom'
import { overlap, pct, type RiskSummary } from './summary'
import type { Coverage, Exposure, Portfolio } from './types'

const labels = { companies: '底层公司', sectors: '行业集中', pair: '两项重合', coverage: '穿透明细' }
type Tab = keyof typeof labels
const keyOf = (r: Coverage) => r.currency + ':' + r.symbol
const coverageLabel = { direct:'直接持有', full:'完整清单', partial:'部分清单', future:'晚于估值日，未采用', unknown:'缺少匹配资料' }
const label = (c:Exposure) => c.name===c.symbol ? c.symbol : c.name+' · '+c.symbol
const old = (day:string,asOf:string) => Date.parse(day)-Date.parse(asOf)>30*86400000

function Allocation({data}:{data:RiskSummary}) {
  const segments = [
    {label:'已识别公司',value:data.known,fill:'var(--accent)'},
    {label:'未穿透',value:data.unknown,fill:'var(--pr-amber)'},
    {label:'现金',value:data.cash,fill:'var(--pr-cash)'},
  ]
  let start = 0
  return <div className="pr-weight">
    <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
      {segments.map(s=>{
        const x = start
        start += s.value
        return <rect key={s.label} x={x} width={Math.max(0,s.value)} height={1} fill={s.fill}/>
      })}
    </svg>
    <div>{segments.map(s=><span key={s.label}>{s.label} <b>{pct(s.value)}</b></span>)}</div>
  </div>
}

function Companies({data,shock}:{data:RiskSummary;shock:number}) {
  const [query,setQuery] = useState('')
  const [only,setOnly] = useState(false)
  const [limit,setLimit] = useState(10)
  const q = query.trim().toUpperCase()
  const matches = (only?data.repeated:data.companies).filter(c=>
    [c.symbol,c.name,c.sector??'',...c.sources.map(s=>s.symbol),...(c.listings??[]).map(x=>x.name)].some(text=>text.toUpperCase().includes(q)))
  return <>
    <div className="pr-tools">
      <input type="search" aria-label="搜索底层公司、行业或持仓代码" placeholder="公司、行业或来源代码" value={query}
        onChange={e=>{setQuery(e.target.value);setLimit(10)}}/>
      <label><input type="checkbox" checked={only} onChange={()=>{setOnly(!only);setLimit(10)}}/> 只看多处持有</label>
      <small>{matches.length} 家</small>
    </div>
    {!matches.length && <p className="pr-empty">{q?'没有匹配的公司。':only?'已识别部分没有多处持有的公司。':'尚无可识别的公司，请查看穿透明细。'}</p>}
    {matches.slice(0,limit).map(c=><details key={c.key} className="pr-detail">
      <summary>
        <span><b>{label(c)}</b><small>{c.sector || '行业未分类'} · {c.sources.length} 个来源{c.listings && ' · 跨市场'}</small></span>
        <span className="pr-split"><small>直接 {pct(c.direct)}　基金 {pct(c.indirect)}</small>
          <progress aria-hidden="true" max={data.companies[0].weight} value={c.weight}/></span>
        <span className="pr-number"><strong>{pct(c.weight)}</strong><small>损失 {pct(c.weight*shock)}</small></span>
        <ChevronDown size={16} aria-hidden="true"/>
      </summary>
      <div className="pr-parts">{(c.listings ?? [c]).map(row=><section key={row.key}>
        {c.listings && <strong>{{cn:'A 股',hk:'港股',us:'美股'}[row.key.slice(0,2)]} · {row.symbol}　{pct(row.weight)}</strong>}
        {row.sources.map(s=><div key={s.currency+s.symbol}>
          <span>{s.symbol} · {s.currency}　{s.viaFund?'基金持有':'直接持有'}</span><b>{pct(s.weight)}</b>
        </div>)}
      </section>)}
      {c.evidence && <small>配对依据　{c.evidence.includes('ah.rows') && '东方财富 A/H 股比价表 '}
        {c.evidence.match(/https:\/\/www\.sec\.gov\/[a-zA-Z0-9_/.%-]+/)?.map(url=>
          <a key={url} href={url} target="_blank" rel="noopener noreferrer">SEC 披露文件 ↗</a>)}
      </small>}</div>
    </details>)}
    {matches.length>limit && <button className="pr-more" onClick={()=>setLimit(limit+30)}>再看 {Math.min(30,matches.length-limit)} 家</button>}
  </>
}

function Sectors({data,shock}:{data:RiskSummary;shock:number}) {
  return <>
    <p className="pr-note">已分类 {pct(data.classified)}，已识别但行业未分类 {pct(data.unclassified)}。按公司库行业原名汇总，各市场分类粒度有差异。</p>
    {data.sectors.map(row=><details className="pr-detail" key={row.name}>
      <summary>
        <span><b>{row.name}</b><small>{row.companies.length} 家公司</small></span>
        <span className="pr-split"><small>最大成分 {row.companies[0].symbol}</small>
          <progress aria-hidden="true" max={data.sectors[0].weight} value={row.weight}/></span>
        <span className="pr-number"><strong>{pct(row.weight)}</strong><small>损失 {pct(row.weight*shock)}</small></span>
        <ChevronDown size={16} aria-hidden="true"/>
      </summary>
      <div className="pr-parts">{row.companies.map(c=><div key={c.key}><span>{label(c)}</span><b>{pct(c.weight)}</b></div>)}</div>
    </details>)}
    {!data.sectors.length && <p className="pr-empty">没有可归类的行业数据。</p>}
  </>
}

function Pair({data}:{data:RiskSummary}) {
  const rows = data.coverage.filter(c=>c.covered>0)
  const [a,setA] = useState(rows[0] && keyOf(rows[0]))
  const [b,setB] = useState(rows[1] && keyOf(rows[1]))
  const parts = useMemo(()=>overlap(data,a,b),[a,b,data])
  if (rows.length<2) return <p className="pr-empty">至少需要两项能识别底层公司的持仓，才能比较重合。</p>
  const options = rows.map(c=><option key={keyOf(c)} value={keyOf(c)}>{c.symbol} · {c.currency}（{pct(c.weight)}）</option>)
  return <>
    <div className="pr-pair">
      <label>持仓一<select value={a} onChange={e=>{if(e.target.value===b)setB(a);setA(e.target.value)}}>{options}</select></label>
      <label>持仓二<select value={b} onChange={e=>{if(e.target.value===a)setA(b);setB(e.target.value)}}>{options}</select></label>
    </div>
    <p><b>已知重合占总资产 {pct(parts.reduce((sum,p)=>sum+p.weight,0))}</b>　共同持有 {parts.length} 家公司</p>
    <p className="pr-note">逐家公司取两边占总资产权重的较小值，再相加。各配对存在交集，请勿累加。未披露部分可能增加重合。</p>
    <div className="pr-parts">{parts.map(p=><div key={p.company.key}><span>{label(p.company)}</span><b>{pct(p.weight)}</b></div>)}</div>
  </>
}

function CoverageList({data,asOf}:{data:RiskSummary;asOf:string}) {
  return <>
    <p className="pr-note">按持仓代码列出占总资产的比例。仅使用不晚于估值日的基金清单。清单内未识别成分和剩余权重均计入未穿透。</p>
    {data.coverage.map(c=><div className="pr-coverage" key={keyOf(c)}>
      <span><b>{c.symbol}{c.symbol!=='未识别' && ' · '+c.currency}</b>　{pct(c.weight)}
        <small>{c.name && <>{c.name} · </>}{coverageLabel[c.kind]}{c.count!==undefined && ' · '+c.count+' 家公司'}
          {c.asOf && <> · <time dateTime={c.asOf}>{c.asOf}</time></>}{c.asOf && old(asOf,c.asOf) && ' · 早于估值日超过 30 天'}</small>
        {c.reportedCount && <small>原表 {c.reportedCount} 项{c.unparsedCount ? ' · 未识别 '+c.unparsedCount+' 项' : ''}{c.tailRoundedCount ? ' · 披露为 0.00% 的 '+c.tailRoundedCount+' 项不估算' : ''}</small>}
        {c.source && c.currency==='USD' && <small><a href={c.source} target="_blank" rel="noopener noreferrer">核对发行人持仓 ↗</a></small>}
        {c.source && c.currency==='CNY' && <small>{c.reportedCount ? '中报或年报股票明细' : '季报前十大'} · <a href={'https://fundf10.eastmoney.com/ccmx_'+c.symbol.replace(/[^0-9]/g,'')+'.html'} target="_blank" rel="noopener noreferrer">核对基金持仓 ↗</a></small>}</span>
      <span className="pr-number">已识别 {pct(c.covered)}<small>未穿透 {pct(Math.max(0,c.weight-c.covered))}</small></span>
    </div>)}
  </>
}

export function RiskReport({data,portfolio,sectorAsOf}:{data:RiskSummary;portfolio:Portfolio;sectorAsOf:string|null}) {
  const [tab,setTab] = useState<Tab>('companies')
  const [drop,setDrop] = useState(20)
  const largest = data.companies[0], sector = data.sectors[0]
  const dates = data.coverage.flatMap(c=>c.asOf && c.kind!=='future'?[c.asOf]:[]).sort()
  const lagged = dates.length>0 && old(portfolio.asOf,dates[0])
  const future = data.coverage.some(c=>c.kind==='future')
  return <>
    <section className="pr-box pr-overview">
      <h2><Layers size={19} aria-hidden="true"/>合并后的集中度</h2>
      <div className="pr-kpis">
        <div>最大公司占比<strong>{largest?pct(largest.weight):'—'}</strong><small>{largest?label(largest):'暂无已知公司'}</small></div>
        <div>前五大公司合计<strong>{largest?pct(data.topFive):'—'}</strong><small>已识别 {data.companies.length} 家公司</small></div>
        <div>多处持有的公司<strong>{largest?pct(data.multiWeight):'—'}</strong><small>{data.repeated.length} 家有多个来源</small></div>
        <div>最大行业占比<strong>{sector?pct(sector.weight):'—'}</strong><small>{sector?.name??'暂无行业分类'}</small></div>
      </div>
      {data.repeated.length>0 && <p className="pr-finding">{label(data.repeated[0])} 通过 {data.repeated[0].sources.map(s=>s.symbol).join('、')} 持有，合计占总资产 <b>{pct(data.repeated[0].weight)}</b>。多处持有合计按公司计一次。</p>}
      <Allocation data={data}/>
      <div className="pr-note">
        {dates.length>0 && <p>基金持仓日 {dates[0]}{dates.at(-1)!==dates[0] && ' 至 '+dates.at(-1)}{dates.some(d=>d!==portfolio.asOf) && ' · 与估值日有差异，仅作近似估算'}{lagged && ' · 部分清单已超过 30 天'}</p>}
        {future && <p>有基金清单晚于估值日，已排除穿透。</p>}
        {data.unknown>1e-10 && <p>未穿透部分可能包含相同公司或行业，实际集中度可能更高。<button onClick={()=>{setTab('coverage');document.getElementById('pr-analysis')?.scrollIntoView({block:'start'})}}>核对来源 ↓</button></p>}
      </div>
    </section>
    <section className="pr-box">
      <h2 id="pr-analysis"><ScanSearch size={19} aria-hidden="true"/>风险来自哪里</h2>
      <div className="pr-switch" role="group" aria-label="风险分析视图">
        {(Object.keys(labels) as Tab[]).map(k=><button key={k} aria-pressed={tab===k} onClick={()=>setTab(k)}>{labels[k]}</button>)}
      </div>
      {(tab==='companies'||tab==='sectors') && <div className="pr-shock">
        <label>假设单个{tab==='companies'?'公司':'行业'}下跌
          <select value={drop} onChange={e=>setDrop(Number(e.target.value))}>{[10,20,30,50].map(v=><option key={v} value={v}>{v}%</option>)}</select>
        </label>
        <small>每行单独测算对总资产的影响。其余资产和汇率保持不变，仅计已知敞口。</small>
      </div>}
      {tab==='companies' && <Companies data={data} shock={drop/100}/>}
      {tab==='sectors' && <Sectors data={data} shock={drop/100}/>}
      {tab==='pair' && <Pair key={data.coverage.filter(c=>c.covered>0).map(keyOf).join(',')} data={data}/>}
      {tab==='coverage' && <CoverageList data={data} asOf={portfolio.asOf}/>}
    </section>
    <details className="pr-box pr-method">
      <summary>计算口径与数据来源</summary>
      <p>以含现金的人民币总资产为分母。每家公司合计直接持股和各基金权重乘以该公司在基金中的占比。多处持有统计经两条及以上路径持有的公司全部权重，已包含在总资产内。</p>
      <p>美元 ETF 按交易代码匹配，采用<Link to="/invest/tech-etf-compare">科技 ETF 对比</Link>中的完整或部分清单，不用同指数基金代替。仅展开一层。直接持股按交易币种和代码识别，美股已知类别股合并，跨市场证券仅按明确的上市对照关系合并。行业分类不一致时优先采用所持 A 股、港股、美股中首个有分类的市场。</p>
      <p>境内 ETF 采用天天基金披露的季报前十大股票或中报、年报股票明细，按基金净值占比穿透。日期为报告截止日，不代表当日已经发布。其余持仓保持未知。同一公司在其他市场的报价不会用于填补历史行情。</p>
      <p>行业按站内公司库{sectorAsOf && '（'+sectorAsOf+'）'}的当前分类展示，不还原历史行业变更。单项压力测算不模拟联动、衍生品杠杆或交易成本。</p>
    </details>
  </>
}
