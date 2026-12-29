// 开盘啦 · 资金：公开行情的盘后统计，不接入开盘啦接口。
// 完整榜 kpl-funds.json（旧排行归档）与曲线 kpl-funds-history.json 分源并行；任一失败仍展示另一侧。
import React, { useEffect, useState } from 'react'
import { EmptyState, LoadError, Page, Segmented, TableWrap } from '../../components/ui'
import PlainCard, { type PlainRow } from '../../components/PlainCard'
import MoodFold from '../../features/market-mood/MoodFold'
import Short from '../../features/kpl-event-plain/Short'
import { cnDay, yuan } from '../../features/kpl-event-plain/text'
import { PageTitle } from '../../components/ui/PageTabs'
import KplTabs, { KPL_DISCLAIMER } from '../../features/market-mood/KplTabs'
import MoodChart from '../../features/market-mood/MoodChart'
import {
  asKplFunds,
  asKplFundsHistory,
  money,
  percent,
  resolveFundsView,
  tone,
  type FlowRow,
  type FundsResolved,
} from '../../features/kpl-funds/model'
import { loadDataJson } from '../../utils/dataJson'
import '../../styles/market-mood.css'
import '../../styles/kpl-funds.css'
import '../../styles/kpl-event-plain.css'

const ranges = [{ id: '20', label: '20 日' }, { id: '60', label: '60 日' }, { id: 'all', label: '全部' }]

type SideError = { kind: 'full' | 'history'; message: string }

function RankingTable({ id, rows, title, label, asOf, industry = false }: { id: string; rows: FlowRow[]; title: string; label: string; asOf: string; industry?: boolean }): JSX.Element {
  // 新浪口径不分超大单、大单：整列为空时不显示这两列
  const split = rows.some(r => r.superLarge !== null || r.large !== null)
  const first = rows[0]
  return <MoodFold id={id} half={!split} title={title} plain={first ? `第一名是${first.name}${first.main === null ? '' : `，${first.main < 0 ? '净卖出' : '净买入'} ${yuan(first.main)}`}（${cnDay(asOf)}的排行）。` : '这次没有排行。'}
    description={`归档 ${asOf}`}>
    <Short total={rows.length} unit={industry ? '个行业' : '只'}><TableWrap label={`${label} · 归档 ${asOf}`} stickyFirst>
      <table className="mm-table kf-table">
        <thead><tr>{[industry ? '行业板块' : '名称代码', '涨幅', '主力净额', '主力净占比', ...(split ? ['超大单', '大单'] : []), '成交额', ...(!industry ? ['行业'] : [])].map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>{rows.map(r => <tr key={r.code}>
          <th scope="row">{r.name}<small>{industry && r.code.startsWith('sw2_') ? '申万二级' : r.code}</small></th>
          <td className={`num ${tone(r.pct)}`}>{percent(r.pct)}</td>
          <td className={`num ${tone(r.main)}`}>{money(r.main)}</td>
          <td className={`num ${tone(r.mainRatio)}`}>{percent(r.mainRatio)}</td>
          {split && <td className={`num ${tone(r.superLarge)}`}>{money(r.superLarge)}</td>}
          {split && <td className={`num ${tone(r.large)}`}>{money(r.large)}</td>}
          <td className="num">{r.amount === null ? '—' : `${(r.amount / 1e8).toFixed(2)} 亿`}</td>
          {!industry && <td>{r.industry || '—'}</td>}
        </tr>)}</tbody>
      </table>
    </TableWrap></Short>
  </MoodFold>
}

/* ---------- 最上面的大白话 ---------- */
function Verdict({ view }: { view: FundsResolved }): JSX.Element {
  const latest = view.history.at(-1)
  const action = '这是按每笔成交大小估出来的数，看不出到底是谁在买卖。看个热闹就好，不是买入信号。'
  if (!latest || latest.main === null) return <PlainCard testId="kf-verdict" tone="missing" title="还没有今天的数据" action={action} rows={[]} />
  const flow = (x: number | null): string => (x === null ? '没取到' : `${x < 0 ? '净卖出' : '净买入'} ${yuan(x)}`)
  const recent = view.history.slice(-5).filter(d => d.main !== null)
  const out = recent.filter(d => (d.main as number) < 0).length
  const r = view.rankings
  const old = r && r.asOf !== view.historyAsOf ? `（${cnDay(r.asOf)}的）` : ''
  const industry = (id: string, label: string, row: FlowRow | undefined): PlainRow[] => (row ? [{ id, label: `${label}${old}`, word: row.name, tone: 'mid' }] : [])
  const rows: PlainRow[] = [
    { id: 'small', label: '小单这一边', word: flow(latest.small), tone: 'mid' },
    { id: 'recent', label: `最近 ${recent.length} 天的大单`, word: `${out} 天流出、${recent.length - out} 天流入`, tone: 'mid' },
    ...industry('in', '钱进得最多的行业', r?.industries.inflow[0]),
    ...industry('out', '钱出得最多的行业', r?.industries.outflow[0]),
  ]
  return <PlainCard testId="kf-verdict" action={action} rows={rows}
    title={`${cnDay(view.historyAsOf)}：大单资金（主力资金）整体${latest.main < 0 ? '流出' : '流入'} ${yuan(latest.main)}`} />
}

function loadSide<T>(name: string, parse: (body: unknown) => T | null, signal: AbortSignal, fresh: boolean): Promise<{ ok: true; data: T } | { ok: false; message: string }> {
  return loadDataJson<unknown>(name, { signal, fresh })
    .then((body: unknown) => {
      const parsed = parse(body)
      return parsed ? { ok: true as const, data: parsed } : { ok: false as const, message: `${name} 格式不对` }
    })
    .catch((e: unknown) => ({ ok: false as const, message: e instanceof Error ? e.message : '网络错误' }))
}

export default function KplFunds(): JSX.Element {
  const [view, setView] = useState<FundsResolved | null>(null)
  const [sideErrors, setSideErrors] = useState<SideError[]>([])
  const [loading, setLoading] = useState(true)
  const [attempt, setAttempt] = useState(0)
  const [range, setRange] = useState('60')
  const retry = () => { setLoading(true); setView(null); setSideErrors([]); setAttempt(n => n + 1) }
  useEffect(() => {
    const controller = new AbortController()
    const fresh = attempt > 0
    void Promise.all([
      loadSide('kpl-funds.json', asKplFunds, controller.signal, fresh),
      loadSide('kpl-funds-history.json', asKplFundsHistory, controller.signal, fresh),
    ]).then(([fullRes, histRes]) => {
      if (controller.signal.aborted) return
      const full = fullRes.ok ? fullRes.data : null
      const hist = histRes.ok ? histRes.data : null
      const errors: SideError[] = []
      if (!fullRes.ok) errors.push({ kind: 'full', message: fullRes.message })
      if (!histRes.ok) errors.push({ kind: 'history', message: histRes.message })
      setSideErrors(errors)
      setView(resolveFundsView(full, hist))
    }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [attempt])

  const bothFailed = !loading && !view
  const latest = view?.history.at(-1)
  const history = view ? range === 'all' ? view.history : view.history.slice(-Number(range)) : []
  const rankings = view?.rankings

  return (
    <Page className="mm-page kf-page">
      <PageTitle>开盘啦 · 资金</PageTitle>
      <KplTabs />
      <p className="mm-disclaimer">{KPL_DISCLAIMER}</p>
      {loading ? <p role="status">正在读取盘后资金…</p> : bothFailed ? (
        <LoadError reason="盘后资金这份读数现在拿不到。" detail={sideErrors.map(e => e.message).join('；') || '双源均失败'} onRetry={retry} />
      ) : !view || !latest ? <>
        <PlainCard testId="kf-verdict" tone="missing" title="还没有今天的数据" action="收盘后再来看。" rows={[]} />
        <EmptyState title="暂无盘后资金数据">收盘后完整采集成功再更新；数据文件缺失、不可用或格式异常时不展示排行。</EmptyState>
      </> : <>
        {sideErrors.length > 0 && (
          <p className="mm-method kf-partial" role="status">
            {sideErrors.map(e => e.kind === 'full' ? `暂时无法读取排行，仍可查看沪深资金走势。` : `暂时无法读取最新资金走势，以下为存档数据。`).join(' ')}
            {' '}<button type="button" className="tool-btn" onClick={retry}>重试</button>
          </p>
        )}
        <Verdict view={view} />
        {rankings && view.rankingsNote && <p className="mm-method kf-archive" role="note">{view.rankingsNote}</p>}
        <div className="kep-stack">
          <MoodFold id="kf-market" title="沪深两市的大额订单，买得多还是卖得多？" defaultOpen
            plain={latest.main === null ? '当天没取到大单数字。' : `${cnDay(view.historyAsOf)}大单合计${latest.main < 0 ? '净卖出' : '净买入'} ${yuan(latest.main)}。`}
            description="只算沪深两市。正数是买得多，负数是卖得多。金额按亿元算。">
            <dl className="kf-summary">{([['大单和超大单合计', latest.main], ['其中：超大单', latest.superLarge], ['其中：大单', latest.large], ['中单净额', latest.medium], ['小单净额', latest.small]] as const).map(([label, value]) => <div key={label} className={label.startsWith('其中') ? 'kf-part' : undefined}><dt>{label}</dt><dd className={tone(value)}><span className="nowrap-unit">{money(value)}</span></dd></div>)}</dl>
            <Segmented items={ranges} value={range} onChange={setRange} label="历史范围" />
            <MoodChart label="沪深主力资金净流入历史走势" points={history.map(d => ({ date: d.date, value: d.main === null ? null : d.main / 1e8 }))} format={v => `${v.toFixed(2)} 亿`} refs={[{ value: 0, label: '零净流入' }]} />
            <p className="mm-method">曲线显示每日净额，缺失日期留空。正值为净流入，负值为净流出。</p>
          </MoodFold>
          {rankings && <>
            <RankingTable id="kf-stock-in" title="大单净买入最多的股票" label="个股主力净流入 Top 30" asOf={rankings.asOf} rows={rankings.stocks.inflow} />
            <RankingTable id="kf-stock-out" title="大单净卖出最多的股票" label="个股主力净流出 Top 30" asOf={rankings.asOf} rows={rankings.stocks.outflow} />
            <RankingTable id="kf-industry-in" title="大单净买入最多的行业" label="行业板块净流入 Top 15" asOf={rankings.asOf} rows={rankings.industries.inflow} industry />
            <RankingTable id="kf-industry-out" title="大单净卖出最多的行业" label="行业板块净流出 Top 15" asOf={rankings.asOf} rows={rankings.industries.outflow} industry />
          </>}
          <MoodFold id="kf-about" note title="这些数怎么来的" plain="大单、小单是数据公司按每笔成交大小估出来的。">
            <p className="mm-method kf-dates" role="status">
              <span>曲线 / 当日摘要：{view.historyAsOf}{view.historyFrom === 'full' && '（沿用存档）'}</span>
              <span>采集：{new Date(view.historyGeneratedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })}（北京）</span>
              {rankings ? <span>个股与行业排行：{rankings.asOf}（盘后存档）</span> : <span>个股与行业排行暂不可用</span>}
            </p>
            <p className="mm-method">仅展示盘后主力资金。主力资金是数据供应商按成交单规模划分的估算，不代表可识别的机构账户资金；主力净额为大单与超大单净额之和。异动、对倒、压单、托单需要盘中逐笔或委托簿数据，本页暂不提供。</p>
            {rankings && (rankings.rankingSource?.id === 'sina'
              ? <p className="mm-method">排行为新浪财经口径：个股主力净额取新浪个股资金流向，行业为申万二级行业、按成分股主力净额合计，净占比为主力净额占成交额的百分比。新浪不拆分超大单与大单。上方曲线为东方财富口径，两家的「主力」划分不同，数值不要直接相加或比较。两端排行按主力净额排序，不代表全市场加总。</p>
              : <p className="mm-method">个股榜覆盖沪深京 A 股；行业榜为供应商行业分类。净占比为主力净额占成交额的百分比；超大单、大单列均为净额。两端排行按主力净额排序，不代表全市场加总。</p>)}
            <p className="mm-method">公开来源：{view.sources.map(s => <React.Fragment key={s.url}><a href={s.url} target="_blank" rel="noreferrer">{s.label}</a>{' '}</React.Fragment>)}</p>
          </MoodFold>
        </div>
        {!rankings && <EmptyState title="个股 / 行业排行暂不可用">{view.rankingsNote || '完整榜文件缺失或格式异常时不展示排行。'}</EmptyState>}
      </>}
    </Page>
  )
}
