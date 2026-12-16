import { DataJsonError, loadDataJson } from '../../utils/dataJson'
import type { PriceBook, PriceIndex } from './types'

const ROOT = 'portfolio-prices'

type Fetcher = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>

/** 走共享读取器（并发共享、会话缓存、失败不缓存）；结果只读，校验后原样返回不修改 */
async function readJson(name: string, label: string, fetcher?: Fetcher): Promise<unknown> {
  try {
    return await loadDataJson<unknown>(name, { fetcher: fetcher as typeof fetch | undefined })
  } catch (error) {
    if (error instanceof DataJsonError && error.status !== undefined) throw new Error(`${label}加载失败（HTTP ${error.status}）`)
    throw error
  }
}

function isDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
}

function isHolders(value: unknown): boolean {
  if (value === undefined) return true
  if (!Array.isArray(value)) return false
  return value.every(holder => holder && typeof holder === 'object'
    && typeof (holder as { who?: unknown }).who === 'string'
    && (holder as { who: string }).who.trim() !== ''
    && typeof (holder as { weight?: unknown }).weight === 'number'
    && Number.isFinite((holder as { weight: number }).weight)
    && (holder as { weight: number }).weight >= 0
    && (holder as { weight: number }).weight <= 1
    && isDate((holder as { asOf?: unknown }).asOf))
}

function isPriceIndex(value: unknown): value is PriceIndex {
  if (!value || typeof value !== 'object') return false
  const index = value as PriceIndex
  return index.schemaVersion === 1 && typeof index.generatedAt === 'string' && Array.isArray(index.items)
    && index.items.every(item => item && typeof item.symbol === 'string' && typeof item.name === 'string'
      && ['growth', 'highVol', 'stable', 'benchmark'].includes(item.group)
      && isDate(item.first) && isDate(item.last) && isDate(item.asOf)
      && ['ok', 'stale'].includes(item.status) && ['ok', 'missing', 'none'].includes(item.dividendStatus)
      && isHolders(item.holders))
}

export async function loadPriceIndex(fetcher?: Fetcher): Promise<PriceIndex> {
  const body = await readJson(`${ROOT}/index.json`, '价格清单', fetcher)
  if (!isPriceIndex(body)) throw new Error('价格清单格式不正确')
  return body
}

export async function loadPriceBook(symbols: string[], fetcher?: Fetcher): Promise<PriceBook> {
  const unique = [...new Set(symbols)]
  const entries = await Promise.all(unique.map(async symbol => {
    const body = await readJson(`${ROOT}/${encodeURIComponent(symbol)}.json`, symbol, fetcher) as {
      symbol?: unknown; dates?: unknown; adjClose?: unknown; close?: unknown
    }
    if (body.symbol !== symbol || !Array.isArray(body.dates) || !Array.isArray(body.adjClose)
      || body.dates.length === 0 || body.dates.length !== body.adjClose.length
      || !body.dates.every(isDate)
      || !body.adjClose.every(value => typeof value === 'number' && Number.isFinite(value) && value > 0)) {
      throw new Error(`${symbol} 价格序列格式不正确`)
    }
    for (let i = 1; i < body.dates.length; i += 1) {
      if (body.dates[i] <= body.dates[i - 1]) throw new Error(`${symbol} 价格日期未按升序排列`)
    }
    const close = Array.isArray(body.close) && body.close.length === body.dates.length &&
      body.close.every(v => Number.isFinite(v) && v > 0) ? body.close : undefined
    return [symbol, { dates: body.dates, adjClose: body.adjClose, ...(close && { close }) }] as const
  }))
  return Object.fromEntries(entries)
}
