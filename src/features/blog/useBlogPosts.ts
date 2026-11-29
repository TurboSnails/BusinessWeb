import { useCallback, useEffect, useState } from 'react'
import { cloudEntry, mergePosts, type BlogEntry } from './catalog'
import { BlogCloudError, type BlogCloudApi } from './cloud'

/**
 * 构建时文章立即可用；在线文章异步补上。在线服务未配置或不可达时静默降级为只显示构建时文章，
 * 错误只交给站长界面显示。带口令时会同时拿到私密文章。
 */
export function useBlogPosts(entries: BlogEntry[], api: BlogCloudApi, token: string, onUnauthorized: () => void) {
  const [cloud, setCloud] = useState<BlogEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    api.list(token || undefined).then(items => {
      if (active) setCloud(items.map(cloudEntry))
    }).catch(e => {
      if (!active) return
      if (e instanceof BlogCloudError && e.status === 401) onUnauthorized()
      setError(e instanceof Error ? e.message : '在线文章加载失败')
    }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [api, token, version, onUnauthorized])

  const reload = useCallback(() => setVersion(v => v + 1), [])
  return { posts: mergePosts(entries, cloud), loading, error, reload }
}
