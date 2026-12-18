import React, { createContext, useContext, useEffect, useState } from 'react'
import { Info } from 'lucide-react'
import { type Tone } from '../planFormat'

// 投资计划 2026 页共用的展示小组件

// 试算仅保留在当前计划页内，切换页签或配置小节时可恢复，退出页面即释放。
const Drafts = createContext<Map<string, unknown> | null>(null)

export function PlanDrafts({ children }: { children: React.ReactNode }) {
  const [drafts] = useState(() => new Map<string, unknown>())
  return <Drafts.Provider value={drafts}>{children}</Drafts.Provider>
}

export function useExampleState<T>(key: string, initial: T): [T, React.Dispatch<React.SetStateAction<T>>] {
  const drafts = useContext(Drafts)
  const [value, setValue] = useState<T>(() => drafts?.has(key) ? drafts.get(key) as T : initial)
  useEffect(() => { drafts?.set(key, value) }, [drafts, key, value])
  return [value, setValue]
}

export const TONE: Record<Tone, { fg: string; bg: string }> = {
  green: { fg: 'var(--down-ink)', bg: 'var(--system-green-light)' },
  yellow: { fg: 'var(--warm-ink)', bg: 'color-mix(in srgb, var(--system-orange) 12%, transparent)' },
  red: { fg: 'var(--up-ink)', bg: 'var(--system-red-light)' },
  blue: { fg: 'var(--accent-ink)', bg: 'var(--system-blue-light)' },
  gray: { fg: 'var(--text-secondary)', bg: 'var(--system-gray6)' }
}

export const Pill: React.FC<{ tone: Tone; children: React.ReactNode }> = ({ tone, children }) => (
  <span className={`plan-pill is-${tone}`}>{children}</span>
)

export const Card: React.FC<{
  title?: string
  icon?: React.ReactNode
  right?: React.ReactNode
  /** 顶部色条：数据决定的语气色 */
  accent?: string
  children: React.ReactNode
  flat?: boolean
}> = ({ title, icon, right, accent, children, flat }) => (
  <section className={`ui-card plan-card${accent ? ' has-accent' : ''}${flat ? ' is-flat' : ''}`} style={accent ? { borderTopColor: accent } : undefined}>
    {(title || right) && (
      <header className="plan-card__head">
        {title && <h3 className="plan-card__title">{icon}{title}</h3>}
        {right}
      </header>
    )}
    {children}
  </section>
)

export const Note: React.FC<{ tone?: Tone; children: React.ReactNode }> = ({ tone = 'blue', children }) => (
  <div className={`plan-note is-${tone}`} role="note">
    <Info size={16} aria-hidden="true" />
    <div>{children}</div>
  </div>
)

// 自适应栅格：最小列宽按内容分四档
export const grid = (min: number): string => `plan-grid plan-grid--${min <= 160 ? 'sm' : min <= 280 ? 'md' : min <= 320 ? 'lg' : 'xl'}`

export const Bullets: React.FC<{ items: string[]; tone?: Tone }> = ({ items, tone = 'gray' }) => (
  <ul className={`plan-bullets is-${tone}`}>
    {items.map(t => <li key={t}>{t}</li>)}
  </ul>
)
