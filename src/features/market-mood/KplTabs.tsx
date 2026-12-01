import React from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { PageTabs } from '../../components/ui/PageTabs'

import { KPL_TABS, type KplTab } from './KplTabs.data'

export { KPL_TABS } from './KplTabs.data'
export type { KplTab } from './KplTabs.data'

export default function KplTabs(): JSX.Element {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const value = (KPL_TABS.find(t => t.id !== '/market-mood' && pathname.startsWith(t.id))?.id ?? '/market-mood') as KplTab
  return <PageTabs label="开盘啦页签" items={KPL_TABS.map(t => ({ ...t }))} value={value} onChange={id => navigate(id)} />
}

/** 子页面通用的免责说明 */
export const KPL_DISCLAIMER = '功能参照开盘啦 App，数据来自公开行情、收盘后更新，与开盘啦官方无关。'
