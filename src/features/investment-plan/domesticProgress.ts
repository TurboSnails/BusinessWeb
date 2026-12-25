import { useEffect, useState } from 'react'
import { BROAD_ETFS, parseCapital } from './ownerPlanDomestic'

export const DOMESTIC_TABLE = '/invest/my-rules#ip-owner-plan-domestic-title'
const CAPITAL_KEY = 'owner-plan-domestic-wan'
const PURCHASE_KEY = 'owner-plan-domestic-bought'
const HELD_KEY = 'owner-plan-domestic-broad'
const CHANGED = 'owner-plan-domestic-changed'
/** 买一次就勾的五笔；A 股四只基金有买有卖，另外记「现在拿着哪几只」 */
export const PURCHASES = {
  cash: '货币基金', lowvol: '红利低波', cbond: '可转债',
  hold: '长期那份标普', refill: '按月那份标普',
}
export type Purchase = keyof typeof PURCHASES
type Progress = { bought: Purchase[]; held: string[]; saved: string | null }

const get = (key: string): string | null => { try { return localStorage.getItem(key) } catch { return null } }
function list(text: string | null): unknown[] {
  try { const value: unknown = JSON.parse(text ?? '[]'); return Array.isArray(value) ? value : [] } catch { return [] }
}

export const readCapital = (): string | null => get(CAPITAL_KEY)

function readProgress(): Progress {
  const marked = list(get(PURCHASE_KEY))
  const held = get(HELD_KEY)
  const codes = BROAD_ETFS.map(e => e.code)
  return {
    bought: (Object.keys(PURCHASES) as Purchase[]).filter(id => marked.includes(id)),
    // 以前四只合成一笔勾选：勾过就当四只都拿着，宁可多提醒一次卖出
    held: held === null ? (marked.includes('broad') ? codes : []) : codes.filter(code => list(held).includes(code)),
    saved: readCapital(),
  }
}

export function useDomesticProgress() {
  const [progress, setProgress] = useState(readProgress)
  useEffect(() => {
    const sync = () => setProgress(readProgress())
    // 同一页有好几处在用：谁改了，别处跟着变；存不进本机时也以这份为准
    const changed = (e: Event) => setProgress((e as CustomEvent<Progress>).detail)
    window.addEventListener('storage', sync)
    window.addEventListener(CHANGED, changed)
    return () => { window.removeEventListener('storage', sync); window.removeEventListener(CHANGED, changed) }
  }, [])
  function update(change: Partial<Progress>) {
    const next = { ...progress, ...change }
    try {
      localStorage.setItem(PURCHASE_KEY, JSON.stringify(next.bought))
      localStorage.setItem(HELD_KEY, JSON.stringify(next.held))
      if (next.saved !== null) localStorage.setItem(CAPITAL_KEY, next.saved)
    } catch { /* 当前页面仍可使用 */ }
    window.dispatchEvent(new CustomEvent(CHANGED, { detail: next }))
  }
  const flip = <T,>(items: T[], id: T) => items.includes(id) ? items.filter(item => item !== id) : [...items, id]
  const { bought, held, saved } = progress
  return {
    bought, held, saved, capital: parseCapital(saved ?? ''), started: bought.length + held.length > 0,
    changeCapital: (text: string) => update({ saved: text }),
    toggle: (id: Purchase) => update({ bought: flip(bought, id) }),
    toggleHeld: (code: string) => update({ held: flip(held, code) }),
  }
}
