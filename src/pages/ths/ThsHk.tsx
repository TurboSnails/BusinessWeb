// 同花顺 · 港股通与AH（/ths-mood/hk）：南向资金、AH 溢价、港股通持股、港股卖空。公开来源、收盘后数据。
import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import PlainCard, { type PlainRow } from '../../components/PlainCard'
import PlainFold from '../../components/PlainFold'
import { Badge, Callout, EmptyState, LoadError, Page, Segmented, Stat, StatGrid } from '../../components/ui'
import { PageTitle } from '../../components/ui/PageTabs'
import ThsTabs, { THS_DISCLAIMER } from '../../features/ths-tabs/ThsTabs'
import MoodChart from '../../features/market-mood/MoodChart'
import StockTable, { type Col } from '../../features/kpl-daban/StockTable'
import MoreRows from '../../features/ths-plain/MoreRows'
import { METHOD, SKIPPED, ahFxLine, asThsHk, hkd, hkdYi, signed, sumLast, tone, type AhRow, type HoldRow, type ShortRow, type ThsHkData, type TopTrade } from '../../features/ths-hk/model'
import { loadDataJson } from '../../utils/dataJson'
import { glueNumbers } from '../../utils/plainWrap'
import { monthDay } from '../../utils/monthDay'
import '../../styles/market-mood.css'
import '../../styles/kpl-daban.css'
import '../../styles/ths-hk.css'

const southRanges = [{ id: '20', label: '20 日' }, { id: '60', label: '60 日' }, { id: '250', label: '250 日' }]
const indexRanges = [{ id: '1', label: '近 1 年' }, { id: '3', label: '近 3 年' }]
const asOfLine = (d: string): string => `数据日期：${d}（收盘后）`
const price = (x: number | null, d = 2): string => (x === null ? '—' : x.toFixed(d))

const topCols: Array<Col<TopTrade>> = [
  { key: 'rank', label: '排名', num: true, render: r => r.rank, sort: r => -r.rank },
  { key: 'net', label: '净买入', num: true, render: r => hkd(r.net, true), sort: r => r.net, cls: r => tone(r.net) },
  { key: 'buy', label: '买入', num: true, render: r => hkd(r.buy), sort: r => r.buy },
  { key: 'sell', label: '卖出', num: true, render: r => hkd(r.sell), sort: r => r.sell },
  { key: 'total', label: '成交额', num: true, render: r => hkd(r.total), sort: r => r.total },
]
type AhView = AhRow & { code: string }
const ahCols: Array<Col<AhView>> = [
  { key: 'premium', label: 'A 股溢价率', num: true, render: r => signed(r.premium, 2, '%'), sort: r => r.premium, cls: r => tone(r.premium) },
  { key: 'aPrice', label: 'A 股价（元）', num: true, render: r => price(r.aPrice), sort: r => r.aPrice },
  { key: 'aPct', label: 'A 涨跌', num: true, render: r => signed(r.aPct, 2, '%'), sort: r => r.aPct, cls: r => tone(r.aPct) },
  { key: 'hPrice', label: 'H 股价（港元）', num: true, render: r => price(r.hPrice, 3), sort: r => r.hPrice },
  { key: 'hPct', label: 'H 涨跌', num: true, render: r => signed(r.hPct, 2, '%'), sort: r => r.hPct, cls: r => tone(r.hPct) },
  { key: 'aCode', label: 'A 股代码', render: r => r.aCode, sort: r => r.aCode },
]
const holdCols: Array<Col<HoldRow>> = [
  { key: 'ratio', label: '持股比例', num: true, render: r => (r.ratio === null ? '—' : `${r.ratio.toFixed(2)}%`), sort: r => r.ratio },
  { key: 'ratioChg', label: '比例变化', num: true, render: r => signed(r.ratioChg, 3, ' pp'), sort: r => r.ratioChg, cls: r => tone(r.ratioChg) },
  { key: 'cap', label: '持股市值', num: true, render: r => hkd(r.cap), sort: r => r.cap },
  { key: 'capChg', label: '持股市值变动', num: true, render: r => hkd(r.capChg, true), sort: r => r.capChg, cls: r => tone(r.capChg) },
  { key: 'pct', label: '当日涨跌', num: true, render: r => signed(r.pct, 2, '%'), sort: r => r.pct, cls: r => tone(r.pct) },
  { key: 'industry', label: '行业', render: r => r.industry ?? '—' },
]
const labelTone = { 较高: 'warm', 正常: 'neutral', 较低: 'muted' } as const
const shortCols: Array<Col<ShortRow>> = [
  { key: 'ratio', label: '卖空比例', num: true, render: r => `${r.ratio.toFixed(2)}%`, sort: r => r.ratio },
  { key: 'label', label: '相对历史', render: r => (r.label ? <Badge tone={labelTone[r.label]}>{r.label}</Badge> : '样本不足'), sort: r => r.pctile },
  { key: 'pctile', label: '分位 / 样本', num: true, render: r => (r.pctile === null ? `— / ${r.n} 日` : `${r.pctile.toFixed(1)} / ${r.n} 日`), sort: r => r.pctile },
  { key: 'short', label: '卖空额', num: true, render: r => hkd(r.short), sort: r => r.short },
  { key: 'turnover', label: '成交额', num: true, render: r => hkd(r.turnover), sort: r => r.turnover },
]

/** 南向净额换成买卖说法 */
const southWord = (x: number | null): string => x === null ? '算不出来' : `${x < 0 ? '净卖出' : '净买入'} ${hkdYi(Math.abs(x), false)}港元`
/** 恒生 AH 溢价指数：100 表示两边一样贵 */
const ahWord = (close: number): string => Math.round(close) === 100 ? '两边差不多贵' : `A 股约${close > 100 ? '贵' : '便宜'} ${Math.round(Math.abs(close - 100))}%`

function Summary({ data }: { data: ThsHkData }): JSX.Element {
  const { south, ah, holdings, short } = data
  const net = south ? south.history[south.history.length - 1].net : null
  const rows: PlainRow[] = [
    { id: 'south', label: south ? glueNumbers(`${monthDay(south.asOf)}内地买卖`) : '内地买卖', word: southWord(net), tone: 'mid' },
    { id: 'south20', label: '内地钱近 20 天', word: south ? southWord(sumLast(south.history, 20)) : '这次没拿到', tone: 'mid' },
    { id: 'ah', label: '同一公司两地比价', word: ah ? ahWord(ah.index.stats.close) : '这次没拿到', tone: 'mid' },
    { id: 'short', label: '卖空占港股成交额', word: short ? `${short.market.ratio.toFixed(2)}%` : '这次没拿到', tone: 'mid' },
    { id: 'hold', label: holdings?.ratioUp[0] ? '持股比例增加最多' : '内地持股', word: holdings?.ratioUp[0]?.name ?? (holdings ? '当天没有股票的持股比例上升' : '当天持股数据还没拿到'), tone: 'mid' },
  ]
  const dates = [['内地买卖', south?.asOf], ['两地比价', ah?.asOf], ['持股', holdings?.asOf], ['卖空', short?.asOf]].filter(x => x[1]).map(([k, v]) => `${k} ${v}`).join('。')
  return <PlainCard testId="ths-hk-summary"
    title="这页看内地资金怎样买卖港股。"
    action="你不用跟着买卖。"
    rows={rows}
    note={dates ? `各项日期可能不同。${dates}。卖空是先借股票卖出，再买回来还。` : '当天的数据还没拿到。'} />
}

function SouthSection({ data }: { data: NonNullable<ThsHkData['south']> }): JSX.Element {
  const [range, setRange] = useState('60')
  const last = data.history[data.history.length - 1]
  const shown = data.history.slice(-Number(range))
  return (
    <PlainFold id="ths-hk-south" title="南向资金（港股通）" plain={`内地的钱通过港股通买卖港股：近 60 天${southWord(sumLast(data.history, 60))}。`}>
      <p className="mm-method">{asOfLine(data.asOf)}</p>
      <StatGrid className="th-stats">
        <Stat label="南向净买入" value={<span className={tone(last.net)}>{hkdYi(last.net)}</span>} sub="港元" />
        <Stat label="港股通（沪）" value={<span className={tone(last.netSh)}>{hkdYi(last.netSh)}</span>} />
        <Stat label="港股通（深）" value={<span className={tone(last.netSz)}>{hkdYi(last.netSz)}</span>} />
        <Stat label="近 20 日累计" value={<span className={tone(sumLast(data.history, 20))}>{hkdYi(sumLast(data.history, 20))}</span>} />
        <Stat label="近 60 日累计" value={<span className={tone(sumLast(data.history, 60))}>{hkdYi(sumLast(data.history, 60))}</span>} />
        <Stat label="南向成交额" value={hkdYi(last.turnover, false)} />
      </StatGrid>
      <Segmented items={southRanges} value={range} onChange={setRange} label="南向历史范围" />
      <MoodChart label="南向资金每日净买入" kind="bar" colorBy="sign" points={shown.map(d => ({ date: d.date, value: d.net === null ? null : d.net / 1e8 }))} format={v => `${v.toFixed(2)} 亿港元`} refs={[{ value: 0, label: '零' }]} />
      <p className="mm-method">{METHOD.south}</p>
      <p className="mm-method">{METHOD.top10}</p>
      <div className="th-split">
        {([['港股通（沪）十大成交股', data.top10.sh], ['港股通（深）十大成交股', data.top10.sz]] as const).map(([title, rows]) => (
          <div key={title}>
            <h3 className="th-sub">{title}</h3>
            {rows ? <MoreRows total={rows.length} unit="只"><StockTable label={title} rows={rows} cols={topCols} initial={{ key: 'rank', dir: 'desc' }} /></MoreRows> : <p className="mm-empty">当日该通道休市</p>}
          </div>
        ))}
      </div>
    </PlainFold>
  )
}

function AhSection({ data }: { data: NonNullable<ThsHkData['ah']> }): JSX.Element {
  const [years, setYears] = useState('1')
  const { history, stats } = data.index
  const lastDate = history[history.length - 1].date
  const from = `${Number(lastDate.slice(0, 4)) - Number(years)}${lastDate.slice(4)}`
  const valid = data.rows.filter(r => r.premium !== null)
  const discount = valid.filter(r => (r.premium as number) < 0).length
  return (
    <PlainFold id="ths-hk-ah" title="AH 溢价" plain={`同一家公司在内地（A 股）和香港（H 股）两个价：按恒生指数算，${ahWord(stats.close)}。`}>
      <p className="mm-method">{asOfLine(data.asOf)} · {ahFxLine(data.fx)}</p>
      <h3 className="th-sub">恒生沪深港通 AH 股溢价指数（HSAHP）</h3>
      <StatGrid className="th-stats">
        <Stat label="最新收盘" value={stats.close.toFixed(2)} sub={data.index.asOf} />
        <Stat label="近 1 年均值" value={price(stats.y1.mean)} sub={stats.y1.pctile === null ? '历史不足' : `当前处于 ${stats.y1.pctile.toFixed(1)}% 分位`} />
        <Stat label="近 3 年均值" value={price(stats.y3.mean)} sub={stats.y3.pctile === null ? '历史不足' : `当前处于 ${stats.y3.pctile.toFixed(1)}% 分位`} />
        <Stat label="A 股折价的 AH 股" value={`${discount} / ${valid.length}`} sub="溢价率 < 0 的只数" />
      </StatGrid>
      <Segmented items={indexRanges} value={years} onChange={setYears} label="AH 溢价指数范围" />
      <MoodChart label="恒生 AH 股溢价指数走势" points={history.filter(r => r.date > from).map(r => ({ date: r.date, value: r.close }))} format={v => v.toFixed(2)} refs={[{ value: 100, label: 'A、H 同价' }]} />
      <p className="mm-method">{METHOD.ahIndex}</p>
      <h3 className="th-sub">全部 AH 股（{data.rows.length} 只，点表头排序）</h3>
      <MoreRows total={data.rows.length} unit="只"><StockTable label="AH 股溢价列表" rows={data.rows.map(r => ({ ...r, code: r.hCode }))} cols={ahCols} initial={{ key: 'premium', dir: 'desc' }} /></MoreRows>
      <p className="mm-method">{METHOD.ah}</p>
    </PlainFold>
  )
}

function HoldingsSection({ data }: { data: NonNullable<ThsHkData['holdings']> }): JSX.Element {
  return (
    <PlainFold id="ths-hk-holdings" title="港股通持股变化" plain={data.ratioUp[0] ? `内地投资者手里的港股：${data.ratioUp[0].name}的持股比例加得最多。` : '内地投资者手里的港股：当天没有持股比例增加的。'}>
      <p className="mm-method">持股日期：{data.asOf} · 共 {data.count} 只。「pp」是百分点。</p>
      <p className="mm-method">{METHOD.holdings}</p>
      <h3 className="th-sub">持股比例增加 Top {data.ratioUp.length}</h3>
      <MoreRows total={data.ratioUp.length} unit="只"><StockTable label="港股通持股比例增加排行" rows={data.ratioUp} cols={holdCols} initial={{ key: 'ratioChg', dir: 'desc' }} empty="当日没有持股比例增加的个股" /></MoreRows>
      <h3 className="th-sub">持股比例减少 Top {data.ratioDown.length}</h3>
      <MoreRows total={data.ratioDown.length} unit="只"><StockTable label="港股通持股比例减少排行" rows={data.ratioDown} cols={holdCols} initial={{ key: 'ratioChg', dir: 'asc' }} empty="当日没有持股比例减少的个股" /></MoreRows>
      <h3 className="th-sub">南向重仓（持股市值 Top {data.top.length}）</h3>
      <MoreRows total={data.top.length} unit="只"><StockTable label="港股通持股市值排行" rows={data.top} cols={holdCols} initial={{ key: 'cap', dir: 'desc' }} /></MoreRows>
    </PlainFold>
  )
}

function ShortSection({ data }: { data: NonNullable<ThsHkData['short']> }): JSX.Element {
  return (
    <PlainFold id="ths-hk-short" title="港股卖空" plain={`卖空是借股票来卖、赌它跌。全市场成交里占 ${data.market.ratio.toFixed(2)}%。`}>
      <p className="mm-method">{asOfLine(data.asOf)}</p>
      <StatGrid className="th-stats">
        <Stat label="全市场卖空占比" value={`${data.market.ratio.toFixed(2)}%`} />
        <Stat label="卖空成交额" value={hkd(data.market.short)} sub="港元" />
        <Stat label="市场总成交额" value={hkd(data.market.turnover)} sub="港元" />
      </StatGrid>
      <MoodChart label="港股全市场卖空占比走势" points={data.history.map(d => ({ date: d.date, value: d.ratio }))} format={v => `${v.toFixed(2)}%`} />
      <p className="mm-method">历史自 {data.since} 起（HKEX 日报表存档可得的最早日期），之后每天累积。</p>
      <h3 className="th-sub">卖空比例最高的 {data.top.length} 只股票</h3>
      <MoreRows total={data.top.length} unit="只"><StockTable label="港股卖空比例排行" rows={data.top} cols={shortCols} initial={{ key: 'ratio', dir: 'desc' }} /></MoreRows>
      <p className="mm-method">{METHOD.short}</p>
      <p className="mm-method">{METHOD.shortLabel}</p>
    </PlainFold>
  )
}

export default function ThsHk(): JSX.Element {
  const [data, setData] = useState<ThsHkData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const retry = () => { setLoading(true); setError(null); setData(null); setAttempt(n => n + 1) }
  useEffect(() => {
    const controller = new AbortController()
    loadDataJson<unknown>('ths-tab-hk.json', { signal: controller.signal, fresh: attempt > 0 })
      .then((body: unknown) => {
        if (controller.signal.aborted) return
        const parsed = asThsHk(body)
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
    <Page className="mm-page th-page tp-page">
      <PageTitle>同花顺 · 港股通与AH</PageTitle>
      <ThsTabs />
      <p className="mm-disclaimer">{THS_DISCLAIMER}</p>
      {loading ? <p role="status">正在读取港股通与 AH 数据…</p> : error ? (
        <LoadError reason="港股通与AH这份读数现在拿不到。" detail={error} onRetry={retry} />
      ) : !data ? <EmptyState title="暂无港股通与AH数据">收盘后完整采集成功再更新；数据文件缺失、不可用或格式异常时不展示。</EmptyState> : <>
        <Summary data={data} />
        {data.south ? <SouthSection data={data.south} /> : <EmptyState title="南向资金暂缺">来源未返回完整数据。</EmptyState>}
        {data.ah ? <AhSection data={data.ah} /> : <EmptyState title="AH 溢价暂缺">来源未返回完整数据。</EmptyState>}
        {data.holdings ? <HoldingsSection data={data.holdings} /> : <EmptyState title="港股通持股暂缺">来源未返回完整数据。</EmptyState>}
        {data.short ? <ShortSection data={data.short} /> : <EmptyState title="港股卖空暂缺">来源未返回完整数据。</EmptyState>}
        <PlainFold id="ths-hk-notes" note title="口径与未做的部分" plain="数据从哪里来、哪些没做。">
        <p className="mm-method">对照同花顺 App 的南下资金、AH 溢价分析、港股通持股与卖空比例异动。港股交易日历与 A 股不同，四块数据各自标注日期；恒指等指数行情见 <Link to="/pulse">股市热力图</Link> 与 <Link to="/monitor">宏观温度</Link>。</p>
        <p className="mm-method">采集时间：{new Date(data.generatedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })}（北京）。某一块当天采集失败时沿用上一次的结果，以该块标注的日期为准。</p>
        <Callout title="口径与未做的部分">
          <ul className="th-skip">{SKIPPED.map(([what, why]) => <li key={what}><strong>{what}</strong>：{why}</li>)}</ul>
          <p>本页只陈列公开统计，不构成任何买卖依据。</p>
        </Callout>
        <p className="mm-method">公开来源：{data.sources.map(s => <React.Fragment key={s.url}><a href={s.url} target="_blank" rel="noreferrer">{s.label}</a>{' '}</React.Fragment>)}</p>
        </PlainFold>
      </>}
    </Page>
  )
}
