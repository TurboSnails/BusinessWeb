// 价格与汇率的按需加载（展开区块或填了建仓参数才拉）。价格走 portfolio-rebalance 的读取器（会话缓存、失败不缓存），
// 单个代码失败只影响那一只；汇率读统一汇率表 fx.json。
import { useEffect, useState } from 'react'
import { loadFxTable, type FxTablePayload } from '../../../utils/fx'
import { loadPriceBook, loadPriceIndex } from '../../portfolio-rebalance/data'
import type { PriceSeries } from '../modelPortfolio'

export type PriceData = {
  status: 'idle' | 'loading' | 'done' | 'error'
  book: Record<string, PriceSeries>
  /** 价格清单里的名称（用来认 ETF） */
  names: Record<string, string>
}

const EMPTY: PriceData = { status: 'idle', book: {}, names: {} }

export function usePriceData(symbols: readonly string[], active: boolean): PriceData {
  const key = [...new Set(symbols)].sort().join(',')
  const [state, setState] = useState<PriceData>(EMPTY)
  useEffect(() => {
    if (!active) return
    if (!key) {
      setState({ status: 'done', book: {}, names: {} })
      return
    }
    let cancelled = false
    setState(s => ({ ...s, status: 'loading' }))
    const wanted = key.split(',')
    loadPriceIndex()
      .then(async index => {
        const names: Record<string, string> = {}
        for (const i of index.items) names[i.symbol] = i.name
        const found = wanted.filter(s => s in names)
        const results = await Promise.allSettled(found.map(s => loadPriceBook([s])))
        const book: Record<string, PriceSeries> = {}
        results.forEach((r, i) => {
          const ser = r.status === 'fulfilled' ? r.value[found[i]] : undefined
          if (ser) book[found[i]] = ser
        })
        if (!cancelled) setState({ status: 'done', book, names })
      })
      .catch(() => {
        if (!cancelled) setState({ status: 'error', book: {}, names: {} })
      })
    return () => {
      cancelled = true
    }
  }, [key, active])
  return state
}

/** 统一汇率表：undefined = 载入中或没开始，null = 载入失败 */
export function useFxTable(active: boolean): { data: FxTablePayload | null | undefined; stale: boolean } {
  const [state, setState] = useState<{ data: FxTablePayload | null | undefined; stale: boolean }>({ data: undefined, stale: false })
  useEffect(() => {
    if (!active || state.data !== undefined) return
    let cancelled = false
    loadFxTable().then(
      r => {
        if (!cancelled) setState({ data: r.data, stale: !!r.freshness?.stale })
      },
      () => {
        if (!cancelled) setState({ data: null, stale: false })
      },
    )
    return () => {
      cancelled = true
    }
  }, [active, state.data])
  return state
}
