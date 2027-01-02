// 监控页和前推月报共用的输入校验与记录解析。
import type { Evaluation, Loaded, LoadedMap, MonitorRecord } from './monitor/records'

const isObject = (value: unknown): boolean => value !== null && typeof value === 'object' && !Array.isArray(value)

export function readMonitorJson(data: unknown): Loaded {
  return isObject(data) ? { data } : { error: '格式异常' }
}

export function readMonitorJsonl(text: string): Loaded {
  // 静态托管缺文件时回退到网页。
  if (/^\s*(?:<!doctype\s+html\b|<(?:html|head|body)\b)/i.test(text)) return { text: '' }
  for (const [index, line] of text.split('\n').entries()) {
    const row = line.trim()
    if (!row) continue
    try {
      if (isObject(JSON.parse(row))) continue
    } catch {
      // 与有效 JSON 但不是对象的行一样，报告该行损坏。
    }
    return { error: `留档格式异常（第 ${index + 1} 行）` }
  }
  return { text }
}

export function evaluateMonitorRecord(record: MonitorRecord, loaded: LoadedMap, now: Date): Evaluation {
  const failedSources = record.sources.some(key => loaded[key]?.error)
  try {
    const evaluation = record.evaluate(loaded, now)
    if (!failedSources || evaluation.checks.some(check => check.label === '读取' && check.status === 'broken')) return evaluation
    // 保留独立读数，例如宏观策略的正式主读数与月中参考读数来自两份文件。
    return {
      ...evaluation,
      status: 'broken',
      checks: [...evaluation.checks, { label: '读取', status: 'broken', lag: null, detail: '数据文件读取失败' }],
    }
  } catch {
    return {
      status: 'broken',
      checks: [{ label: '解析', status: 'broken', lag: null, detail: '无法解析这条记录的数据' }],
      accumulated: '—',
      latest: '无法解析这条记录的数据',
      gauges: [],
    }
  }
}
