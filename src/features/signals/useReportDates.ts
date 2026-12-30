// 公司页与公司列表共用，按访问者当天日期找最近一次已披露财报。
import { useEffect, useMemo, useState } from 'react'
import type { Company } from '../../data/companies'
import { noteOverrideFor } from '../../data/noteOverrides'
import { loadDataJson, loadDataset } from '../../utils/dataJson'
import { isOfflineError } from '../../utils/dataSlice'
import { isCalendarDate } from '../../utils/datasetEnvelope'
import { candidateIdentity } from '../candidates/identity'
import { loadEarningsCalendar } from '../earnings/loadCalendar'
import { parseEarningsTrack, type EarningsTrackFile } from '../research-hub/earningsTrack'
import { reportDateRows, reportsAsOf, reportFreshness, researchDateOf, type ReportDateRow, type ReportFreshness } from './reportFreshness'

type Loaded = { rows: ReportDateRow[]; complete: boolean }
type Refresh = NonNullable<Company['marketRefresh']>
type FreshnessCompany = { market: string; code: string; asOf?: string; marketRefresh?: Pick<Refresh, 'checkedAt'> & Partial<Pick<Refresh, 'originalAsOf'>> }

export interface ReportDates {
  /** failed：至少一份财报数据没读到，「未知」可能只是没读到 */
  status: 'loading' | 'ready' | 'failed'
  of: (company: FreshnessCompany) => ReportFreshness
}

/** 公司详情还会展示预期和日历，继续共享那两份文件。列表只读日期，索引缺失时也能独立使用任一来源。 */
async function loadDates(source: 'full' | 'index', signal: AbortSignal): Promise<Loaded> {
  if (source === 'index') {
    const index = await loadDataJson<{ version: number; rows: ReportDateRow[] }>('report-dates.json', { signal, timeoutMs: 12_000 })
      .catch(error => {
        // 网络已断或超时，不让用户再等两份大文件。
        if (isOfflineError(error)) throw error
        return null
      })
    if (index?.version === 1 && Array.isArray(index.rows) && index.rows.length && index.rows.every(row =>
      Array.isArray(row) && row.length === 3 && typeof row[0] === 'string' && row[0] && isCalendarDate(row[1])
        && (row[2] === null || typeof row[2] === 'string'),
    )) return { rows: index.rows, complete: true }
    if (signal.aborted) return { rows: [], complete: false }
  }
  const [track, calendar] = await Promise.all([
    loadDataset<EarningsTrackFile>('earnings-track.json', { safeParse: parseEarningsTrack }, { signal }).then(r => r.data, () => null),
    loadEarningsCalendar(signal),
  ])
  return { rows: reportDateRows(track, calendar), complete: !!track && !!calendar }
}

export function useReportDates(today: string, enabled = true, source: 'full' | 'index' = 'full'): ReportDates {
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    void loadDates(source, controller.signal)
      .catch(() => ({ rows: [], complete: false }))
      .then(data => { if (!controller.signal.aborted) setLoaded(data) })
    return () => controller.abort()
  }, [enabled, source])
  return useMemo(() => {
    const reports = reportsAsOf(loaded?.rows ?? [], today)
    // 列表每次渲染都会对全部公司取值，同一家只算一次
    const cache = new WeakMap<FreshnessCompany, ReportFreshness>()
    return {
      status: !loaded ? 'loading' : loaded.complete ? 'ready' : 'failed',
      of: company => {
        const hit = cache.get(company)
        if (hit) return hit
        const note = noteOverrideFor(company.market, company.code)
        const result = reportFreshness({
          research: researchDateOf(company.marketRefresh?.originalAsOf ?? company.asOf),
          report: reports.get(candidateIdentity(company)),
          noteDate: note?.rating ? note.noteDate : undefined,
        })
        cache.set(company, result)
        return result
      },
    }
  }, [loaded, today])
}
