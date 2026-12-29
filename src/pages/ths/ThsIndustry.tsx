// 同花顺 · 行业景气（/ths-mood/industry）：对照同花顺「AI 板块景气度」与指数「贡献度」，用公开数据自建行业景气表和成分股贡献排行，盘后更新。
import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import PlainCard, { type PlainRow } from '../../components/PlainCard'
import PlainFold from '../../components/PlainFold'
import { EmptyState, LoadError, Page, Segmented, TableWrap } from '../../components/ui'
import { PageTitle } from '../../components/ui/PageTabs'
import ThsTabs, { THS_DISCLAIMER } from '../../features/ths-tabs/ThsTabs'
import StockTable, { type Col } from '../../features/kpl-daban/StockTable'
import MoreRows from '../../features/ths-plain/MoreRows'
import { METHOD, asThsIndustry, fix, pct, signedPct, signedPts, tone, type ContribIndex, type ContribStock, type IndustryRow, type ThsIndustryData } from '../../features/ths-industry/model'
import { loadDataJson } from '../../utils/dataJson'
import { monthDay } from '../../utils/monthDay'
import '../../styles/market-mood.css'
import '../../styles/kpl-daban.css'
import '../../styles/ths-industry.css'


const IND_COLS: Array<Col<IndustryRow>> = [
  { key: 'score', label: '景气得分', num: true, render: r => fix(r.score, 1), sort: r => r.score },
  { key: 'l1', label: '一级行业', render: r => r.l1Name, sort: r => r.l1Code },
  { key: 'npYoy', label: '净利润同比', num: true, render: r => signedPct(r.npYoy, 1), sort: r => r.npYoy, cls: r => tone(r.npYoy) },
  { key: 'revYoy', label: '营收同比', num: true, render: r => signedPct(r.revYoy, 1), sort: r => r.revYoy, cls: r => tone(r.revYoy) },
  { key: 'roe', label: 'ROE', num: true, render: r => pct(r.roe, 2), sort: r => r.roe },
  { key: 'ret20', label: '近 20 日', num: true, render: r => signedPct(r.ret20), sort: r => r.ret20, cls: r => tone(r.ret20) },
  { key: 'ret60', label: '近 60 日', num: true, render: r => signedPct(r.ret60), sort: r => r.ret60, cls: r => tone(r.ret60) },
  { key: 'pe', label: 'PE(TTM)', num: true, render: r => fix(r.pe), sort: r => r.pe },
  { key: 'peP5', label: 'PE 5 年分位', num: true, render: r => pct(r.peP5), sort: r => r.peP5 },
  { key: 'peP10', label: 'PE 10 年分位', num: true, render: r => pct(r.peP10), sort: r => r.peP10 },
  { key: 'pb', label: 'PB', num: true, render: r => fix(r.pb), sort: r => r.pb },
  { key: 'pbP5', label: 'PB 5 年分位', num: true, render: r => pct(r.pbP5), sort: r => r.pbP5 },
  { key: 'dy', label: '股息率', num: true, render: r => pct(r.dy, 2), sort: r => r.dy },
  { key: 'cons', label: '公司数', num: true, render: r => (r.cons === null ? '—' : String(r.cons)), sort: r => r.cons },
]

const STOCK_COLS: Array<Col<ContribStock>> = [
  { key: 'points', label: '贡献点数', num: true, render: r => signedPts(r.points), sort: r => r.points, cls: r => tone(r.points) },
  { key: 'pct', label: '涨跌幅', num: true, render: r => signedPct(r.pct), sort: r => r.pct, cls: r => tone(r.pct) },
  { key: 'weight', label: '估算权重', num: true, render: r => `${fix(r.weight, 2)}%${r.est ? '*' : ''}`, sort: r => r.weight },
  { key: 'industry', label: '中证一级行业', render: r => r.industry ?? '—' },
]

const byScore = (data: ThsIndustryData): IndustryRow[] => data.industry.rows.filter(r => r.score !== null).sort((a, b) => (b.score as number) - (a.score as number))

function Summary({ data }: { data: ThsIndustryData }): JSX.Element {
  const ranked = byScore(data)
  const main = data.contribution[0]
  const rows: PlainRow[] = [
    ...data.contribution.slice(0, 2).map(c => ({ id: c.code, label: `${c.name}当天`, word: signedPct(c.changePct), tone: 'mid' as const })),
    { id: 'up', label: `拉${main.name}最多`, word: main.up[0]?.name ?? '没有', tone: 'mid' },
    { id: 'down', label: `拖${main.name}最多`, word: main.down[0]?.name ?? '没有', tone: 'mid' },
    { id: 'low', label: '打分最低的行业', word: ranked.length ? ranked[ranked.length - 1].name : '—', tone: 'mid' },
  ]
  return <PlainCard testId="ths-industry-summary"
    title={ranked.length ? `行业打分最高的是${ranked.slice(0, 3).map(r => r.name).join('、')}` : '行业分数这次算不出来'}
    action="分数只是按已经公布的财报和股价算的旧账，不是买入信号。"
    rows={rows}
    note="分数是本站自己打的，看公司利润、收入的增长和赚钱能力。「拉」和「拖」指让指数涨得多、跌得多的股票。" />
}

function IndustryCard({ data }: { data: ThsIndustryData }): JSX.Element {
  const ind = data.industry
  const [l1, setL1] = useState('all')
  const groups = [...new Map(ind.rows.map(r => [r.l1Code, r.l1Name])).entries()]
  const rows = l1 === 'all' ? ind.rows : ind.rows.filter(r => r.l1Code === l1)
  const best = byScore(data)[0]
  return <PlainFold id="ths-industry-table" title="行业景气表" defaultOpen plain={best ? `${ind.rows.length} 个行业里，${best.name}分数最高（${fix(best.score, 1)}）。` : '分数这次算不出来。'}>
    <p className="mm-method">中证行业二级 {ind.rows.length} 个行业 · 财务 {ind.periodLabel} · 点表头排序。同比是跟去年同期比，ROE 是股东的钱一年赚了百分之几，PE / PB 是股价相当于利润 / 家底的几倍。</p>
    <Segmented items={[{ id: 'all', label: '全部' }, ...groups.map(([id, label]) => ({ id, label }))]} value={l1} onChange={setL1} label="一级行业筛选" />
    <div className="kd-roomy"><MoreRows total={rows.length} unit="个行业"><StockTable label="行业景气表" rows={rows} cols={IND_COLS} initial={{ key: 'score', dir: 'desc' }} /></MoreRows></div>
    <p className="mm-method">想看哪个行业这几天涨得多，去 <Link to="/sector-rotation">板块轮动</Link>；想看行业里有哪些公司，去 <Link to="/industry-landscape">产业格局</Link>。</p>
  </PlainFold>
}

function ContribView({ c }: { c: ContribIndex }): JSX.Element {
  return <>
    <dl className="ti-summary">
      <div><dt>{c.name}</dt><dd className={tone(c.change)}>{fix(c.close)}</dd><small className={tone(c.change)}>{signedPts(c.change)} 点 · {signedPct(c.changePct)}</small></div>
      <div><dt>估算合计</dt><dd className={tone(c.estSum)}>{signedPts(c.estSum)}</dd><small>与实际相差 {signedPts(c.residual)} 点</small></div>
      <div><dt>上涨 / 下跌成分</dt><dd>{c.upCount} / {c.downCount}</dd><small>共 {c.constituents} 只{c.missing ? `，${c.missing} 只无当日涨跌` : ''}</small></div>
    </dl>
    <h3 className="ti-sub">拉动前 {c.up.length}</h3>
    <MoreRows key={`c.up-${c.code}`} total={c.up.length} unit="只"><StockTable label={`${c.name} 拉动指数前 ${c.up.length}`} rows={c.up} cols={STOCK_COLS} empty="当日没有正贡献成分" /></MoreRows>
    <h3 className="ti-sub">拖累前 {c.down.length}</h3>
    <MoreRows key={`c.down-${c.code}`} total={c.down.length} unit="只"><StockTable label={`${c.name} 拖累指数前 ${c.down.length}`} rows={c.down} cols={STOCK_COLS} empty="当日没有负贡献成分" /></MoreRows>
    <h3 className="ti-sub">按中证一级行业汇总</h3>
    <MoreRows key={c.code} total={c.industries.length} unit="个行业"><TableWrap label={`${c.name} 行业贡献汇总`}>
      <table className="mm-table ti-table">
        <thead><tr>{['行业', '贡献点数', '估算权重', '成分数'].map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>{c.industries.map(i => <tr key={i.name}><th scope="row">{i.name}</th><td className={`num ${tone(i.points)}`}>{signedPts(i.points)}</td><td className="num">{fix(i.weight, 2)}%</td><td className="num">{i.count}</td></tr>)}</tbody>
      </table>
    </TableWrap></MoreRows>
    <p className="mm-method">权重：{c.weightNote}。{c.weightSource === 'cni' ? '标 * 的权重为按流通市值分配的估算值。' : ''}{c.check ? ` 中证官网公布了该指数当日前 ${c.check.listed} 名贡献，其中 ${c.check.matched} 只与本站估算对上，最大偏差 ${fix(c.check.maxDiff)} 点。` : ''}</p>
  </>
}

function ContribCard({ data }: { data: ThsIndustryData }): JSX.Element {
  const [code, setCode] = useState(data.contribution[0].code)
  const c = data.contribution.find(x => x.code === code) ?? data.contribution[0]
  const main = data.contribution[0]
  return <PlainFold id="ths-industry-contribution" title="指数贡献度" plain={`${monthDay(data.asOf)}${main.name} ${signedPct(main.changePct)}，看是哪些股票拉的、拖的。`}>
    <p className="mm-method">{data.asOf} 收盘，成分股对指数涨跌点数的贡献（估算）</p>
    <Segmented items={data.contribution.map(x => ({ id: x.code, label: x.name }))} value={c.code} onChange={setCode} label="贡献度指数" />
    <ContribView c={c} />
    <p className="mm-method">{METHOD.contribution}</p>
    <p className="mm-method">{METHOD.weights}</p>
  </PlainFold>
}

export default function ThsIndustry(): JSX.Element {
  const [data, setData] = useState<ThsIndustryData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const retry = () => { setLoading(true); setError(null); setData(null); setAttempt(n => n + 1) }
  useEffect(() => {
    const controller = new AbortController()
    loadDataJson<unknown>('ths-tab-industry.json', { signal: controller.signal, fresh: attempt > 0 })
      .then((body: unknown) => {
        if (controller.signal.aborted) return
        const parsed = asThsIndustry(body)
        if (!parsed) { setError('数据文件格式不对'); setData(null); return }
        setData(parsed)
        setError(null)
      })
      .catch((e: unknown) => {
        if (controller.signal.aborted) return
        setData(null)
        setError(e instanceof Error ? e.message : '网络错误')
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [attempt])
  return (
    <Page className="mm-page ti-page tp-page">
      <PageTitle>同花顺 · 行业景气</PageTitle>
      <ThsTabs />
      <p className="mm-disclaimer">{THS_DISCLAIMER}</p>
      {loading ? <p role="status">正在读取行业景气数据…</p> : error ? (
        <LoadError reason="行业景气这份读数现在拿不到。" detail={error} onRetry={retry} />
      ) : !data ? <EmptyState title="暂无行业景气数据">收盘后完整采集成功再更新；数据文件缺失、不可用或格式异常时不展示。</EmptyState> : <>
        <p className="mm-method">数据日期：{data.asOf}（收盘后）</p>
        <Summary data={data} />
        <IndustryCard data={data} />
        <ContribCard data={data} />
        <PlainFold id="ths-industry-notes" note title="口径与未纳入项" plain={`分数怎么打的；另有 ${METHOD.skipped.length} 项数据没做。`}>
          <p className="mm-method">采集时间：{new Date(data.generatedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })}（北京）。得分、分位与贡献均为历史统计描述，不构成投资建议。</p>
          <p className="mm-method ti-formula">{METHOD.score(data.method)}</p>
          <p className="mm-method">{METHOD.returns}</p>
          <p className="mm-method">{METHOD.valuation}</p>
          <p className="mm-method">{METHOD.percentile(data.industry.historyFrom, data.industry.historySamples)}</p>
          <p className="mm-method">{METHOD.finance(data.industry.periodLabel, data.industry.priorPeriod, data.method.roeMinAbs, data.method.coverage)}</p>
          <ul className="ti-list">{METHOD.skipped.map(s => <li key={s}>{s}</li>)}</ul>
          <p className="mm-method">站内相关：<Link to="/sector-rotation">板块轮动</Link> · <Link to="/industry-landscape">产业格局</Link> · <Link to="/industry-etf">ETF 清单</Link> · <Link to="/ths-mood/market">同花顺 · 市场</Link>。</p>
          <p className="mm-method">公开来源：{data.sources.map((s, i) => <React.Fragment key={s.url}>{i ? '、' : ''}<a href={s.url} target="_blank" rel="noreferrer">{s.label}</a></React.Fragment>)}。</p>
        </PlainFold>
      </>}
    </Page>
  )
}
