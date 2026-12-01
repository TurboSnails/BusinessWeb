// 基金公司公布的 ETF 持仓（public/data/tech-etf-compare.json 的 holdings 部分），「虚假分散」检查用。
// 「仓位分布与风险」显示时才读（共享读取器：会话缓存、失败不缓存）。
import { useEffect, useRef, useState } from 'react'
import { loadDataJson } from '../../../utils/dataJson'
import { parseEtfHoldings, type EtfHoldings } from '../diversification'

export type EtfHoldingsState = { status: 'idle' | 'loading' | 'done' | 'error'; book: Record<string, EtfHoldings> }

export function useEtfHoldings(active: boolean): EtfHoldingsState {
  const [state, setState] = useState<EtfHoldingsState>({ status: 'idle', book: {} })
  // 读到过就不再读（失败也不自动重试，下次展开区块时重新挂载才会再读）
  const loaded = useRef(false)
  useEffect(() => {
    if (!active || loaded.current) return
    let cancelled = false
    setState(s => (s.status === 'done' ? s : { status: 'loading', book: {} }))
    loadDataJson<unknown>('tech-etf-compare.json').then(
      body => {
        if (cancelled) return
        loaded.current = true
        setState({ status: 'done', book: parseEtfHoldings(body) })
      },
      () => {
        if (!cancelled) setState({ status: 'error', book: {} })
      },
    )
    return () => {
      cancelled = true
    }
  }, [active])
  return state
}
