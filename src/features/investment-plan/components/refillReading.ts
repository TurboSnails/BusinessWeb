import { useEffect, useState } from 'react'
import { loadDataJson } from '../../../utils/dataJson'
import { datasetFreshness, parseDatasetMeta } from '../../../utils/datasetEnvelope'

// undefined 表示请求仍在进行，null 表示读取失败或关键字段不完整。
export function useRuleFile<T>(path: string | null, fetcher?: typeof fetch, attempt = 0) {
  const [file, setFile] = useState<T | null>()
  useEffect(() => {
    let alive = true
    setFile(undefined)
    if (!path) return
    loadDataJson<T>(path, { fetcher, fresh: attempt > 0, timeoutMs: 15_000 })
      .then(body => { if (alive) setFile(body ?? null) })
      .catch(() => { if (alive) setFile(null) })
    return () => { alive = false }
  }, [path, fetcher, attempt])
  return file
}

export function quality(file: unknown) {
  const result = parseDatasetMeta(file)
  if (!result.success) return ''
  const freshness = datasetFreshness(result.data)
  return freshness.stale ? '待更新' : freshness.partial ? '部分缺失' : ''
}

type RefillWeights = { eq: number; mf: number; cash: number }
export type RefillReading = { m: string; P: 0 | 1; D: 0 | 1; F: 0 | 1; T: 0 | 1; S: 0 | 1; next?: { t: string; refill: 0 | 1; windowOpen?: 0 | 1; R2: RefillWeights } }
export type RefillFile = { readings?: RefillReading[] }

export function lastReading(file?: RefillFile | null) {
  const r = Array.isArray(file?.readings) ? file.readings.at(-1) : undefined
  const w = r?.next?.R2
  if (!r || !w || !r.next || !/^\d{4}-(0[1-9]|1[0-2])$/.test(r.next.t) ||
    ![r.P,r.D,r.F,r.T,r.next.refill].every(flag => flag === 0 || flag === 1) ||
    ![w.eq, w.mf, w.cash].every(n => Number.isFinite(n) && n >= 0 && n <= 1) ||
    Math.abs(w.eq + w.mf + w.cash - 1) > 1e-6) return null
  return r
}

/** 正式换档的前后两个月，均以规则③实际给出的股票比例为准。 */
export function refillShares(file: RefillFile | null | undefined, officialDay: string) {
  if (!file || quality(file) || !Array.isArray(file.readings)) return null
  const current = lastReading(file)
  const month = officialDay.slice(0, 7)
  const nextMonth = new Date(officialDay + 'T00:00:00Z')
  nextMonth.setUTCDate(1)
  nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1)
  const prior = lastReading({ readings: file.readings.filter(r => r?.next?.t === month) })
  if (!prior?.next || current?.m !== month || current.next?.t !== nextMonth.toISOString().slice(0, 7)) return null
  return { previous: prior.next.R2.eq, current: current.next.R2.eq }
}

export function useTierShares(officialDay: string | null, attempt: number) {
  const file = useRuleFile<RefillFile>(officialDay ? 'refill-shadow/l086.json' : null, undefined, attempt)
  return officialDay ? refillShares(file, officialDay) : null
}
