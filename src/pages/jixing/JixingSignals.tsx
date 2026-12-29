// 今天几星 · 牛熊信号板（/jixing/signals）：定量估值与市场情绪指标，各给当前值、历史分位与本站自定信号，公开数据收盘后更新。
import React, { useEffect, useState } from 'react'
import { Details } from '../../components/ui/Details'
import { Link } from 'react-router-dom'
import { ChevronDown } from 'lucide-react'
import { Badge, EmptyState, LoadError, Page } from '../../components/ui'
import { PageTitle } from '../../components/ui/PageTabs'
import JixingTabs, { JIXING_DISCLAIMER } from '../../features/jixing-tabs/JixingTabs'
import { SampleFootnote, StatusBadge } from '../../features/jixing-tabs/StatusBadge'
import MoodChart from '../../features/market-mood/MoodChart'
import { METHOD, asJixingSignals, fmt, pct, signalTone, type Indicator, type JixingSignalsData, type Signal } from '../../features/jixing-signals/model'
import { erpVariantNote } from '../../features/macro/indicatorRegistry'
import { JixingPlain, HowTo } from '../../features/jixing-plain/JixingPlain'
import { signalsPlain } from '../../features/jixing-plain/plain'
import PlainFold from '../../components/PlainFold'
import { useMore } from '../../features/kpl-board/plain'
import { loadDataJson } from '../../utils/dataJson'
import { monthDay } from '../../utils/monthDay'
import '../../styles/market-mood.css'
import '../../styles/jixing-signals.css'

const ym = (d: string): string => `${d.slice(2, 4)}/${Number(d.slice(5, 7))}`
const unitText = (i: Indicator, v: number | null): string => (v === null ? '—' : `${fmt(v, i.digits)}${i.unit === '%' ? '%' : ` ${i.unit}`}`)

/** 名字是术语，行里用几个字说清它在量什么 */
const HINTS: Partial<Record<string, string>> = {
  buffett: '股市总市值比全国一年产出', erp: '股票赚钱率比国债利息高多少', pb: '股价是公司家底的几倍', trM2: '股市比市面上的钱涨得快还是慢',
  margin: '借钱买的股票占多少', amount: '一天买卖了多少钱', ipoBroken: '新股第一天跌破发行价的比例', funds: '当月新发了多少股票基金', accounts: '当月新开户多少',
}

function Row({ i }: { i: Indicator }): JSX.Element {
  const [open, setOpen] = useState(false)
  const when = i.month ? `${i.month}（月度）` : monthDay(i.date)
  const win = i.pct === null ? (i.window ? `${i.window}样本不足` : '不计算分位') : `${i.window}分位 ${pct(i.pct)}`
  const rank = i.pct === null ? win : `比${/^\d/.test(i.window ?? '') ? ' ' : ''}${i.window} ${pct(i.pct)} 的时候高`
  const hint = HINTS[i.id]
  return <li className="jsg-item">
    <Details foldId={`signal-${i.id}`} onToggle={e => setOpen(e.currentTarget.open)}>
      <summary className="summary-plain jsg-item__summary">
        <span className="jsg-item__head">
          <h3 className="jsg-item__name">{i.name}</h3>
          <span className="jsg-item__tag">
            {i.signal === '低估' || i.signal === '正常' || i.signal === '高估'
              ? <StatusBadge status={i.signal} />
              : i.signal ? <Badge tone={signalTone(i.signal)}>{i.signal}</Badge> : <Badge tone="muted">不判</Badge>}
            <ChevronDown className="jsg-item__icon" size={16} aria-hidden="true" />
          </span>
        </span>
        <span className="jsg-item__value"><strong>{unitText(i, i.value)}</strong><span>{when}</span><span>{rank}</span></span>
      </summary>
      <div className="jsg-item__body">
        {hint ? <p className="jsg-item__hint">这项在看：{hint}。</p> : null}
        <p className="jsg-item__pct">{win}{i.start ? `（${i.start} 起，${i.n} 个样本）` : ''}{i.pct === null ? '' : '。分位就是比百分之几的时候高。'}</p>
        {i.extra.length ? <dl className="jsg-item__extra">{i.extra.map(e => <div key={e.label}><dt>{e.label}</dt><dd>{e.value}</dd></div>)}</dl> : null}
        <SampleFootnote><b>规则：</b>{i.rule}</SampleFootnote>
        {i.note ? <SampleFootnote>{i.note}</SampleFootnote> : null}
        {i.id === 'erp' ? <SampleFootnote>{erpVariantNote('csi-all-share')}</SampleFootnote> : null}
        {(i.id === 'erp' || i.id === 'pb') ? <p className="jx-links"><Link to="/jixing">今日星级中的同口径输入</Link></p> : null}
        {open ? <MoodChart label={`${i.name} 历史`} points={i.history.map(([date, value]) => ({ date, value }))} format={v => fmt(v, Math.min(i.digits, 2))} tipFormat={v => unitText(i, v)} tick={ym} /> : null}
      </div>
    </Details>
  </li>
}

/** 一组指标里各种信号各有几项，说成一句话 */
function tally(items: Indicator[], words: Array<[Signal, string]>): string {
  if (!items.length) return '本组暂无数据'
  const none = items.filter(i => !i.signal).length
  return `${items.length} 项里${words.map(([s, w]) => `${w} ${items.filter(i => i.signal === s).length} 项`).join('、')}${none ? `，不判 ${none} 项` : ''}`
}
const PRICE_WORDS: Array<[Signal, string]> = [['低估', '便宜'], ['正常', '一般'], ['高估', '贵']]
const MOOD_WORDS: Array<[Signal, string]> = [['偏牛', '偏热'], ['中性', '不冷不热'], ['偏熊', '偏冷']]

function Group({ id, title, description, words, items }: { id: string; title: string; description: string; words: Array<[Signal, string]>; items: Indicator[] }): JSX.Element {
  return <PlainFold id={id} title={title} plain={`${tally(items, words)}。`} defaultOpen>
    <p className="mm-method jsg-desc">{description}每项附规则和历史图。</p>
    {items.length ? <ul className="jsg-list">{items.map(i => <Row key={i.id} i={i} />)}</ul> : <p className="mm-empty">本组暂无数据</p>}
  </PlainFold>
}

const INDICATOR_NAMES: Partial<Record<string, string>> = {
  buffett: '巴菲特指标',
  erp: '股债性价比',
  pb: '沪深市场 PB 分位',
  trM2: '中证全指全收益 / M2',
  margin: '融资余额 / 流通市值',
  amount: '两市成交额',
  ipo: '新股上市数与破发率',
  ipoCount: '新股上市数',
  ipoBroken: '新股破发率',
  funds: '新成立偏股型基金',
  accounts: '新增投资者（上交所）',
}

function SummaryLine({ data }: { data: JixingSignalsData }): JSX.Element {
  const s = data.summary
  const errorIds = data.errors.map(error => error.split('：', 1)[0])
  const missing = data.missing.filter(id => !errorIds.includes(id))
  const updateNotes = [
    ...data.errors.map((error, i) => {
      const id = errorIds[i]
      return (INDICATOR_NAMES[id] ?? id) + error.slice(id.length)
    }),
    ...missing.map(id => INDICATOR_NAMES[id] ?? id),
  ]
  return <PlainFold id="jsg-summary" half title="信号计数" plain={updateNotes.length ? `有 ${updateNotes.length} 项这次没更新，点开看是哪几项。` : '各项都按时更新了；点开看估值、情绪各几项。'}>
    <p className="mm-method">数据日 {data.asOf}（收盘后更新）</p>
    <ul className="jsg-summary">
      <li><span>估值类</span> 低估 <b>{s.低估}</b> · 正常 <b>{s.正常}</b> · 高估 <b>{s.高估}</b></li>
      <li><span>情绪类</span> 偏牛 <b>{s.偏牛}</b> · 中性 <b>{s.中性}</b> · 偏熊 <b>{s.偏熊}</b>{s.none ? ` · 不判 ${s.none}` : ''}</li>
    </ul>
    <ul className="jx-links">
      <li><Link to="/jixing">今日星级</Link></li>
      <li><Link to="/jixing/table">估值表</Link></li>
    </ul>
    <SampleFootnote>{METHOD.signals}</SampleFootnote>
    {updateNotes.length ? <SampleFootnote>本次未更新的指标：{updateNotes.join('；')}。</SampleFootnote> : null}
  </PlainFold>
}

function News({ news }: { news: NonNullable<JixingSignalsData['news']> }): JSX.Element {
  const { shown, button } = useMore(news, 3)
  const latest = news[0]
  return <PlainFold id="jsg-news" half title="市场消息" plain={latest ? `共 ${news.length} 条政策消息，最新一条是 ${Number(latest.date.slice(0, 4))} 年 ${monthDay(latest.date)}的。` : '暂无整理的市场消息。'}>
    {latest ? (
      <ol className="jsg-news">
        {shown.map(n => (
          <li key={`${n.date}-${n.url}`}>
            <time dateTime={n.date}>{n.date}</time>
            <a href={n.url} target="_blank" rel="noreferrer">{n.title}</a>
            <span className="jsg-news__src">{n.source}</span>
          </li>
        ))}
      </ol>
    ) : <p className="mm-empty">暂无整理的市场消息。</p>}
    {button}
    <SampleFootnote>{METHOD.news}</SampleFootnote>
  </PlainFold>
}

export default function JixingSignals(): JSX.Element {
  const [data, setData] = useState<JixingSignalsData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const retry = () => { setLoading(true); setError(null); setData(null); setAttempt(n => n + 1) }
  useEffect(() => {
    const controller = new AbortController()
    loadDataJson<unknown>('jixing-signals.json', { signal: controller.signal, fresh: attempt > 0 })
      .then((body: unknown) => {
        if (controller.signal.aborted) return
        const parsed = asJixingSignals(body)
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
    <Page className="mm-page jsg-page">
      <PageTitle>今天几星 · 牛熊信号板</PageTitle>
      <JixingTabs />
      <p className="mm-disclaimer">{JIXING_DISCLAIMER}</p>
      {loading ? <p role="status" className="hold-screen">正在读取信号板数据…</p> : error ? (
        <LoadError reason="信号板这份读数现在拿不到。" detail={error} onRetry={retry} />
      ) : !data ? <EmptyState title="暂无信号板数据">收盘后采集成功才更新；数据文件缺失或格式异常时不展示。</EmptyState> : <>
        <JixingPlain closeDate={data.asOf} plain={signalsPlain(data.indicators)} note={`按月公布的用最近一个月。`} />
        <div className="jsg-folds">
          <Group id="jsg-valuation" title="定量：估值" description="越便宜越接近熊市底部特征；信号为低估 / 正常 / 高估。" words={PRICE_WORDS} items={data.indicators.filter(i => i.group === 'valuation')} />
          <Group id="jsg-mood" title="情绪：资金与参与度" description="越热越接近牛市特征；信号为偏牛 / 中性 / 偏熊。" words={MOOD_WORDS} items={data.indicators.filter(i => i.group === 'mood')} />
          <News news={data.news ?? []} />
          <SummaryLine data={data} />
          <PlainFold id="jsg-method" note title="口径与未纳入项" plain={`有 ${METHOD.skipped.length} 类想看的指标拿不到公开数据，这里写了原因和算法。`}>
            <HowTo title="点开看算法、数据来源和没收进来的指标">
              <ul className="jsg-notes">
                <li>{METHOD.update}</li>
                <li>{METHOD.pct}</li>
                {METHOD.skipped.map(s => <li key={s}>{s}</li>)}
              </ul>
              <p className="mm-method">采集时间：{new Date(data.generatedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })}（北京）。公开来源：{data.sources.map((s, i) => <React.Fragment key={s.url}>{i ? '、' : ''}<a href={s.url} target="_blank" rel="noreferrer">{s.label}</a></React.Fragment>)}。</p>
            </HowTo>
          </PlainFold>
        </div>
      </>}
    </Page>
  )
}
