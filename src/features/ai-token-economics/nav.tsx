import React, { createContext, useContext } from 'react'
import type { AteTab } from './tabIds'

export interface NavTarget { section?: string; seg?: string }
/** 页签间跳转：切到某个页签，可选子视图（seg）与落到哪一节（元素 id） */
export type AteNavigate = (tab: AteTab, target?: NavTarget) => void

const NavContext = createContext<AteNavigate | null>(null)
export const AteNavProvider = NavContext.Provider
export const useAteNavigate = (): AteNavigate | null => useContext(NavContext)

export const tabHref = (tab: AteTab, { section, seg }: NavTarget = {}): string =>
  `?tab=${tab}${seg ? `&seg=${seg}` : ''}${section ? `#${section}` : ''}`

/** 跳到另一个页签（或页签里的某一节）的真链接：可新开标签页、可复制；普通点击在页内切换 */
export function TabLink({ tab, section, seg, children }: { tab: AteTab; children: React.ReactNode } & NavTarget): JSX.Element {
  const navigate = useAteNavigate()
  return (
    <a href={tabHref(tab, { section, seg })} className="ate-tablink" onClick={e => {
      if (!navigate || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
      e.preventDefault()
      navigate(tab, { section, seg })
    }}>{children}</a>
  )
}
