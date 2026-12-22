import { useMemo, useState } from 'react'
import { ArrowDownRight, ChevronDown, Layers, ScanSearch, TriangleAlert } from 'lucide-react'
import { Link } from 'react-router-dom'
import { overlap, pct, type RiskSummary } from './summary'
import type { Coverage, Exposure, Portfolio } from './types'

const labels = { companies: '底层公司', sectors: '行业集中', pair: '两项重合', coverage: '穿透明细' }
type Tab = keyof typeof labels
const keyOf = (r: Coverage) => r.currency + ':' + r.symbol
const coverageLabel = { direct:'直接持有', full:'完整清单', partial:'部分清单', future:'晚于估值日，未采用', unknown:'缺少匹配资料', rejected:'持仓数据异常，未穿透' }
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

type DropControl = {drop:number;setDrop:(value:number)=>void}
function Shock({type,example,drop,setDrop}:DropControl & {type:'公司'|'行业';example?:{name:string;symbol?:string;weight:number}}) {
  return <div className="pr-shock">
    <label>假设单个{type}下跌
      <select value={drop} onChange={e=>setDrop(Number(e.target.value))}>{[10,20,30,50].map(v=><option key={v} value={v}>{v}%</option>)}</select>
    </label>
    <span aria-live="polite">{example ? <>以 {example.symbol??example.name} 为例，总资产减少 <b>{pct(example.weight*drop/100)}</b></> : '当前没有可测算的已知敞口'}</span>
    <small>每行独立测算，其他资产和汇率不变。仅计已知敞口，损失不可累加。条形长度以该类最大持仓为基准。</small>
  </div>
}

type Focus = 'all' | 'top' | 'repeat' | 'gaps' | 'sector'
function Companies({data,drop,setDrop,initial,symbol}:DropControl & {data:RiskSummary;initial:Focus;symbol?:string}) {
  const [query,setQuery] = useState(symbol??'')
  const [exact,setExact] = useState(!!symbol)
  const [only,setOnly] = useState(initial==='repeat')
  const [top,setTop] = useState(initial==='top')
  const [limit,setLimit] = useState(10)
  const q = query.trim().toUpperCase()
  const matches = (top?data.companies.slice(0,5):data.companies).filter(c=>
    (!only || c.sources.length>1) && (exact ? c.symbol===symbol : [c.symbol,c.name,c.sector??'',...c.sources.map(s=>s.symbol),...(c.listings??[]).map(x=>x.name)].some(text=>text.toUpperCase().includes(q))))
  function reset() {
    setQuery('')
    setExact(false)
    setOnly(false)
    setTop(false)
    setLimit(10)
  }
  return <>
    <Shock type="公司" example={matches[0]} drop={drop} setDrop={setDrop}/>
    <div className="pr-tools">
      <input type="search" aria-label="搜索底层公司、行业或持仓代码" placeholder="公司、行业或来源代码" value={query}
        onChange={e=>{setQuery(e.target.value);setExact(false);setLimit(10)}}/>
      <label><input type="checkbox" checked={only} onChange={()=>{setOnly(!only);setLimit(10)}}/> 只看多处持有</label>
      <button className="pr-filter" aria-pressed={top} onClick={()=>{setTop(!top);setLimit(10)}}>前五大</button>
      <small>{matches.length} 家</small>
      {(q || top || only) && <button className="pr-clear" onClick={reset}>清除筛选</button>}
    </div>
    {!matches.length && <p className="pr-empty">{q?'没有匹配的公司。':only?'已识别部分没有多处持有的公司。':'尚无可识别的公司，请查看穿透明细。'}</p>}
    {matches.slice(0,limit).map(c=><details key={c.key} className="pr-detail" data-repeat={c.sources.length>1} open={exact && c.symbol===symbol}>
      <summary>
        <span><b>{label(c)}</b><small>{c.sector || '行业未分类'} · {c.sources.length} 个来源{c.listings && ' · 跨市场'}</small></span>
        <span className="pr-split"><small><span>直接 {pct(c.direct)}</span>　<span>基金 {pct(c.indirect)}</span></small>
          <svg viewBox="0 0 100 1" preserveAspectRatio="none" aria-hidden="true">
            <rect width={100*c.direct/data.companies[0].weight} height="1" fill="var(--pr-blue)"/>
            <rect x={100*c.direct/data.companies[0].weight} width={100*c.indirect/data.companies[0].weight} height="1" fill="var(--pr-violet)"/>
          </svg></span>
        <span className="pr-number"><strong>{pct(c.weight)}</strong><small>损失 {pct(c.weight*drop/100)}</small></span>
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

function Sectors({data,shock,inspect,expand}:{data:RiskSummary;shock:number;inspect:(symbol:string)=>void;expand:boolean}) {
  return <>
    <p className="pr-note">已分类 {pct(data.classified)}，已识别但行业未分类 {pct(data.unclassified)}。按公司库行业原名汇总，各市场分类粒度有差异。</p>
    {data.sectors.map((row,i)=><details className="pr-detail" key={row.name} open={expand && i===0}>
      <summary>
        <span><b>{row.name}</b><small>{row.companies.length} 家公司</small></span>
        <span className="pr-split"><small>最大成分 {row.companies[0].symbol}</small>
          <progress aria-hidden="true" max={data.sectors[0].weight} value={row.weight}/></span>
        <span className="pr-number"><strong>{pct(row.weight)}</strong><small>损失 {pct(row.weight*shock)}</small></span>
        <ChevronDown size={16} aria-hidden="true"/>
      </summary>
      <div className="pr-parts">{row.companies.map(c=><div key={c.key}><button className="pr-inspect" onClick={()=>inspect(c.symbol)}>{label(c)} ↗</button><b>{pct(c.weight)}</b></div>)}</div>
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
    <p className="pr-shared"><b>已知重合占总资产 {pct(parts.reduce((sum,p)=>sum+p.weight,0))}</b>　共同持有 {parts.length} 家公司</p>
    <p className="pr-note">逐家公司取两边占总资产权重的较小值，再相加。各配对存在交集，请勿累加。未披露部分可能增加重合。</p>
    <div className="pr-parts">{parts.map(p=><div key={p.company.key}><span>{label(p.company)}</span><b>{pct(p.weight)}</b></div>)}</div>
  </>
}

function CoverageList({data,asOf,initial}:{data:RiskSummary;asOf:string;initial:Focus}) {
  const [onlyGaps,setGaps] = useState(initial==='gaps')
  const gaps = data.coverage.filter(c=>c.weight-c.covered>1e-10).sort((a,b)=>(b.weight-b.covered)-(a.weight-a.covered))
  return <>
    <p className="pr-note">按持仓代码列出占总资产的比例。仅使用不晚于估值日的基金清单。清单内未识别成分和剩余权重均计入未穿透。</p>
    <div className="pr-meta">
      <button className="pr-filter" aria-pressed={onlyGaps} onClick={()=>setGaps(!onlyGaps)}>只看未完全穿透 · {gaps.length} 项</button>
      <b>未穿透合计 {pct(data.unknown)}</b>
    </div>
    {onlyGaps && !gaps.length && <p>当前持仓均已穿透。</p>}
    {(onlyGaps?gaps:data.coverage).map(c=><div className="pr-coverage" data-gap={c.weight-c.covered>1e-10} key={keyOf(c)}>
      <span><b>{c.symbol}{c.symbol!=='未识别' && ' · '+c.currency}</b>　{pct(c.weight)}
        <small>{c.name && <>{c.name} · </>}{coverageLabel[c.kind]}{c.reason && ' · '+c.reason}{c.count!==undefined && ' · '+c.count+' 家公司'}
          {c.asOf && <> · <time dateTime={c.asOf}>{c.asOf}</time></>}{c.asOf && old(asOf,c.asOf) && ' · 早于估值日超过 30 天'}</small>
        {c.reportedCount && <small>原表 {c.reportedCount} 项{c.unparsedCount ? ' · 未识别 '+c.unparsedCount+' 项' : ''}{c.tailRoundedCount ? ' · 披露为 0.00% 的 '+c.tailRoundedCount+' 项不估算' : ''}</small>}
        {c.source && c.currency==='USD' && <small><a href={c.source} target="_blank" rel="noopener noreferrer">核对发行人持仓 ↗</a></small>}
        {c.source && c.currency==='CNY' && <small>{c.reportedCount ? '中报或年报股票明细' : '季报前十大'} · <a href={'https://fundf10.eastmoney.com/ccmx_'+c.symbol.replace(/[^0-9]/g,'')+'.html'} target="_blank" rel="noopener noreferrer">核对基金持仓 ↗</a></small>}</span>
      <span className="pr-number">已识别 {pct(c.covered)}<small>未穿透 {pct(Math.max(0,c.weight-c.covered))}</small></span>
    </div>)}
  </>
}

export function RiskReport({data,portfolio,sectorAsOf,separate=false}:{data:RiskSummary;portfolio:Portfolio;sectorAsOf:string|null;separate?:boolean}) {
  const [view,setView] = useState<{tab:Tab;focus:Focus;revision:number;symbol?:string}>({tab:'companies',focus:'all',revision:0})
  const {tab,focus,symbol,revision} = view
  function show(next:Tab,filter:Focus='all',target?:string) {
    setView(prev=>({tab:next,focus:filter,symbol:target,revision:prev.revision+1}))
    requestAnimationFrame(()=>{
      const heading=document.getElementById('pr-analysis')
      heading?.focus({preventScroll:true})
      heading?.scrollIntoView?.({block:'start'})
    })
  }
  const [drop,setDrop] = useState(20)
  const largest = data.companies[0], sector = data.sectors[0]
  const dates = data.coverage.flatMap(c=>c.asOf && c.kind!=='future' && c.kind!=='rejected'?[c.asOf]:[]).sort()
  const lagged = dates.length>0 && old(portfolio.asOf,dates[0])
  const rejected = data.coverage.filter(c=>c.kind==='rejected').reduce((sum,c)=>sum+c.weight,0)
  // 数据异常的基金在页面上方单独提示，这里只说其余部分
  const missing = data.unknown-rejected
  const future = data.coverage.some(c=>c.kind==='future')
  return <>
    <section className="pr-box pr-overview">
      <div className="pr-meta">
        <h2><Layers size={19} aria-hidden="true"/>{separate?'按市场分开的集中度':'合并后的集中度'}</h2>
        <small>占总资产比例 · 点击指标查看明细</small>
      </div>
      <div className="pr-kpis">
        <button onClick={()=>show('companies','all',largest?.symbol)} disabled={!largest}>
          最大公司占比<ArrowDownRight size={15}/><strong>{largest?pct(largest.weight):'—'}</strong><small>{largest?label(largest):'暂无已知公司'}</small>
        </button>
        <button onClick={()=>show('companies','top')} disabled={!largest}>
          前五大公司合计<ArrowDownRight size={15}/><strong>{largest?pct(data.topFive):'—'}</strong><small>已识别 {data.companies.length} 家公司</small>
        </button>
        <button onClick={()=>show('companies','repeat')} disabled={!largest}>
          多处持有的公司<ArrowDownRight size={15}/><strong>{largest?pct(data.multiWeight):'—'}</strong><small>{data.repeated.length} 家有多个来源</small>
        </button>
        <button onClick={()=>show('sectors','sector')} disabled={!sector}>
          最大行业占比<ArrowDownRight size={15}/><strong>{sector?pct(sector.weight):'—'}</strong><small>{sector?.name??'暂无行业分类'}</small>
        </button>
      </div>
      {data.repeated.length>0 && <p className="pr-shared"><b>{label(data.repeated[0])}</b> 通过 {data.repeated[0].sources.map(s=>s.symbol).join('、')} 持有，合计占总资产 <b>{pct(data.repeated[0].weight)}</b>。{separate?'当前按上市市场分别统计。':'同一公司在合计中只计一次。'}</p>}
      <Allocation data={data}/>
      <div className="pr-note pr-caveat">
        {dates.length>0 && <p>基金持仓日 {dates[0]}{dates.at(-1)!==dates[0] && ' 至 '+dates.at(-1)}{dates.some(d=>d!==portfolio.asOf) && ' · 与估值日有差异，仅作近似估算'}{lagged && ' · 部分清单已超过 30 天'}</p>}
        {future && <p>有基金清单晚于估值日，已排除穿透。</p>}
        {missing>1e-10 && <p className="pr-gaps"><TriangleAlert size={16} aria-hidden="true"/>
          <span>{rejected>0?'其余持仓还有':'还有'} <b>{pct(missing)}</b> 未穿透，实际集中度可能更高。</span>
          <button onClick={()=>show('coverage','gaps')}>核对来源 ↓</button></p>}
      </div>
    </section>
    <section className="pr-box pr-analysis">
      <h2 id="pr-analysis" tabIndex={-1}><ScanSearch size={19} aria-hidden="true"/>风险来自哪里</h2>
      <div className="pr-switch" role="group" aria-label="风险分析视图">
        {(Object.keys(labels) as Tab[]).map(k=><button key={k} aria-pressed={tab===k} onClick={()=>{if(tab!==k)setView({tab:k,focus:'all',revision:0})}}>{labels[k]}</button>)}
      </div>
      {tab==='sectors' && <Shock type="行业" example={sector} drop={drop} setDrop={setDrop}/>}
      {tab==='companies' && <Companies key={revision} initial={focus} symbol={symbol} data={data} drop={drop} setDrop={setDrop}/>}
      {tab==='sectors' && <Sectors key={revision} expand={focus==='sector'} inspect={code=>show('companies','all',code)} data={data} shock={drop/100}/>}
      {tab==='pair' && <Pair key={data.coverage.filter(c=>c.covered>0).map(keyOf).join(',')} data={data}/>}
      {tab==='coverage' && <CoverageList key={revision} initial={focus} data={data} asOf={portfolio.asOf}/>}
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
