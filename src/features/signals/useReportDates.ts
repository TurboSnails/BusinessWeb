// 公司页与公司列表共用：读财报追踪与财报日历，算出每家公司最近一次已披露财报。两份文件都有会话缓存。
import { useEffect, useMemo, useState } from 'react'
import type { Company } from '../../data/companies'
import { noteOverrideFor } from '../../data/noteOverrides'
import { loadDataset } from '../../utils/dataJson'
import { candidateIdentity } from '../candidates/identity'
import { loadEarningsCalendar } from '../earnings/loadCalendar'
import type { EarningsCalendar } from '../earnings/model'
import { parseEarningsTrack, type EarningsTrackFile } from '../research-hub/earningsTrack'
import { latestReports, reportFreshness, researchDateOf, type ReportFreshness } from './reportFreshness'

type Loaded = { track: EarningsTrackFile | null; calendar: EarningsCalendar | null }
type Refresh = NonNullable<Company['marketRefresh']>
type FreshnessCompany = { market: string; code: string; asOf?: string; marketRefresh?: Pick<Refresh, 'checkedAt'> & Partial<Pick<Refresh, 'originalAsOf'>> }

export interface ReportDates {
  /** failed：至少一份财报数据没读到，「未知」可能只是没读到 */
  status: 'loading' | 'ready' | 'failed'
  of: (company: FreshnessCompany) => ReportFreshness
}

export function useReportDates(today: string, enabled = true): ReportDates {
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    void Promise.all([
      loadDataset<EarningsTrackFile>('earnings-track.json', { safeParse: parseEarningsTrack }, { signal: controller.signal }).then(r => r.data, () => null),
      loadEarningsCalendar(controller.signal),
    ]).then(([track, calendar]) => { if (!controller.signal.aborted) setLoaded({ track, calendar }) })
    return () => controller.abort()
  }, [enabled])
  return useMemo(() => {
    const reports = latestReports(loaded?.track ?? null, loaded?.calendar ?? null, today)
    // 列表每次渲染都会对全部公司取值，同一家只算一次
    const cache = new WeakMap<FreshnessCompany, ReportFreshness>()
    return {
      status: !loaded ? 'loading' : loaded.track && loaded.calendar ? 'ready' : 'failed',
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
