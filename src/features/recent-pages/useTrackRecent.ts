import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { SEARCHABLE_PAGES } from '../../data/siteMap'
import { pushRecent } from './store'

// 只保留站点地图里的固定页签，避免把搜索词、一次性导入参数等写入历史。
const views = SEARCHABLE_PAGES.filter(p => p.path.includes('?')).map(({ path }) => {
  const [base, query] = path.split('?')
  return { path, base, params: new URLSearchParams(query) }
})

/** 当前页的登记地址：有固定页签的带上页签参数，其余只留路径 */
export function currentPagePath(pathname: string, search: string): string {
  const base = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
  const params = new URLSearchParams(search)
  if (base === '/invest/my-plan' && params.get('from') === 'plan2026') params.set('view', 'local')
  const view = views.find(v => v.base === base && [...v.params].every(([key, value]) => params.get(key) === value))
  return view?.path ?? base
}

export function useTrackRecent(): void {
  const { pathname, search } = useLocation()
  const path = currentPagePath(pathname, search)
  useEffect(() => { pushRecent(path) }, [path])
}
