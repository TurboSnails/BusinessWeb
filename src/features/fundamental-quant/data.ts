import { useEffect, useState } from 'react'
import { loadDataJson } from '../../utils/dataJson'
import type { EvidenceFile, ForwardFile, ScreenFile } from './types'

/** 三份数据文件（public/data/fundamental-quant/*），契约见 ./types.ts */
export const FQ_FILES = {
  screen: 'fundamental-quant/screen-cn.json',
  evidence: 'fundamental-quant/evidence-cn.json',
  forward: 'fundamental-quant/forward-cn.json',
} as const

export type FqLoad<T> = { state: 'loading' } | { state: 'error' } | { state: 'ok'; data: T }

const SCHEMA = { screen: 'fq-screen-cn/1', evidence: 'fq-evidence-cn/1', forward: 'fq-forward-cn/1' } as const

function useFqFile<T extends { schema: string }>(kind: keyof typeof FQ_FILES): FqLoad<T> {
  const [load, setLoad] = useState<FqLoad<T>>({ state: 'loading' })
  useEffect(() => {
    const controller = new AbortController()
    loadDataJson<T>(FQ_FILES[kind], { signal: controller.signal })
      // 静态托管对缺失文件可能回退 index.html（200）：按 schema 判断，不认就当错误
      .then(body => setLoad(body && body.schema === SCHEMA[kind] ? { state: 'ok', data: body } : { state: 'error' }))
      .catch(() => { if (!controller.signal.aborted) setLoad({ state: 'error' }) })
    return () => controller.abort()
  }, [kind])
  return load
}

export const useScreen = (): FqLoad<ScreenFile> => useFqFile<ScreenFile>('screen')
export const useEvidence = (): FqLoad<EvidenceFile> => useFqFile<EvidenceFile>('evidence')
export const useForward = (): FqLoad<ForwardFile> => useFqFile<ForwardFile>('forward')
