import React from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { PageTabs } from '../../components/ui/PageTabs'

import { THS_TABS, type ThsTab } from './ThsTabs.data'

export { THS_TABS } from './ThsTabs.data'
export type { ThsTab } from './ThsTabs.data'

export default function ThsTabs(): JSX.Element {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const value = (THS_TABS.find(t => t.id !== '/ths-mood' && pathname.startsWith(t.id))?.id ?? '/ths-mood') as ThsTab
  return <PageTabs label="同花顺页签" items={THS_TABS.map(t => ({ ...t }))} value={value} onChange={id => navigate(id)} />
}

/** 子页面通用的免责说明 */
export const THS_DISCLAIMER = '功能参照同花顺 App，数据来自公开行情、收盘后更新，与同花顺官方无关。'
