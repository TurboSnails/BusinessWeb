// 今天几星 · 便宜线（/jixing/threshold）
import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Card, EmptyState, LoadError, Page, Segmented, TableWrap } from '../../components/ui'
import { PageTitle } from '../../components/ui/PageTabs'
import JixingTabs, { JIXING_DISCLAIMER } from '../../features/jixing-tabs/JixingTabs'
import { SampleFootnote, StatusBadge, StatusLegend } from '../../features/jixing-tabs/StatusBadge'
import { HowTo, JixingPlain } from '../../features/jixing-plain/JixingPlain'
import { thresholdPlain } from '../../features/jixing-plain/plain'
import MoreRows from '../../features/ths-plain/MoreRows'
import { monthDay } from '../../utils/monthDay'
import {
  GROUPS, METHOD, asJixingThreshold, fmtDist, fmtLine, fmtNum, fmtPct,
  type GroupFilter, type JixingThresholdData, type ThresholdRow,
} from '../../features/jixing-threshold/model'
import { loadDataJson } from '../../utils/dataJson'
import '../../styles/market-mood.css'
import '../../styles/jixing-table.css'
import '../../styles/jixing-threshold.css'

export default function JixingThreshold(): JSX.Element {
  const [data, setData] = useState<JixingThresholdData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const retry = () => { setLoading(true); setError(null); setData(null); setAttempt(n => n + 1) }
  const [group, setGroup] = useState<GroupFilter>('all')
  const [sortAsc, setSortAsc] = useState(true)

  useEffect(() => {
    const controller = new AbortController()
    loadDataJson<unknown>('jixing-threshold.json', { signal: controller.signal, fresh: attempt > 0 })
      .then((body: unknown) => {
        if (controller.signal.aborted) return
        const parsed = asJixingThreshold(body)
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

  const rows = sortRows(
    (data?.rows ?? []).filter(r => group === 'all' || r.group === group),
    sortAsc,
  )

  return (
    <Page className="mm-page jt-page jth-page">
      <PageTitle>今天几星 · 便宜线</PageTitle>
      <JixingTabs />
      <p className="mm-disclaimer">{JIXING_DISCLAIMER}</p>
      {loading ? <p role="status">正在读取便宜线…</p> : error ? (
        <LoadError reason="便宜线这份读数现在拿不到。" detail={error} onRetry={retry} />
      ) : !data ? (
        <EmptyState title="暂无便宜线数据">完整估值发布后才会生成便宜线。</EmptyState>
      ) : (
        <>
        <JixingPlain plain={thresholdPlain(data.rows)} note={`每个指数和自己过去 10 年比：比七成时候都便宜，才算便宜。数据到 ${monthDay(data.asOf)}，每天收盘后更新一次。`} />
        <Card title="离便宜还有多远" as="section" className="mm-card jt-card">
          <ul className="jx-links">
            <li><Link to="/jixing/table">估值表</Link></li>
            <li><Link to="/jixing/map">指数地图</Link></li>
          </ul>
          <Segmented label="指数分组" items={[...GROUPS]} value={group} onChange={setGroup} />
          <div className="jth-sort">
            <button type="button" className="btn-ghost" onClick={() => setSortAsc(v => !v)} aria-pressed={sortAsc}>
              {sortAsc ? '离便宜近的在前' : '离便宜远的在前'}，点一下反过来
            </button>
          </div>
          {rows.length ? (
            <MoreRows total={rows.length} unit="个指数">
            <TableWrap label="指数便宜线，可横向滚动" stickyFirst>
              <table className="ui-table jt-table">
                <thead>
                  <tr>
                    {['指数', '贵不贵', '再跌多少才便宜', '现在几倍', '便宜线', '贵的线', '再涨多少才算贵', '百分位', '按什么算', '样本'].map(h => (
                      <th key={h} scope="col">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map(r => (
                    <tr key={r.code}>
                      <th scope="row">
                        <Link className="jt-index" to={`/jixing/table?code=${r.code}`}>{r.name}</Link>
                        <small className="jth-code">{r.code}</small>
                      </th>
                      <td><StatusBadge status={r.status} /></td>
                      <td className="num">{r.lowLine === null ? '样本不足' : fmtDist(r.distLowPct, r.alreadyLow, '已经便宜')}</td>
                      <td className="num">{fmtNum(r.current)}</td>
                      <td className="num">{fmtLine(r.lowLine, r.lowLine === null)}</td>
                      <td className="num">{fmtLine(r.highLine, r.highLine === null)}</td>
                      <td className="num">{r.highLine === null ? '样本不足' : fmtDist(r.distHighPct, r.alreadyHigh, '已经贵了')}</td>
                      <td className="num">{fmtPct(r.pct)}</td>
                      <td>{r.basisLabel}</td>
                      <td>{r.sampleSince ? `${r.sampleSince} / ${r.sampleCount}` : `— / ${r.sampleCount}`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
            </MoreRows>
          ) : <p className="mm-empty">该分组暂无指数。</p>}
          <HowTo>
            <StatusLegend>{METHOD.status}</StatusLegend>
            <SampleFootnote>{METHOD.lines}</SampleFootnote>
            <SampleFootnote>{METHOD.dist}</SampleFootnote>
            <SampleFootnote>{data.method.lines}</SampleFootnote>
            <SampleFootnote>同源估值表 {data.sourceAsOf}。</SampleFootnote>
          </HowTo>
        </Card>
        </>
      )}
    </Page>
  )
}

/** 还要跌多少才到便宜线（distLowPct 是负数，取绝对值）；已经便宜的按百分位从低到高排在最前 */
function sortRows(rows: ThresholdRow[], asc: boolean): ThresholdRow[] {
  const score = (r: ThresholdRow): number => {
    if (r.alreadyLow) return (r.pct ?? 0) - 2
    if (r.distLowPct === null) return Infinity
    return Math.abs(r.distLowPct)
  }
  return [...rows].sort((a, b) => {
    const aThin = a.lowLine === null
    const bThin = b.lowLine === null
    if (aThin !== bThin) return aThin ? 1 : -1 // 样本不足始终放最后
    const d = score(a) === score(b) ? 0 : score(a) - score(b)
    return asc ? d : -d
  })
}
