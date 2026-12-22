import React, { useRef } from 'react'

export const COMPANY_TABS = [
  { id: 'cd-group-conclusion', label: '结论' },
  { id: 'cd-group-business', label: '业务与财务' },
  { id: 'cd-group-valuation', label: '估值' },
  { id: 'cd-group-risk', label: '风险' },
  { id: 'cd-group-decision', label: '跟踪' },
] as const
export type CompanyTabId = (typeof COMPANY_TABS)[number]['id']
export const FIRST_TAB: CompanyTabId = COMPANY_TABS[0].id
export const isCompanyTab = (id: unknown): id is CompanyTabId => COMPANY_TABS.some(t => t.id === id)
export const tabButtonId = (id: CompanyTabId): string => `${id}-tab`

/** 五个标签：左右键、Home、End 切换；选中项才进入 Tab 键顺序 */
export default function CompanyTabs({ value, onChange }: { value: CompanyTabId; onChange: (id: CompanyTabId) => void }): JSX.Element {
  const box = useRef<HTMLDivElement>(null)
  const onKeyDown = (e: React.KeyboardEvent): void => {
    const at = COMPANY_TABS.findIndex(t => t.id === value)
    const n = COMPANY_TABS.length
    const next = e.key === 'ArrowRight' ? (at + 1) % n : e.key === 'ArrowLeft' ? (at + n - 1) % n : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1
    if (next < 0) return
    e.preventDefault()
    onChange(COMPANY_TABS[next].id)
    box.current?.querySelectorAll<HTMLElement>('[role=tab]')[next]?.focus()
  }
  return (
    <div id="cd-tabs" className="cd-tabs">
      <div ref={box} className="rf-tabs" role="tablist" aria-label="公司研究分类" onKeyDown={onKeyDown}>
        {COMPANY_TABS.map(t => (
          <button key={t.id} type="button" role="tab" id={tabButtonId(t.id)} className="rf-tab"
            aria-selected={value === t.id} aria-controls={t.id} tabIndex={value === t.id ? 0 : -1} onClick={() => onChange(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
    </div>
  )
}
