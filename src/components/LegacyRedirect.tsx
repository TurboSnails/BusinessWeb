import React from 'react'
import { Navigate, useLocation } from 'react-router-dom'

/** 合并后的新地址：目标自带的查询参数优先，旧地址上的其余参数与锚点照带 */
export function legacyTarget(to: string, search: string, hash: string): string {
  const [pathname, query = ''] = to.split('?')
  const params = new URLSearchParams(search)
  for (const [k, v] of new URLSearchParams(query)) params.set(k, v)
  const qs = params.toString()
  return `${pathname}${qs ? `?${qs}` : ''}${hash}`
}

/** 并入别页的旧前端路由（如 /invest/top-masters → 宏观大师「六位精简版」页签），替换历史记录，不留跳板页 */
export default function LegacyRedirect({ to }: { to: string }): JSX.Element {
  const { search, hash } = useLocation()
  return <Navigate to={legacyTarget(to, search, hash)} replace />
}
