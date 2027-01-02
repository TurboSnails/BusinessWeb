import { useEffect, useState } from 'react'
import { DatasetLoadError, loadDataset } from '../../utils/dataJson'
import { checkedFile, type FqFiles } from './integrity'

/** 三份数据文件（public/data/fundamental-quant/*），契约见 ./types.ts */
export const FQ_FILES = {
  screen: 'fundamental-quant/screen-cn.json',
  evidence: 'fundamental-quant/evidence-cn.json',
  forward: 'fundamental-quant/forward-cn.json',
} as const

export type FqLoad<T> = { state: 'loading' } | { state: 'error'; message?: string } | { state: 'ok'; data: T; notice?: string }

function useFqFile<K extends keyof FqFiles>(kind: K): FqLoad<FqFiles[K]> {
  const [load, setLoad] = useState<FqLoad<FqFiles[K]>>({ state: 'loading' })
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const invalid = '数据未通过研究记录或日期校验，已暂停展示这份文件。'
    loadDataset<FqFiles[K]>(FQ_FILES[kind], null, { signal }).then(result => {
      if (signal.aborted) return
      try {
        setLoad({ state: 'ok', ...checkedFile(kind, result) })
      } catch {
        setLoad({ state: 'error', message: invalid })
      }
    }, error => {
      if (!signal.aborted) setLoad({ state: 'error', message: error instanceof DatasetLoadError && error.kind === 'invalid' ? invalid : undefined })
    })
    return () => controller.abort()
  }, [kind])
  return load
}

export const useScreen = () => useFqFile('screen')
export const useEvidence = () => useFqFile('evidence')
export const useForward = () => useFqFile('forward')
