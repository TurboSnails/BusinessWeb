import { useEffect, useState } from 'react'
import { parseCapital } from './ownerPlanDomestic'

export const DOMESTIC_TABLE = '/invest/my-rules#ip-owner-plan-domestic-title'
export const CAPITAL_KEY = 'owner-plan-domestic-wan'
const PURCHASE_KEY = 'owner-plan-domestic-bought'
export const PURCHASES = {
  cash: '货币基金', lowvol: '红利低波', cbond: '可转债',
  hold: '长期那份标普', refill: '按月那份标普', broad: 'A 股四只基金',
}
export type Purchase = keyof typeof PURCHASES

export function readCapital() {
  try { return localStorage.getItem(CAPITAL_KEY) } catch { return null }
}

export function readBought(): Purchase[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(PURCHASE_KEY) ?? '[]')
    return (Object.keys(PURCHASES) as Purchase[]).filter(id => Array.isArray(saved) && saved.includes(id))
  } catch { return [] }
}

export function useDomesticProgress() {
  const [bought, setBought] = useState(readBought)
  const [saved, setSaved] = useState(readCapital)
  useEffect(() => {
    const sync = () => { setBought(readBought()); setSaved(readCapital()) }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])
  function changeCapital(text: string) {
    setSaved(text)
    try { localStorage.setItem(CAPITAL_KEY, text) } catch { /* 当前页面仍可使用 */ }
  }
  function toggle(id: Purchase) {
    const next = bought.includes(id) ? bought.filter(item => item !== id) : [...bought, id]
    setBought(next)
    try { localStorage.setItem(PURCHASE_KEY, JSON.stringify(next)) } catch { /* 当前页面仍可使用 */ }
  }
  return { bought, saved, capital: parseCapital(saved ?? ''), changeCapital, toggle }
}
