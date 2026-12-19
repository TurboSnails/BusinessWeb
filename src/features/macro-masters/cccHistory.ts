import { useMemo, useState } from 'react'
import { useCccCloud } from './useCccCloud'
import { weekStart } from '../us-market/chartSeries'
import { percentileOf } from '../us-market/explain'
import type { Point } from '../us-market/model'

const storageKey = 'macro-masters:ccc-equibles:v1'
const dayMs = 86_400_000

/** 云端与本机历史只提供比较样本。截止日和本期读数始终跟随站内 FRED。 */
export function cccDecade(source: string | readonly Point[], fred: readonly Point[]) {
  const current = fred.at(-1)
  if (!current) throw new Error('等待站内 FRED 数据加载。')
  const [end, value] = current
  const start = new Date(Date.parse(end))
  start.setUTCFullYear(start.getUTCFullYear() - 10)
  const since = start.toISOString().slice(0, 10)
  const history = new Map<string, number>()
  if (typeof source !== 'string') {
    for (const [date, bp] of source) if (date >= since && date <= end) history.set(date, bp)
  } else {
    const [header, ...rows] = source.trim().split(/\r?\n/)
    if (header !== 'Series ID,Date,Value,Units') throw new Error('请选择 Equibles 下载的原始 CSV。')
    for (const row of rows) {
      const [id, date, raw, unit, extra] = row.split(',')
      if (id !== 'BAMLH0A3HYC' || unit !== 'Percent' || extra !== undefined) {
        throw new Error('需要 BAMLH0A3HYC 序列，单位为 Percent。')
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date))
        || new Date(date).toISOString().slice(0, 10) !== date || !/^\d+(\.\d+)?$/.test(raw)
        || !Number.isSafeInteger(Math.round(Number(raw) * 100))) throw new Error('CSV 中有无效日期或读数。')
      if (date < since || date > end) continue
      if (history.has(date)) throw new Error('CSV 中有重复日期。')
      history.set(date, Math.round(Number(raw) * 100))
    }
  }
  let matches = 0
  for (const [date, bp] of fred) {
    if (date < since || date > end) continue
    if (history.has(date)) {
      if (history.get(date) !== bp) throw new Error(`${date} 的利差与 FRED 不符，请重新下载。`)
      matches++
    }
    history.set(date, bp)
  }
  if (matches < 20) throw new Error('与 FRED 重叠的读数不足 20 条，请下载新版 CSV。')
  const byWeek = new Map<string, Point>()
  const daily = [...history.entries()].sort(([a], [b]) => a.localeCompare(b))
  for (const point of daily) byWeek.set(weekStart(point[0]), point)
  const weeks = [...byWeek.values()]
  const expected = (Date.parse(weekStart(end)) - Date.parse(weekStart(since))) / (7 * dayMs) + 1
  // 窗口可能从周末开始。只允许第一周没有观测，拒绝中段缺周或假借短历史。
  if (Date.parse(weeks[0][0]) - start.getTime() > 7 * dayMs ||
    weeks.length !== expected - Number(!byWeek.has(weekStart(since)))) {
    throw new Error('近 10 年的周样本不连续，请重新下载完整 CSV。')
  }
  return { weeks, matches, percentile: percentileOf(weeks.map(([, bp]) => bp), value) }
}

function readCsv() {
  try { return localStorage.getItem(storageKey) } catch { return null }
}

export function useCccHistory(fred?: Point[]) {
  const [csv, setCsv] = useState(readCsv)
  const cloud = useCccCloud(!!fred?.length && window.location.origin === 'https://business-web-black.vercel.app')
  const { data, warning, remote } = useMemo(() => {
    if (!fred?.length) return {}
    let data: ReturnType<typeof cccDecade> | undefined
    let warning: string | undefined
    if (cloud?.rows) {
      try { return {data:cccDecade(cloud.rows, fred), remote:true} } catch {
        warning = '云端样本不完整或与 FRED 不一致，已停止使用。'
      }
    }
    if (csv) {
      try { data = cccDecade(csv, fred) } catch (e) {
        warning = e instanceof Error ? e.message : '历史文件无效。'
      }
    }
    return {data, warning, remote:false}
  }, [csv, fred, cloud?.rows])
  return useMemo(() => {
    if (!fred?.length) return undefined
    return {
      data, warning, remote, cloud, hasLocal: !!csv,
      save(text: string | null) {
        if (text !== null) cccDecade(text, fred)
        try {
          if (text === null) localStorage.removeItem(storageKey)
          else localStorage.setItem(storageKey, text)
        } catch { throw new Error('浏览器未能保存更改，请检查本地存储权限和空间。') }
        setCsv(text)
      },
    }
  }, [fred, data, warning, remote, cloud, csv])
}

export type CccHistory = NonNullable<ReturnType<typeof useCccHistory>>
