import { useEffect, useRef, useState } from 'react'
import { marketDate } from '../../../scripts/lib/trading-calendar.mjs'
import { BROAD_ETFS, DOMESTIC_CAPITAL, longHoldProgress, parseCapital, validInstallments, type Installment } from './ownerPlanDomestic'

export const DOMESTIC_TABLE = '/invest/my-rules#ip-owner-plan-domestic-title'
const CAPITAL_KEY = 'owner-plan-domestic-wan'
const PURCHASE_KEY = 'owner-plan-domestic-bought'
const HELD_KEY = 'owner-plan-domestic-broad'
const INSTALLMENT_KEY = 'owner-plan-domestic-installments'
const CHANGED = 'owner-plan-domestic-changed'
/** 买一次就勾的五笔；A 股四只基金有买有卖，另外记「现在拿着哪几只」 */
export const PURCHASES = {
  cash: '货币基金', lowvol: '红利低波', cbond: '可转债',
  hold: '长期那份标普', refill: '按月那份标普',
}
export type Purchase = keyof typeof PURCHASES
type Progress = { bought: Purchase[]; held: string[]; saved: string | null; installments: readonly Installment[] | null }

const get = (key: string): string | null => { try { return localStorage.getItem(key) } catch { return null } }
function list(text: string | null): unknown[] {
  try { const value: unknown = JSON.parse(text ?? '[]'); return Array.isArray(value) ? value : [] } catch { return [] }
}

export const readCapital = (): string | null => get(CAPITAL_KEY)

function readInstallments(): Installment[] | null {
  try {
    const text = localStorage.getItem(INSTALLMENT_KEY)
    if (text === null) return []
    const parsed: unknown = JSON.parse(text)
    return validInstallments(parsed) ? parsed : null
  } catch { return null }
}

const planCapital = (text: string | null) => text === null ? DOMESTIC_CAPITAL : parseCapital(text)

function readProgress(): Progress {
  const marked = list(get(PURCHASE_KEY))
  const held = get(HELD_KEY)
  const codes = BROAD_ETFS.map(e => e.code)
  return {
    bought: (Object.keys(PURCHASES) as Purchase[]).filter(id => marked.includes(id)),
    // 以前四只合成一笔勾选：勾过就当四只都拿着，宁可多提醒一次卖出
    held: held === null ? (marked.includes('broad') ? codes : []) : codes.filter(code => list(held).includes(code)),
    saved: readCapital(), installments: readInstallments(),
  }
}

export function useDomesticProgress() {
  const [progress, setProgress] = useState(readProgress)
  const latest = useRef(progress)
  useEffect(() => {
    function receive(next: Progress) {
      latest.current = next
      setProgress(next)
    }
    const sync = () => receive(readProgress())
    // 同一页有好几处在用：谁改了，别处跟着变；存不进本机时也以这份为准
    const changed = (e: Event) => receive((e as CustomEvent<Progress>).detail)
    window.addEventListener('storage', sync)
    window.addEventListener(CHANGED, changed)
    return () => { window.removeEventListener('storage', sync); window.removeEventListener(CHANGED, changed) }
  }, [])
  function update(change: Partial<Progress>) {
    const next = { ...latest.current, ...change }
    try {
      if (change.bought) {
        // 旧版把四宽基作为单个 broad 存在购买清单里。先写逐只记录，避免改别的勾选时丢失。
        if (get(HELD_KEY) === null && next.held.length) localStorage.setItem(HELD_KEY, JSON.stringify(next.held))
        localStorage.setItem(PURCHASE_KEY, JSON.stringify(next.bought))
      }
      if (change.held) localStorage.setItem(HELD_KEY, JSON.stringify(next.held))
      if (change.saved != null) localStorage.setItem(CAPITAL_KEY, change.saved)
    } catch { /* 当前页面仍可使用 */ }
    window.dispatchEvent(new CustomEvent(CHANGED, { detail: next }))
  }
  function saveInstallments(next: Installment[]): boolean {
    try {
      localStorage.setItem(INSTALLMENT_KEY, JSON.stringify(next))
      update({ installments: next })
      return true
    } catch {
      update({ installments: null })
      return false
    }
  }
  function toggleInstallment(month: string) {
    const state = latest.current
    const stored = readInstallments()
    // 其他标签页可能刚写入同一月份。先同步，不把一次勾选变成撤销。
    if (!stored || JSON.stringify(stored) !== JSON.stringify(state.installments)) {
      update({ installments: stored })
      return
    }
    if (stored.some(part => part.month === month)) {
      saveInstallments(stored.filter(part => part.month !== month))
      return
    }
    const today = marketDate('cn')
    const capital = planCapital(state.saved)
    const check = longHoldProgress(today, state.bought.includes('hold'), capital, stored)
    if (!capital || month > today.slice(0, 7) || (check.state !== 'eligible' && check.state !== 'recorded')) return
    const next = [...stored, { month, capital }]
    if (validInstallments(next)) saveInstallments(next.sort((a, b) => a.month.localeCompare(b.month)))
  }
  function resetInstallments(): boolean {
    if (latest.current.installments !== null) return false
    try {
      const text = localStorage.getItem(INSTALLMENT_KEY)
      const current = readInstallments()
      if (current) {
        update({ installments: current })
        return false
      }
      if (text !== null) localStorage.setItem(INSTALLMENT_KEY + '-backup-' + Date.now(), text)
      return saveInstallments([])
    } catch { return false }
  }
  const flip = <T,>(items: T[], id: T) => items.includes(id) ? items.filter(item => item !== id) : [...items, id]
  const { bought, held, saved, installments } = progress
  return {
    bought, held, saved, capital: parseCapital(saved ?? ''), started: bought.length + held.length + (installments?.length ?? 0) > 0,
    installments, toggleInstallment, resetInstallments,
    holdProgress: (day: string) => longHoldProgress(day, bought.includes('hold'), planCapital(saved), installments),
    changeCapital: (text: string) => update({ saved: text }),
    toggle: (id: Purchase) => update({ bought: flip(latest.current.bought, id) }),
    toggleHeld: (code: string) => update({ held: flip(latest.current.held, code) }),
  }
}
