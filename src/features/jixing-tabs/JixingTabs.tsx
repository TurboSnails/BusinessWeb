import React from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { groupTabItems } from '../../components/invest-trail/groupTabs'
import GroupedPageTabs from '../../components/invest-trail/GroupedPageTabs'

import { JIXING_TABS, JIXING_TAB_GROUPS, type JixingTab } from './JixingTabs.data'

export { JIXING_TABS } from './JixingTabs.data'
export type { JixingTab } from './JixingTabs.data'

export default function JixingTabs(): JSX.Element {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  // 较长路径优先匹配（避免 /jixing 抢掉子路由）
  const value = ([...JIXING_TABS].reverse().find(t => pathname === t.id || pathname.startsWith(`${t.id}/`))?.id
    ?? '/jixing') as JixingTab
  return <GroupedPageTabs label="今天几星页签" items={groupTabItems(JIXING_TABS, JIXING_TAB_GROUPS)} value={value} onChange={id => navigate(id)} />
}

/** 子页面通用的免责说明 */
export const JIXING_DISCLAIMER = '功能参照微信小程序「今天几星」（银行螺丝钉），数据来自公开行情、收盘后更新；星级与估值状态由本站按页面写明的方法自行计算，与银行螺丝钉官方无关，不构成投资建议。'
