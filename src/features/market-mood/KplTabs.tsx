import React from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { groupTabItems } from '../../components/invest-trail/groupTabs'
import GroupedPageTabs from '../../components/invest-trail/GroupedPageTabs'

import { KPL_TABS, KPL_TAB_GROUPS, type KplTab } from './KplTabs.data'

export { KPL_TABS } from './KplTabs.data'
export type { KplTab } from './KplTabs.data'

export default function KplTabs(): JSX.Element {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const value = (KPL_TABS.find(t => t.id !== '/market-mood' && pathname.startsWith(t.id))?.id ?? '/market-mood') as KplTab
  return <GroupedPageTabs label="开盘啦页签" items={groupTabItems(KPL_TABS, KPL_TAB_GROUPS)} value={value} onChange={id => navigate(id)} />
}

/** 子页面通用的免责说明 */
export const KPL_DISCLAIMER = '功能参照开盘啦 App，数据来自公开行情、收盘后更新，与开盘啦官方无关。'
