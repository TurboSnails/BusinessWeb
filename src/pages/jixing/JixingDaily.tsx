// 今天几星 · 指数日报（/jixing/daily）
import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Card, EmptyState, LoadError, Page, TableWrap } from '../../components/ui'
import { PageTitle } from '../../components/ui/PageTabs'
import JixingTabs, { JIXING_DISCLAIMER } from '../../features/jixing-tabs/JixingTabs'
import { SampleFootnote, StatusBadge } from '../../features/jixing-tabs/StatusBadge'
import {
  METHOD, asJixingDailyIndex, asJixingDailyReport, fmt, signed,
  type JixingDailyIndex, type JixingDailyReport,
} from '../../features/jixing-daily/model'
import PlainFold from '../../components/PlainFold'
import type { PlainRow } from '../../components/PlainCard'
import { HowTo, JixingPlain } from '../../features/jixing-plain/JixingPlain'
import type { Plain } from '../../features/jixing-plain/plain'
import { glueNumbers } from '../../utils/plainWrap'
import { monthDay } from '../../utils/monthDay'
import { loadDataJson } from '../../utils/dataJson'
import '../../styles/market-mood.css'
import '../../styles/jixing-daily.css'


/** 变化表默认先露几行 */
const PREVIEW = 8

const STATUS_WORD = { low: '便宜', normal: '一般', high: '贵' } as const

/** 日报最上面的结论：和前一天比，有没有指数在「便宜 / 一般 / 贵」之间换档；涨跌最多各一个 */
function dailyPlain(report: JixingDailyReport): Plain {
  const day = monthDay(report.asOf)
  const { enterLow, exitLow, enterHigh, exitHigh } = report.transitions
  const cheaper = [...new Set([...enterLow, ...exitHigh])], dearer = [...new Set([...enterHigh, ...exitLow])]
  const moved = [cheaper.length ? `${cheaper.length} 个指数变便宜` : '', dearer.length ? `${dearer.length} 个指数变贵` : ''].filter(Boolean)
  const title = report.missingPrev ? `${day}缺前一天的数据，看不出有没有变`
    : moved.length ? `${day}和前一天比，${moved.join('，')}`
      : `${day}：各指数贵不贵，和前一天一样`
  const withStatus = (codes: string[]): string => codes.map(code => {
    const row = report.rows.find(r => r.code === code)
    return row?.status ? `${row.name}（现在${STATUS_WORD[row.status]}）` : row?.name ?? code
  }).join('、')
  const priced = report.rows.filter(r => r.changePct !== null).sort((a, b) => b.changePct! - a.changePct!)
  const top = priced[0], bottom = priced[priced.length - 1]
  // 有指数没取到价格时，涨跌最多只在有数的里面比，要说出来
  const among = priced.length < report.rows.length ? `（只比有数的 ${priced.length} 个）` : ''
  const move = (r: typeof top): string => `${r.name} ${signed(r.changePct, 2)}%`
  const rows: PlainRow[] = []
  if (cheaper.length) rows.push({ id: 'cheaper', label: '变便宜的', word: withStatus(cheaper), tone: 'good' })
  if (dearer.length) rows.push({ id: 'dearer', label: '变贵的', word: withStatus(dearer), tone: 'bad' })
  // 涨跌按 A 股习惯：红涨绿跌（卡片里 bad 是红、good 是绿）
  rows.push(
    { id: 'up', label: `当天涨最多${among}`, word: !top ? '没有数据' : top.changePct! > 0 ? move(top) : '没有上涨的', tone: top && top.changePct! > 0 ? 'bad' : 'mid' },
    { id: 'down', label: `当天跌最多${among}`, word: !bottom ? '没有数据' : bottom.changePct! < 0 ? move(bottom) : '没有下跌的', tone: bottom && bottom.changePct! < 0 ? 'good' : 'mid' },
    { id: 'counts', label: '便宜 / 一般 / 贵', word: `${report.counts.low} / ${report.counts.normal} / ${report.counts.high} 个`, tone: 'mid' },
  )
  return { title, rows, tone: cheaper.length && !dearer.length ? 'good' : dearer.length && !cheaper.length ? 'bad' : 'mid' }
}

export default function JixingDaily(): JSX.Element {
  const [index, setIndex] = useState<JixingDailyIndex | null>(null)
  const [fetchedReport, setFetchedReport] = useState<JixingDailyReport | null>()
  const [reportError, setReportError] = useState<string | null>(null)
  const [selectedDate, setSelectedDate] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [reportAttempt, setReportAttempt] = useState(0)
  const [allRows, setAllRows] = useState(false)
  const retry = () => { setLoading(true); setError(null); setIndex(null); setAttempt(n => n + 1) }

  useEffect(() => {
    const c = new AbortController()
    loadDataJson<unknown>('jixing-daily.json', { signal: c.signal, fresh: attempt > 0 })
      .then((body: unknown) => {
        if (c.signal.aborted) return
        const parsed = asJixingDailyIndex(body)
        if (!parsed) { setError('数据文件格式不对'); setIndex(null); return }
        setIndex(parsed)
        setError(null)
      })
      .catch((e: unknown) => {
        if (!c.signal.aborted) {
          setIndex(null)
          setError(e instanceof Error ? e.message : '网络错误')
        }
      })
      .finally(() => { if (!c.signal.aborted) setLoading(false) })
    return () => c.abort()
  }, [attempt])

  const date = selectedDate ?? index?.latest.asOf
  const inlineReport = date === index?.latest.asOf && !index?.latest.truncated ? index?.latest : undefined
  const report = inlineReport ?? fetchedReport

  function selectDate(next: string) {
    if (date === next) return
    setSelectedDate(next)
    setAllRows(false)
    setFetchedReport(undefined)
    setReportError(null)
  }

  useEffect(() => {
    if (!date || inlineReport) return
    const c = new AbortController()
    setReportError(null)
    loadDataJson<unknown>(`jixing-daily-${date}.json`, { signal: c.signal, fresh: reportAttempt > 0 })
      .then((body: unknown) => {
        if (c.signal.aborted) return
        const next = asJixingDailyReport(body)
        if (!next || next.asOf !== date) { setFetchedReport(null); setReportError('数据文件格式不对'); return }
        setFetchedReport(next)
        setReportError(null)
      })
      .catch((e: unknown) => {
        if (!c.signal.aborted) {
          setFetchedReport(null)
          setReportError(e instanceof Error ? e.message : '网络错误')
        }
      })
    return () => c.abort()
  }, [date, inlineReport, reportAttempt])

  const dates = index?.dates ?? []
  const pos = date ? dates.indexOf(date) : -1
  const older = pos >= 0 && pos < dates.length - 1 ? dates[pos + 1] : null
  const newer = pos > 0 ? dates[pos - 1] : null

  return (
    <Page className="mm-page jx-daily-page">
      <PageTitle>今天几星 · 指数日报</PageTitle>
      <JixingTabs />
      <p className="mm-disclaimer">{JIXING_DISCLAIMER}</p>
      {loading ? <p role="status" className="hold-screen">正在读取指数日报…</p> : error ? (
        <LoadError reason="指数日报这份读数现在拿不到。" detail={error} onRetry={retry} />
      ) : !index ? (
        <EmptyState title="暂无指数日报">交易日盘后生成；需估值表与星级已发布。</EmptyState>
      ) : (
        <>
          <Card title="日期" as="section" className="mm-card">
            <div className="jx-daily-nav">
              <button type="button" className="btn-ghost" disabled={!older} onClick={() => older && selectDate(older)}>上一天</button>
              <label className="jx-daily-pick">
                <span className="visually-hidden">选择日报日期</span>
                <select value={date ?? ''} onChange={e => selectDate(e.target.value)}>
                  {dates.map(d => <option key={d} value={d}>{d}</option>)}
                </select>
              </label>
              <button type="button" className="btn-ghost" disabled={!newer} onClick={() => newer && selectDate(newer)}>下一天</button>
            </div>
          </Card>
          {report === undefined && !reportError ? <p role="status">正在读取 {date} 日报…</p> : reportError ? (
            <LoadError reason={`${date} 日报这份读数现在拿不到。`} detail={reportError} onRetry={() => { setFetchedReport(undefined); setReportError(null); setReportAttempt(n => n + 1) }} />
          ) : !report ? <EmptyState title="该日日报加载失败">可换一天再试。</EmptyState> : (
            <>
              <JixingPlain plain={dailyPlain(report)} note="变便宜、变贵指的是在「便宜、一般、贵」三档之间换了档。每个指数和它自己过去比，每个交易日收盘后生成。" />
              <PlainFold id="jx-daily-digest" title={`摘要 · ${report.asOf}`}
                plain={glueNumbers(`便宜 ${report.counts.low} 个、一般 ${report.counts.normal} 个、贵 ${report.counts.high} 个。${report.star === null ? '这份日报没有当日星级。' : `整个市场 ${fmt(report.star, 1)} 星。星越多越便宜。`}`)}>
                <p className="mm-method">{report.missingPrev ? (report.note ?? '缺前一交易日快照') : `较 ${report.prevDate}`}</p>
                <ul className="jx-daily-summary">
                  <li>{report.star === null ? '这份日报没有当日星级' : <>{report.starBasis === 'neutral' ? '行业中性星级' : '中证全指口径星级'} <b>{fmt(report.star, 1)}</b></>}
                    {report.star === null || report.starChange === null ? '' : `（较上一天 ${signed(report.starChange, 1)}）`}
                    {report.star === null && report.starAsOf && report.starAsOf !== report.asOf && `，星级数据日 ${report.starAsOf}`}</li>
                  <li>低估 {report.counts.low} / 正常 {report.counts.normal} / 高估 {report.counts.high}
                    {report.countsDelta ? `（较上一天 ${signed(report.countsDelta.low, 0)} / ${signed(report.countsDelta.normal, 0)} / ${signed(report.countsDelta.high, 0)}）` : ''}</li>
                  <li>进入低估：{names(report, report.transitions.enterLow) || '无'}</li>
                  <li>退出低估：{names(report, report.transitions.exitLow) || '无'}</li>
                  <li>进入高估：{names(report, report.transitions.enterHigh) || '无'}</li>
                  <li>退出高估：{names(report, report.transitions.exitHigh) || '无'}</li>
                </ul>
                <HowTo>
                  <SampleFootnote>{METHOD.change}</SampleFootnote>
                  <SampleFootnote>{METHOD.status}</SampleFootnote>
                </HowTo>
              </PlainFold>
              <Card title="变化表" as="section" className="mm-card" description="PE 是股价比一年利润的倍数，PE分位是比过去多少时候贵。">
                {report.rows.length ? (
                  <TableWrap label="指数日报变化表" stickyFirst>
                    <table className="ui-table">
                      <thead>
                        <tr>
                          {['指数', '涨跌幅%', 'PE', 'PE变化', 'PE分位', '状态', '前一天'].map(h => <th key={h} scope="col">{h}</th>)}
                        </tr>
                      </thead>
                      <tbody>
                        {(allRows ? report.rows : report.rows.slice(0, PREVIEW)).map(r => (
                          <tr key={r.code}>
                            <th scope="row"><Link to={`/jixing/table?code=${r.code}`}>{r.name}</Link></th>
                            <td className="num">{r.changePct !== null ? signed(r.changePct, 2) : r.close === null ? '当天没取到价格' : '前一天没取到价格'}</td>
                            <td className="num">{fmt(r.pe)}</td>
                            <td className="num">{signed(r.peDelta)}</td>
                            <td className="num">{r.pePct === null ? '—' : `${(r.pePct * 100).toFixed(1)}%`}</td>
                            <td><StatusBadge status={r.status} /></td>
                            <td><StatusBadge status={r.statusPrev} /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </TableWrap>
                ) : <p className="mm-empty">该日无指数行（索引摘要可能已截断，请打开按日文件）。</p>}
                {report.rows.length > PREVIEW && (
                  <button type="button" className="btn-ghost jx-daily-more" aria-expanded={allRows} onClick={() => setAllRows(v => !v)}>
                    {allRows ? '收起' : `再看 ${report.rows.length - PREVIEW} 个`}
                  </button>
                )}
              </Card>
            </>
          )}
        </>
      )}
    </Page>
  )
}

function names(report: JixingDailyReport, codes: string[]): string {
  const map = new Map(report.rows.map(r => [r.code, r.name]))
  return codes.map(c => map.get(c) ?? c).join('、')
}
