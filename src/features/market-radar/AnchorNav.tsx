import React from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { openFold } from '../../components/PlainFold'
import SharedAnchorNav from '../../components/ui/AnchorNav'

export const RADAR_NAV = [
  { id: 'mr-conclusion', label: '结论' },
  { id: 'mr-overview', label: '总览' },
  { id: 'mr-indicators', label: '指标' },
  { id: 'mr-style', label: '风格' },
  { id: 'mr-backtest', label: '历史检验' },
] as const

// 高亮算法移到共用组件；保留旧导出供既有测试与调用方使用
export { activeSectionFromTops } from '../../components/ui/AnchorNav'

export default function AnchorNav(): JSX.Element {
  const { search, hash } = useLocation()
  const navigate = useNavigate()
  function jump(id: string) {
    openFold(id)
    if (hash === '#' + id) document.getElementById(id)?.scrollIntoView?.()
    else navigate({ search, hash: '#' + id })
  }
  return <SharedAnchorNav items={RADAR_NAV} classPrefix="mr-toc" onNavigate={jump} />
}
