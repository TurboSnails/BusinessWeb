import { useEffect, useState } from 'react'
import { loadDataJson } from '../../utils/dataJson'
import { datasetPayload } from '../../utils/datasetEnvelope'

/**
 * 同一文件只请求一次（共享读取器的会话缓存）；失败不缓存，下次进入会重试。结果只读。
 * 统一外壳：stocks / industries / top10 / history 是数组或映射，载荷在 data；对象文件外壳字段与原字段并列，原样返回。
 */
export function loadNt<T>(file: string): Promise<T> {
  return loadDataJson<unknown>(`national-team/${file}`).then(body => datasetPayload<T>(body))
}

export function useNt<T>(file: string | null): { data: T | null; error: boolean } {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState(false)
  useEffect(() => {
    if (!file) return
    let live = true
    setError(false)
    loadNt<T>(file).then(d => { if (live) setData(d) }).catch(() => { if (live) setError(true) })
    return () => { live = false }
  }, [file])
  return { data, error }
}
